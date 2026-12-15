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

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Fallback INR catalog prices matching NearMatch App Store Connect tiers. */
const PRODUCT_INR_FALLBACK: Record<string, number> = {
  'nearmatch.premium.weekly': 499,
  'nearmatch.premium.monthly': 999,
  'nearmatch.premium.quarterly': 1999,
};

type RevenueCatEvent = {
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

function normalizeStore(raw: string | null | undefined): string {
  switch ((raw ?? '').toUpperCase()) {
    case 'APP_STORE':
    case 'MAC_APP_STORE':
      return 'apple';
    case 'PLAY_STORE':
      return 'google';
    case 'STRIPE':
      return 'stripe';
    default:
      return 'apple';
  }
}

function resolveAmountInr(event: RevenueCatEvent, isRevenueEvent: boolean): number {
  if (!isRevenueEvent) {
    return 0;
  }
  if (
    (event.currency ?? '').toUpperCase() === 'INR' &&
    typeof event.price_in_purchased_currency === 'number' &&
    Number.isFinite(event.price_in_purchased_currency) &&
    event.price_in_purchased_currency !== 0
  ) {
    return Math.abs(Math.round(event.price_in_purchased_currency * 100) / 100);
  }
  const productId = event.product_id ?? '';
  return PRODUCT_INR_FALLBACK[productId] ?? 0;
}

function toIso(ms: number | null | undefined, fallbackNow = false): string | null {
  if (typeof ms === 'number' && Number.isFinite(ms) && ms > 0) {
    return new Date(ms).toISOString();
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
  const eventType = (event?.type ?? '').toUpperCase();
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

  const store = normalizeStore(event.store);
  const planId = event.product_id ?? 'nearmatch.premium.unknown';
  const startedAt = toIso(event.purchased_at_ms, true)!;
  const expiresAt = toIso(event.expiration_at_ms, false);
  const transactionId = event.original_transaction_id ?? event.transaction_id ?? null;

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

  if (shouldGrant) {
    const { error } = await admin.rpc('grant_premium', {
      target: userId,
      expires: expiresAt,
      store_name: store,
      transaction_id: transactionId,
    });
    if (error) {
      console.error('grant_premium failed', error);
      return json(500, { error: 'Failed to grant premium entitlement.' });
    }
  } else if (shouldRevoke) {
    const { error } = await admin.rpc('revoke_premium', { target: userId });
    if (error) {
      console.error('revoke_premium failed', error);
      return json(500, { error: 'Failed to revoke premium entitlement.' });
    }
  }

  if (ledgerEventType) {
    const isRevenueEvent =
      ledgerEventType === 'started' ||
      ledgerEventType === 'renewed' ||
      ledgerEventType === 'refunded';
    const amountInr = resolveAmountInr(event, isRevenueEvent);

    const { error: ledgerError } = await admin.from('subscription_events').insert({
      user_id: userId,
      event_type: ledgerEventType,
      plan_id: planId,
      amount_inr: amountInr,
      started_at: startedAt,
      expires_at: expiresAt,
      store,
      transaction_id: transactionId,
    });

    if (ledgerError) {
      // Do not fail the entitlement update if the user profile was deleted or ledger insert failed.
      console.error('subscription_events insert failed', ledgerError);
    }
  }

  return json(200, {
    ok: true,
    userId,
    action: shouldGrant ? 'granted' : shouldRevoke ? 'revoked' : 'logged',
    ledgerEventType,
  });
});
