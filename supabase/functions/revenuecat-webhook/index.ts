/**
 * RevenueCat Server-to-Server Webhook for NearMatch Premium.
 *
 * This is the authoritative server boundary that updates `public.entitlements`
 * via `grant_premium` / `revoke_premium` (migration 0007) and records every
 * INR subscription lifecycle event in `public.subscription_events` (migration 0017)
 * so NearMatch-Admin displays real-time active subscribers, churn, and revenue.
 *
 * Required Supabase Edge Function secrets:
 *   REVENUECAT_WEBHOOK_SECRET — shared authorization token configured in RevenueCat
 *   SUPABASE_URL              — injected automatically by Supabase Edge Runtime
 *   SUPABASE_SERVICE_ROLE_KEY — injected automatically by Supabase Edge Runtime
 *
 * `verify_jwt` is false in `supabase/config.jsonc` because RevenueCat sends its
 * configured `Authorization` header instead of a Supabase user JWT.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type RevenueCatEvent = {
  id?: string;
  event_timestamp_ms?: number;
  environment?: string;
  type?: string;
  app_user_id?: string;
  original_app_user_id?: string;
  product_id?: string;
  entitlement_ids?: string[] | null;
  purchased_at_ms?: number | null;
  expiration_at_ms?: number | null;
  store?: string | null;
  transaction_id?: string | null;
  original_transaction_id?: string | null;
  price_in_purchased_currency?: number | null;
  currency?: string | null;
  cancel_reason?: string | null;
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function timingSafeEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) {
    diff |= ab[i] ^ bb[i];
  }
  return diff === 0;
}

function normalizeStore(raw: string | null | undefined): string | null {
  switch ((raw ?? '').toUpperCase()) {
    case 'APP_STORE':
    case 'MAC_APP_STORE':
      return 'apple';
    case 'PLAY_STORE':
      return 'google';
    case 'STRIPE':
      return 'stripe';
    default:
      return null;
  }
}

function toIso(ms: number | null | undefined, fallbackNow = false): string | null {
  if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
    const date = new Date(ms);
    if (Number.isFinite(date.getTime())) return date.toISOString();
  }
  return fallbackNow ? new Date().toISOString() : null;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  const webhookSecret = Deno.env.get('REVENUECAT_WEBHOOK_SECRET');
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!webhookSecret || !supabaseUrl || !serviceKey) {
    return json(503, { error: 'RevenueCat webhook is not configured.' });
  }

  const authHeader = (req.headers.get('Authorization') ?? '').trim();
  const bearerToken = authHeader.startsWith('Bearer ')
    ? authHeader.slice('Bearer '.length).trim()
    : authHeader;

  if (!bearerToken || !timingSafeEqual(bearerToken, webhookSecret)) {
    return json(401, { error: 'Unauthorized' });
  }

  let payload: { event?: RevenueCatEvent };
  try {
    payload = (await req.json()) as { event?: RevenueCatEvent };
  } catch {
    return json(400, { error: 'Malformed JSON body.' });
  }

  const event = payload?.event;
  const eventType = typeof event?.type === 'string' ? event.type.toUpperCase() : '';
  if (!event || !eventType) {
    return json(400, { error: 'Missing event payload.' });
  }

  // RevenueCat's "Send Test Event" button sends type = TEST.
  if (eventType === 'TEST') {
    return json(200, { ok: true, ignored: 'TEST' });
  }

  const userId = UUID_RE.test(event.app_user_id ?? '')
    ? event.app_user_id!
    : UUID_RE.test(event.original_app_user_id ?? '')
      ? event.original_app_user_id!
      : null;

  if (!userId) {
    // Anonymous or non-UUID customer IDs cannot map to a NearMatch profile row.
    // Acknowledge with 200 so RevenueCat does not retry indefinitely.
    return json(200, { ok: true, ignored: 'non_uuid_app_user_id' });
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const store = normalizeStore(typeof event.store === 'string' ? event.store : null);
  const environment = typeof event.environment === 'string' ? event.environment.toUpperCase() : '';
  const planId = event.product_id ?? 'nearmatch.premium.unknown';
  const startedAt = toIso(event.purchased_at_ms, true)!;
  const expiresAt = toIso(event.expiration_at_ms, false);
  const transactionId = event.original_transaction_id ?? event.transaction_id ?? null;

  // Ignore residual Apple Sandbox auto-renewals from the retired Dec 20 pre-review
  // test transaction (`2000001281521268`) so `app.review@nearmatch.in` stays expired
  // until a fresh Sandbox purchase is initiated during App Review.
  if (
    environment === 'SANDBOX' &&
    (event.original_transaction_id === '2000001281521268' ||
      event.transaction_id === '2000001281521268')
  ) {
    return json(200, { ok: true, ignored: 'retired_sandbox_test_transaction' });
  }

  const isRefund =
    eventType === 'REFUND' ||
    (eventType === 'CANCELLATION' &&
      (event.cancel_reason === 'CUSTOMER_SUPPORT' ||
        (typeof event.price_in_purchased_currency === 'number' &&
          event.price_in_purchased_currency < 0)));

  let ledgerEventType: 'started' | 'renewed' | 'cancelled' | 'expired' | 'refunded' | null = null;
  let shouldGrant = false;
  let shouldRevoke = false;

  if (
    eventType === 'INITIAL_PURCHASE' ||
    eventType === 'NON_RENEWING_PURCHASE' ||
    eventType === 'UNCANCELLATION' ||
    eventType === 'PRODUCT_CHANGE' ||
    eventType === 'SUBSCRIPTION_EXTENDED'
  ) {
    shouldGrant = true;
    if (['INITIAL_PURCHASE', 'NON_RENEWING_PURCHASE'].includes(eventType))
      ledgerEventType = 'started';
  } else if (eventType === 'RENEWAL') {
    shouldGrant = true;
    ledgerEventType = 'renewed';
  } else if (isRefund) {
    shouldRevoke = true;
    ledgerEventType = 'refunded';
  } else if (eventType === 'CANCELLATION') {
    // User turned off auto-renew; access remains until `expiresAt`, when EXPIRATION fires.
    ledgerEventType = 'cancelled';
  } else if (eventType === 'EXPIRATION') {
    shouldRevoke = true;
    ledgerEventType = 'expired';
  } else {
    return json(200, { ok: true, ignored: eventType });
  }

  if (typeof event.id !== 'string' || !event.id.trim()) {
    return json(400, { error: 'Missing provider event ID' });
  }
  if (environment !== 'SANDBOX' && environment !== 'PRODUCTION') {
    return json(400, { error: 'Missing or unsupported billing environment' });
  }
  if (!store) {
    return json(400, { error: 'Missing or unsupported billing store' });
  }
  const eventTime = toIso(event.event_timestamp_ms);
  if (!eventTime) return json(400, { error: 'Invalid provider event timestamp' });

  // NearMatch sells time-limited memberships, not lifetime access. In the database,
  // a NULL expiry means permanent Premium; never let a malformed or unrelated
  // provider event create that entitlement. Keep legacy quarterly memberships
  // valid when RevenueCat still associates them with the Premium entitlement.
  if (shouldGrant && (!Array.isArray(event.entitlement_ids) ||
      !event.entitlement_ids.includes('premium'))) {
    return json(200, { ok: true, ignored: 'not_premium_entitlement' });
  }
  if (shouldGrant && (!expiresAt || !toIso(event.purchased_at_ms) ||
      Date.parse(expiresAt) <= Date.parse(startedAt))) {
    return json(400, { error: 'Invalid subscription expiry' });
  }
  // An event for another entitlement must not revoke a Premium subscription.
  // Legacy cancellation/expiration events without entitlement IDs may still
  // reference a known Premium product (including its Google base-plan suffix).
  const knownPremiumProducts = new Set([
    'nearmatch.premium.weekly', 'nearmatch.premium.monthly',
    'nearmatch.premium.twomonth', 'nearmatch.premium.quarterly',
    'nearmatch.premium.weekly:weekly', 'nearmatch.premium.monthly:monthly',
    'nearmatch.premium.twomonth:two-month',
  ]);
  if (Array.isArray(event.entitlement_ids)
      ? !event.entitlement_ids.includes('premium')
      : !knownPremiumProducts.has(planId)) {
    return json(200, { ok: true, ignored: 'not_premium_entitlement' });
  }
  const isRevenueEvent =
    ledgerEventType === 'started' ||
    ledgerEventType === 'renewed' ||
    ledgerEventType === 'refunded';
  const currency = typeof event.currency === 'string' ? event.currency.toUpperCase() : null;
  if (event.price_in_purchased_currency != null &&
      (typeof event.price_in_purchased_currency !== 'number' || !Number.isFinite(event.price_in_purchased_currency))) {
    return json(400, { error: 'Invalid purchase amount' });
  }
  const amount = isRevenueEvent ? Math.abs(event.price_in_purchased_currency ?? 0) : 0;
  const { data, error } = await admin.rpc('apply_billing_event', {
    payload: {
      operation: shouldGrant ? 'grant' : shouldRevoke ? 'revoke' : 'log',
      provider_event_id: event.id,
      event_time: eventTime,
      environment,
      user_id: userId,
      event_type: ledgerEventType,
      plan_id: planId,
      amount_inr: currency === 'INR' ? amount : 0,
      currency,
      original_amount: amount,
      started_at: startedAt,
      expires_at: expiresAt,
      store,
      transaction_id: transactionId,
    },
  });
  if (error) return json(500, { error: 'Unable to record subscription event' });
  return json(200, { ok: true, action: data, ledgerEventType });
});
