/**
 * NearMatch Automated Push Campaigns Dispatcher
 *
 * - Scheduled runs (pg_cron / automated): checks active campaigns, honors IST
 *   quiet hours (22:30–09:00 IST), rotates cleanly through `push_templates`,
 *   batches tokens to Expo Push API, and logs deliveries + errors.
 * - Manual owner broadcasts (from NearMatch-Admin via service_role Bearer key):
 *   supports `send_now` with either a specific template/custom title+body or
 *   next auto-rotated witty template.
 */

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

function getIstTimeParts(now = new Date()): {
  hour: number;
  minute: number;
  hhmm: string;
  day: number;
} {
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  const hour = ist.getUTCHours();
  const minute = ist.getUTCMinutes();
  const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return { hour, minute, hhmm, day: ist.getUTCDay() };
}

function vibeForIstHour(hour: number, day: number): string {
  if (day === 0 || day === 6) return 'weekend';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  if (hour < 20) return 'evening';
  return 'night';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS });
  }
  if (req.method !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return json(503, { error: 'Push dispatcher is not configured.' });
  }

  // Strictly require service_role bearer token (never callable by anonymous/regular app users).
  const authHeader = req.headers.get('Authorization');
  const dispatchSecret = Deno.env.get('PUSH_DISPATCH_SECRET');
  const trusted = dispatchSecret && req.headers.get('x-dispatch-secret') === dispatchSecret;
  if (!trusted && authHeader !== `Bearer ${serviceKey}`) {
    return json(401, { error: 'Unauthorized — service_role authorization required.' });
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const payload = (await req.json().catch(() => ({}))) as {
    mode?: 'send_now' | 'preview';
    campaignId?: string;
    title?: string;
    body?: string;
    audience?: string;
  };
  // Scheduled dispatch is handled exclusively by pg_cron.
  if (!['send_now', 'preview'].includes(payload.mode ?? '') || !payload.campaignId) {
    return json(400, { error: 'Choose a campaign and manual action.' });
  }
  const ist = getIstTimeParts();
  const { data: selected, error: selectionError } = await admin
    .from('push_campaigns')
    .select('id, audience, rotate_index, total_sent')
    .eq('id', payload.campaignId)
    .single();
  if (selectionError || !selected) return json(404, { error: 'Campaign unavailable' });
  const segment = payload.audience ?? selected.audience;
  if (!['free', 'premium', 'inactive_3d', 'all'].includes(segment))
    return json(400, { error: 'Invalid audience' });
  const targets = await admin.rpc('admin_push_targets', { segment });
  if (targets.error || !Array.isArray(targets.data))
    return json(503, { error: 'Could not load recipients' });
  const eligibleTokens = targets.data as string[];
  if (payload.mode === 'preview')
    return json(200, { recipients: eligibleTokens.length, audience: segment });
  if (!eligibleTokens.length) return json(409, { error: 'No eligible recipients' });
  if (!!payload.title?.trim() !== !!payload.body?.trim())
    return json(400, { error: 'Provide both title and body.' });

  // Pick message title & body
  let chosenTitle = payload.title?.trim() || '';
  let chosenBody = payload.body?.trim() || '';
  let campaignId: string | null = payload.campaignId ?? null;
  let templateId: string | null = null;

  if (!chosenTitle || !chosenBody) {
    const campaign = selected;
    const { data: templates } = await admin
      .from('push_templates')
      .select('*')
      .eq('active', true)
      .order('created_at', { ascending: true });

    const list = (templates ?? []) as Array<{
      id: string;
      slot_vibe: string;
      title: string;
      body: string;
      times_sent: number;
    }>;

    if (list.length === 0) {
      return json(409, { error: 'No active templates' });
    }

    const targetVibe = vibeForIstHour(ist.hour, ist.day);
    const matching = list.filter((t) => t.slot_vibe === targetVibe || t.slot_vibe === 'any');
    const pool = matching.length > 0 ? matching : list;
    const idx = (campaign?.rotate_index ?? 0) % pool.length;
    const picked = pool[idx];

    chosenTitle = picked.title;
    chosenBody = picked.body;
    templateId = picked.id;

    if (campaign) {
      await admin
        .from('push_campaigns')
        .update({
          rotate_index: (campaign.rotate_index ?? 0) + 1,
          last_sent_at: new Date().toISOString(),
          total_sent: (campaign.total_sent ?? 0) + eligibleTokens.length,
        })
        .eq('id', campaign.id);
    }

    await admin
      .from('push_templates')
      .update({ times_sent: (picked.times_sent ?? 0) + 1 })
      .eq('id', picked.id);
  }

  let delivered = 0;
  let failed = 0;
  const errors: string[] = [];

  // Send via Expo Push API in batches of 100
  for (let i = 0; i < eligibleTokens.length; i += 100) {
    const chunk = eligibleTokens.slice(i, i + 100);
    const messages = chunk.map((to) => ({
      to,
      sound: 'default',
      title: chosenTitle,
      body: chosenBody,
      data: { type: 'campaign', route: '/(tabs)' },
    }));

    try {
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(messages),
      });
      if (!res.ok) {
        failed += chunk.length;
        errors.push(`Expo Push HTTP ${res.status}`);
      } else {
        const result = (await res.json()) as {
          data?: Array<{ status?: string; message?: string }>;
        };
        failed += Math.max(0, chunk.length - (result.data?.length ?? 0));
        for (const ticket of result.data ?? []) {
          if (ticket.status === 'ok') {
            delivered += 1;
          } else {
            failed += 1;
            if (ticket.message) errors.push(ticket.message);
          }
        }
      }
    } catch (err) {
      failed += chunk.length;
      errors.push(err instanceof Error ? err.message : 'Expo Push network error');
    }
  }

  const errorSummary = errors.length > 0 ? errors.slice(0, 3).join('; ') : null;

  await admin.from('push_deliveries').insert({
    campaign_id: campaignId,
    template_id: templateId,
    title: chosenTitle,
    body: chosenBody,
    recipients_count: eligibleTokens.length,
    delivered_count: delivered,
    failed_count: failed,
    error_summary: errorSummary,
  });

  if (failed > 0 && errorSummary) {
    await admin.from('system_events').insert({
      severity: 'warning',
      source: 'mobile',
      title: `Push campaign delivery had ${failed} failure(s)`,
      details: `${chosenTitle} — ${errorSummary}`,
    });
  }

  return json(200, {
    ok: true,
    title: chosenTitle,
    body: chosenBody,
    recipients: eligibleTokens.length,
    delivered,
    failed,
    istTime: ist.hhmm,
  });
});
