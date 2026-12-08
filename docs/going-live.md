# What is left before launch

Everything in the app works against the live Supabase project. Three things
cannot be finished from code alone, because they need accounts only you can
open. This says exactly what each one needs and what is already waiting for
it.

## Migrations & Live SQL Verification

Migrations `0001`–`0016` live in `supabase/migrations/`. To bring the live
project (`gsogrvpstliezlurjsvf`) cleanly up to date without guesswork, follow
[`docs/sql-editor/README.md`](sql-editor/README.md) in the Supabase Dashboard
SQL Editor:

1. Run `docs/sql-editor/part1-preflight.sql` to inspect applied migrations and
   whether `messages` is in `supabase_realtime`.
2. Run `part2-realtime.sql` (if `messages` is missing), `part3-migrations.sql`
   (`0008`–`0010`), and `part4-cleanup.sql` as needed.
3. Run `A-preflight-0011-0016.sql`, inspect impact counts, then run
   `B-apply-0011-to-0015.sql`, `C-apply-0016.sql`, and `D-postcheck.sql`.
4. Finish with `supabase/tests/verify_on_supabase.sql` (27 checks), and
   optionally `node supabase/tests/verify_rls.mjs` (note it creates nine
   `nearmatch.rls.*` test accounts that must be deleted afterward).

## 1. EAS builds, TestFlight & push notifications — configured for iOS

Built: permission flow, token registration, client cleanup on sign-out/account
deletion (`forgetPushToken`), the database trigger that sends on a new
message, block suppression, and deep linking into the conversation.

Current state:

1. `extra.eas.projectId` (`084a73e0-c7b8-4b28-969d-c2c0a5181b54`), `eas.json`
   (`KP5Y9FLN2S` / `ascAppId` `6840116941`, `autoIncrement: true`), and
   `.eas/workflows/deploy.yml` (scoped to iOS) are configured.
2. Production iOS Build #10 (`1.0.0 (10)`, commit `cd7e979`) finished cleanly
   and TestFlight submission `12805ae9-fbf6-4304-afe3-8ae1687c4d10` finished.
3. Still verify end-to-end APNs notification delivery on a real device via
   TestFlight before App Store submission, and follow the pre-build checklist in
   `AGENTS.md` before creating Build #11+.

## 2. Premium — needs an Apple Developer account

Built: the entitlement is read from the server, the daily cap is enforced by
a database trigger, a refused like is surfaced rather than lost, and
`grant_premium` / `revoke_premium` exist and are callable only by
`service_role`.

Not built: the purchase itself. It cannot be, from here — a subscription
product has to exist in App Store Connect before any code can buy it.

Needs from you:

1. An Apple Developer Program membership.
2. A subscription product in App Store Connect, e.g. `nearmatch.premium.monthly`.
3. A receipt validator. The least work is RevenueCat's free tier, which
   validates receipts and sends a webhook on every change.
4. Point that webhook at a function that calls, with the **service key** and
   never from the app:

   ```
   grant_premium(target, expires, store_name, transaction_id)
   revoke_premium(target)
   ```

   The service key belongs on that server only. It bypasses every policy in
   the schema; nothing in this repository should ever hold it.

The paywall and the Premium tab are labelled as a simulation until this is
connected, and the Settings toggle that fakes it is hidden once you have an
account, so nobody is shown a subscription that does not exist.

## 3. Identity verification — needs a provider

Built: `verification_attempts`, and `record_verification(target, passed,
provider)` which records the outcome and sets the badge, callable only by
`service_role`. A client cannot award itself the badge; that is asserted by
the test suite against the live project.

Not built: the check itself, which needs a vendor — Persona, Veriff and
Stripe Identity all do liveness plus document matching.

Needs from you: an account with one of them, then a webhook that calls
`record_verification` with the service key.

Note that the schema deliberately has no column for the photograph. The
check runs at the provider, the result is recorded, the image never reaches
the database — which is also what keeps a breach from being a far worse one.

## Before you ship

- Turn **Confirm email** back on: Authentication → Sign In / Providers → Email.
  It is off for development, which means anyone can sign up as an address
  they do not own.
- Delete the test accounts: Authentication → Users, everything starting
  `nearmatch.rls.`, `demo.`, `pair.`, `cap.` and similar.
- Phone sign-in needs DLT registration with an Indian telecom operator if you
  want it. Email works without it.
