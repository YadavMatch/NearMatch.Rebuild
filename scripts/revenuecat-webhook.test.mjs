// Run with Node.js 24+: node --test scripts/revenuecat-webhook.test.mjs
// Isolated handler test; no live credentials, network or database writes.
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const source = readFileSync(new URL('../supabase/functions/revenuecat-webhook/index.ts', import.meta.url), 'utf8')
  .replace(/^import \{ createClient \} from 'https:\/\/esm\.sh\/@supabase\/supabase-js@2';$/m, '');
const code = stripTypeScriptTypes(source, { mode: 'strip' });
const now = 1798416000000;
const event = {
  id: 'fixture-event', event_timestamp_ms: now,
  type: 'INITIAL_PURCHASE', app_user_id: '12345678-1234-4234-8234-123456789abc',
  product_id: 'nearmatch.premium.weekly', entitlement_ids: ['premium'],
  environment: 'PRODUCTION', store: 'APP_STORE', purchased_at_ms: now - 1000,
  expiration_at_ms: now + 604800000, currency: 'INR',
  price_in_purchased_currency: 499, original_transaction_id: 'fixture-receipt',
};
function setup() {
  let handler;
  const calls = [];
  runInNewContext(code, {
    TextEncoder, Response, Request,
    Deno: { env: { get: () => 'fixture-secret' }, serve: h => { handler = h; } },
    createClient: () => ({ rpc: async (name, params) => {
      calls.push({name, payload: params.payload}); return { data: 'applied', error: null };
    } }),
  });
  return {calls, async send(changes = {}, auth = 'Bearer fixture-secret') {
    const response = await handler(new Request('https://fixture.invalid', {
      method: 'POST', headers: { Authorization: auth }, body: JSON.stringify({event: {...event, ...changes}}),
    }));
    return { status: response.status, body: await response.json() };
  }};
}
test('valid purchase grants finite Premium and records approved amount', async () => {
  const h = setup(); assert.equal((await h.send()).status, 200);
  assert.equal(h.calls.length, 1); assert.equal(h.calls[0].name,'apply_billing_event');
  assert.equal(h.calls[0].payload.operation,'grant'); assert.equal(h.calls[0].payload.amount_inr,499);
  assert.equal(h.calls[0].payload.expires_at,new Date(event.expiration_at_ms).toISOString());
});
test('renewal grants a finite entitlement', async () => {
  const h = setup(); assert.equal((await h.send({type:'RENEWAL'})).status,200);
  assert.equal(h.calls[0].payload.event_type,'renewed');
});
test('three-month legacy entitlement still renews without new-plan changes', async () => {
  const h = setup(); assert.equal((await h.send({type:'RENEWAL',product_id:'nearmatch.premium.quarterly'})).status,200);
  assert.equal(h.calls[0].payload.operation,'grant');
});
test('Google two-month plan accepted with verified Premium entitlement', async () => {
  const h = setup(); assert.equal((await h.send({store:'PLAY_STORE',product_id:'nearmatch.premium.twomonth:two-month',price_in_purchased_currency:1499})).status,200);
  assert.equal(h.calls[0].payload.store,'google'); assert.equal(h.calls[0].payload.amount_inr,1499);
});
for (const expiry of [null, 0, 1e30, now - 2000]) {
  test('invalid expiry ' + expiry + ' cannot grant lifetime Premium', async () => {
    const h=setup(); assert.equal((await h.send({expiration_at_ms:expiry})).status,400); assert.equal(h.calls.length,0);
  });
}
test('invalid event timestamp is rejected', async () => {
  const h=setup(); assert.equal((await h.send({event_timestamp_ms:1e30})).status,400); assert.equal(h.calls.length,0);
});
test('missing environment is not assumed production', async () => {
  const h=setup(); assert.equal((await h.send({environment:undefined})).status,400); assert.equal(h.calls.length,0);
});
test('unknown store is not assumed Apple', async () => {
  const h=setup(); assert.equal((await h.send({store:'UNKNOWN'})).status,400); assert.equal(h.calls.length,0);
});
test('missing or unrelated entitlement cannot grant Premium', async () => {
  for(const ids of [null,[],['other']]) {
    const h=setup(); assert.equal((await h.send({entitlement_ids:ids})).body.ignored,'not_premium_entitlement'); assert.equal(h.calls.length,0);
  }
});
test('unrelated expiration cannot revoke Premium', async () => {
  const h=setup(); assert.equal((await h.send({type:'EXPIRATION',product_id:'other',entitlement_ids:null})).body.ignored,'not_premium_entitlement'); assert.equal(h.calls.length,0);
});
test('known legacy expiration without entitlement IDs can revoke', async () => {
  const h=setup(); assert.equal((await h.send({type:'EXPIRATION',entitlement_ids:null})).status,200); assert.equal(h.calls[0].payload.operation,'revoke');
});
test('ordinary cancellation logs, does not revoke', async () => {
  const h=setup(); assert.equal((await h.send({type:'CANCELLATION'})).status,200); assert.equal(h.calls[0].payload.operation,'log');
});
test('refund cancellation revokes', async () => {
  const h=setup(); assert.equal((await h.send({type:'CANCELLATION',cancel_reason:'CUSTOMER_SUPPORT'})).status,200); assert.equal(h.calls[0].payload.operation,'revoke');
});
test('sandbox remains labeled sandbox', async () => {
  const h=setup(); assert.equal((await h.send({environment:'SANDBOX'})).status,200); assert.equal(h.calls[0].payload.environment,'SANDBOX');
});
test('unauthenticated requests cannot write', async () => {
  const h=setup(); assert.equal((await h.send({},'Bearer wrong')).status,401); assert.equal(h.calls.length,0);
});
test('malformed type fails without exception', async () => {
  const h=setup(); assert.equal((await h.send({type:42})).status,400); assert.equal(h.calls.length,0);
});
test('test event never writes', async () => {
  const h=setup(); assert.equal((await h.send({type:'TEST',environment:undefined})).status,200); assert.equal(h.calls.length,0);
});
test('malformed payment amount fails without writing', async () => {
  const h=setup(); assert.equal((await h.send({price_in_purchased_currency:'499'})).status,400); assert.equal(h.calls.length,0);
});
