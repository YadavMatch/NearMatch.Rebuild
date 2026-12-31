# Release guard audit — 2026-12-28

Scope: draft changes against main 8c5f4c2960e0f822cd304ed74c904e215cf24668. Do not merge/deploy until owner approval and staging validation. No existing iOS builds or production DB data were changed.

## Findings
- Deployed RevenueCat webhook v7 matches main. Billing receipt apply/grant/revoke RPCs are not executable by anon or authenticated roles. Entitlements are owner-read only. RLS enabled on all 32 public tables; 19 server-only no-policy notices and 7 authenticated SECURITY DEFINER warnings require contextual review, not blanket grants/revocations.
- Billing ledger shows one sandbox start and seven sandbox renewals; no production event recorded at inspection. This is evidence of prior sandbox activity, not successful end-to-end production billing.
- Missing grant expiry currently reaches grant_premium with null, interpreted by reads as permanent Premium. Unknown store and missing environment were defaulted to Apple/production. This draft validates billing inputs before RPC and preserves historical quarterly entitlement renewals.
- Current main paywall uses quarterly product, but owner-approved India plans are weekly INR 499 / monthly INR 999 / two months INR 1499. Android branch documents candidate product IDs (nearmatch.premium.weekly, nearmatch.premium.monthly, nearmatch.premium.twomonth; Google base plans weekly/monthly/two-month). Verify exact store products, period, availability, INR price points and entitlement mapping before replacing the old offering. Keep existing subscribers entitled; never relabel a 3-month product as 2 months.
- Android branch is 6 commits ahead / 10 behind main. Resolve on an isolated integration branch; do not merge into main by default.

## Validation
- `node --test scripts/revenuecat-webhook.test.mjs` (Node 24): 21 passed against mocked handler, no network or database writes.
- YAML parsed locally: manual workflow trigger, not-approved default, approval condition on fingerprint job with downstream dependencies. Run EAS workflow validation against this draft before enabling the revised workflow.
- Native build/typecheck, database rollback integration, actual RevenueCat delivery, transfer/cross-store reconciliation and real store transactions are not verified by these unit tests.

## Release gates (required before approval)
1. Inspect App Store Connect latest version/build and review status; do not initiate another build unnecessarily.
2. Verify RevenueCat offering and all three actual prices and periods in both India store consoles, including restore/transfer behavior and server-side verification. Confirm production and sandbox isolation; test overlapping/cross-store events, refund, expiry, replay and out-of-order delivery on a staging database. Reconcile entitlements against authoritative RevenueCat subscriber state rather than relying only on event order.
3. Verify fresh install, registration, reporting/blocking/deletion, Premium purchase and restore on physical iOS and Android devices. Run Expo Doctor, typecheck, lint, native build and APK install against the final candidate.
4. Align public site terms/pricing/privacy with actual infrastructure; do not promise unverified terms or plans.
5. Review a staged rollout and rollback plan, then get explicit release owner approval. New workflow is manual; choosing approved is an operator assertion, not an identity-based approval system. Keep direct EAS/console access restricted as appropriate.
