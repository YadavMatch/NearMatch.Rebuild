# Handoff — 31 December 2026 (updated from 28 December 2026)

Written for whoever picks this up next, agent or human. It records where
things actually stand, what is unproven, and the traps that cost time to
find. Everything here was observed directly, not inferred.

If you change something listed here, update this file in the same commit.

## Latest Update (31 December 2026)

- **All 5 Live User-Facing Flow Fixes + Invite Share Screen + Live Migration `0030` Applied & Verified on `feature/v1.3-apple-signin` (`31 Dec 2026, 11:05 PM IST`):**
  - **Live Supabase Migration [`supabase/migrations/0030_v13_core_fixes.sql`](../supabase/migrations/0030_v13_core_fixes.sql) (`APPLIED LIVE` on `gsogrvpstliezlurjsvf`, 100% backward compatible with live `v1.2.0 (17)`):**
    1. **Quota-Safe Rewind RPC (`public.rewind_swipe(uuid)`):** `SECURITY DEFINER`, `authenticated`-only (`anon_can_exec_rewind: false`); refuses matched swipes; allows `pass` rewinds and active-Premium unmatched rewinds anytime, while restricting free accounts to their single latest unmatched `like`/`superlike` within 5 minutes so the daily free like cap cannot be bypassed (`public.swipes` continues to have zero `DELETE` RLS policy, blocking raw client deletes).
    2. **Background `"It’s a Match!"` Push Trigger (`public.notify_on_match()` + `matches_notify`):** Fires `AFTER INSERT ON public.matches` and dispatches an Expo push notification (`data.url = '/chat/' || new.id`) via `pg_net` to the waiting member who liked first whenever they have a saved `expo_push_token` and neither member has blocked the other.
    3. **Column-Restricted Read Receipts (`messages_mark_read`) & Unmatch (`matches_unmatch`):** Granted `UPDATE (read_at)` ONLY on `public.messages` to `authenticated` (verified live: `auth_can_update_read_at: true`, `auth_can_update_body: false`, `auth_can_update_sender_id: false`) with RLS requiring match membership + `sender_id <> auth.uid()` + `!is_blocked`, and added `matches_unmatch` `FOR DELETE` RLS policy (`authenticated` match participants only, cascading messages cleanly).
    4. **Hidden Review Seed Profiles in Live Production:** Set `is_discoverable = false` on the 6 `demo.*@gmail.com` Bengaluru seed accounts (`discoverable_demo_profiles: 0`) now that `v1.2.0 (17)` is approved so real users do not swipe dummy accounts. **TRAP REMINDER:** Flip `is_discoverable = true` back on `demo.*@gmail.com` right before submitting `v1.3.0` (`Build #18`) to Apple App Review!
  - **Client Fixes (`feature/v1.3-apple-signin`):**
    1. **Password Recovery Deep Link & `/reset-password`:** `resetPasswordForEmail` now passes `redirectTo: 'nearmatchrebuild://reset-password'` ([`src/store/auth.tsx`](../src/store/auth.tsx)); new [`src/hooks/use-auth-deep-links.ts`](../src/hooks/use-auth-deep-links.ts) (mounted in [`src/app/_layout.tsx`](../src/app/_layout.tsx)) consumes `#access_token=...&type=recovery`, `?token_hash=...&type=recovery`, `?code=...`, and `PASSWORD_RECOVERY` events and routes into [`src/app/reset-password.tsx`](../src/app/reset-password.tsx) (`supabase.auth.updateUser({ password })`).
    2. **Server-Hydrated Decisions & Server-Backed Rewind:** [`src/store/decisions.tsx`](../src/store/decisions.tsx) and [`src/services/supabase-service.ts`](../src/services/supabase-service.ts) now hydrate `liked`, `passed`, `blocked`, and `history` from `public.swipes` + `public.blocks` on sign-in (keeping `Likes → You Liked` and `X likes left today` accurate across sign-outs and devices) and invoke `rewind_swipe(uuid)` on `undo()` with server-snapshot resync fallback if rejected.
    3. **Live Read Receipts, Unread Dots & Unmatch Menu:** [`src/services/supabase-service.ts`](../src/services/supabase-service.ts) selects `read_at` and subscribes to both `INSERT` and `UPDATE` Realtime events on `public.messages`; [`src/app/chat/[id].tsx`](../src/app/chat/[id].tsx) calls `markConversationRead` on open/incoming messages, updates [`src/components/message-bubble.tsx`](../src/components/message-bubble.tsx) (`✓ Sent` / `✓✓ Seen`), lights unread dots in [`src/app/(tabs)/messages.tsx`](../src/app/(tabs)/messages.tsx), and adds a `···` header action sheet (**View profile**, **Unmatch**, **Report or block**).
    4. **Real Invite Screen:** Replaced the `"coming soon"` stub in [`src/app/invite.tsx`](../src/app/invite.tsx) with native `Share.share` + `Clipboard.setStringAsync` for `https://apps.apple.com/in/app/nearmatch/id6840116941`, linked from `Settings → ABOUT` ([`src/app/(tabs)/settings.tsx`](../src/app/(tabs)/settings.tsx)).
  - **Verification:** `tsc --noEmit` (`0` errors), ESLint (`0` errors, `0` warnings), `expo export --platform ios` (`1,915` modules, `7 MB` Hermes bundle, exit `0`), and Supabase Security & Performance Advisors (`0` errors, `32/32` public tables with RLS).
- **Native Sign in with Apple Implemented & Verified on `feature/v1.3-apple-signin` (`31 Dec 2026, 10:06 PM IST`):**
  - Installed `expo-apple-authentication@~58.0.3`, bumped `app.json` `"version"` to `"1.3.0"`, set `ios.usesAppleSignIn: true`, and added `"expo-apple-authentication"` plugin (kept on `feature/v1.3-apple-signin` so `main` stays OTA-compatible with live `v1.2.0 (17)`).
  - Implemented [`src/lib/apple-auth.ts`](../src/lib/apple-auth.ts), [`src/components/apple-sign-in-button.tsx`](../src/components/apple-sign-in-button.tsx) (`ASAuthorizationAppleIDButton`, Guideline 4.8-compliant `WHITE`/`BLACK` variants, silent `ERR_REQUEST_CANCELED`), `signInWithApple()` (`supabase.auth.signInWithIdToken` + first-sign-in `fullName` metadata persistence + iOS revocation sign-out listener) in [`src/store/auth.tsx`](../src/store/auth.tsx), 1-tap Apple CTA on [`src/app/welcome.tsx`](../src/app/welcome.tsx) & [`src/app/sign-in.tsx`](../src/app/sign-in.tsx), and Apple `given_name` pre-fill in [`src/components/profile-form.tsx`](../src/components/profile-form.tsx).
  - Verified Apple Developer Bundle ID `com.nearmatch.rebuild` (`A38MWCC92U`) already carries `APPLE_ID_AUTH` capability, Supabase GoTrue `/auth/v1/settings` reports `external.apple: true`, `tsc --noEmit` (`0` errors), ESLint (`0` errors/warnings), and clean iOS Hermes bundle export (`1,907` modules, `7 MB`).
- **`NearMatch` `v1.2.0 (17)` + ALL 3 `NearMatch Premium` SUBSCRIPTIONS APPROVED BY APPLE & LIVE ON THE APP STORE (`Ready for Distribution`, 31 Dec 2026, 5:37 PM IST):**
  - **Submission `77092278-859e-4395-9aad-fcea4c219e30`:** **`state: "COMPLETE"`** — all **`5 / 5` items `APPROVED`**:
    1. **`iOS App 1.2.0` (`1.2.0 (17)`)** — `READY_FOR_SALE` / `READY_FOR_DISTRIBUTION` (`currentVersionReleaseDate: 2026-12-31T12:07:13Z` = `5:37 PM IST`, verified live via public Apple Lookup API `itunes.apple.com/lookup?id=6840116941&country=in`).
    2. **`NearMatch Premium` Subscription Group (`22678445`)** — **`APPROVED`**.
    3. **`NearMatch Premium Weekly` (`nearmatch.premium.weekly`, `6846990005`, ₹299/wk)** — **`APPROVED`**.
    4. **`NearMatch Premium Monthly` (`nearmatch.premium.monthly`, `6846990725`, ₹799/mo)** — **`APPROVED`**.
    5. **`NearMatch Premium 3 Months` (`nearmatch.premium.quarterly`, `6846991101`, ₹1,499/3mo)** — **`APPROVED`**.
  - **Live Production Billing Pipeline Confirmed End-to-End (`31 Dec 2026, 8:08 PM IST`):** First `PRODUCTION` subscription event (`nearmatch.premium.weekly`, `amount_inr: 299.00`, `started_at: 2026-12-31T14:38:17Z`, `expires_at: 2027-01-07T14:38:17Z`) flowed cleanly through Apple StoreKit → RevenueCat → `revenuecat-webhook` (`v7`) → `apply_billing_event()` → `public.entitlements` & `public.subscription_events` with `0` errors in `public.system_events`.
  - **Future `v1.3` Roadmap:** Didit / Persona automated ID verification + Sign in with Apple + moderator UI / photo upload screening.

## Earlier Update (28 December 2026)

- **Resolved Apple Dec 22 Guideline 2.1 Subscription Review Blocker + Hardened Guideline 3.1.2(c) Purchase UI (`main`, 28 Dec 2026, 6:02 AM IST):**
  - **Live App Store vs. Review State:**
    - **Live on Public App Store:** **`NearMatch` `v1.1.0 (14)`** is **`Ready for Distribution`** (`https://apps.apple.com/in/app/nearmatch/id6840116941`).
    - **In-Flight Update (`v1.2.0 (17)` + 3 `NearMatch Premium` Subscriptions, Submission `77092278-859e-4395-9aad-fcea4c219e30`):** Apple's Dec 22 review (`iPhone 17 Pro Max`) returned **`Guideline 2.1 - Information Needed`** (*"we need access to a demo account with an expired subscription to review the entire purchase flow. Specifically, we are currently not able to access the in app purchase"*). All 3 `NearMatch Premium` subscription records + group (`22678445`) remained **`Ready for Review`** (`0` metadata errors; the Dec 20 10:18 AM EULA notice was already resolved in `1.2.0` `en-US` Description at 12:55 PM on Dec 20).
  - **Root Cause Proven Across Supabase & RevenueCat:** A pre-submission Sandbox test purchase (`nearmatch.premium.weekly`, `original_transaction_id: 2000001281521268`) made on `2026-12-20T02:16:35Z` while logged into `app.review@nearmatch.in` (`c3eeedfe-510d-4fbb-af18-f6dad39b543f`) auto-renewed daily 7 times (`Dec 21`–`Dec 27`), keeping `state.premium = true` in **both** Supabase `public.entitlements` and RevenueCat (`Purchases.getCustomerInfo()`), which caused `PremiumPlans` to hide the 3 plan cards and prevented `/paywall` from triggering. Physical-device testing in Delhi had also left `app.review@nearmatch.in` at `POINT(77.05 28.56)` with `0` nearby Discover candidates.
  - **Live Server & Demo Account Fixes Applied & Verified:**
    1. **RevenueCat (`7d89dc45`):** Deleted stale Sandbox customer `c3eeedfe-510d-4fbb-af18-f6dad39b543f`; verified live `GET /v1/subscribers/c3eeedfe-510d-4fbb-af18-f6dad39b543f` returns `HTTP 201`, `entitlements: {}`, `subscriptions: {}`.
    2. **Supabase (`gsogrvpstliezlurjsvf`):** Set `public.entitlements` for `app.review@nearmatch.in` to an **expired subscription** (`tier = 'premium'`, `expires_at = '2026-12-21 02:16:35+00'`, `is_currently_active_premium = false`), restored Bengaluru coordinates (`POINT(77.59 12.97)`, `50 km` radius, `discover_candidates = 6`, `likes_used_today = 0`), and ensured locked admirers appear in `Likes → Liked You` (`incoming_likes_count = 4`).
    3. **Live `revenuecat-webhook` (`v7`, `ACTIVE`, `verify_jwt: false`):** Deployed guard ignoring residual `SANDBOX` auto-renewals for retired Dec 20 test transaction `2000001281521268` so Apple Sandbox renewals can never re-grant `premium` to `app.review@nearmatch.in` before a fresh reviewer Sandbox purchase.
    4. **Full Security Audit & Live Migration `0029` ([`supabase/migrations/0029_multi_photo_storage_policy.sql`](../supabase/migrations/0029_multi_photo_storage_policy.sql) — APPLIED LIVE):** Caught and fixed a storage RLS gap where `profile_photos_read` (from `0012`) checked `p.photo_path = objects.name` without `objects.name = any(p.photo_paths)` (added in `0022` for 6-photo galleries), and added missing covering index `admin_push_batches_delivery_idx` (`0` unindexed FKs, `32/32` public tables with RLS, `0` Security Advisor errors, `6/6` Edge Functions returning `HTTP 401` on unauthenticated probes, `0` secrets tracked in Git, and live `app.review@nearmatch.in` authenticated smoke test passing with `6` Bengaluru profiles + `0` cross-user RLS leaks).
  - **Client Purchase Flow & Guideline 3.1.2(c) Hardening (`src/lib/purchases.ts`, `src/components/premium-plans.tsx`, `src/app/legal/[doc].tsx`):**
    - Ignored retired Dec 20 Sandbox receipt (`2026-12-20T02:16:35Z`) in `hasActivePremium()` on the client as a dual-layer safeguard.
    - Added localized per-month unit price (`pkg.product.pricePerMonthString`) alongside dynamic savings on `nearmatch.premium.quarterly` (`3 Months`).
    - Added explicit `NearMatch Premium` subscription header on `/paywall`, a `View or switch plans` switcher on `/(tabs)/premium` when active, and `SFSafariViewController` (`WebBrowser.openBrowserAsync`) links for **Terms of Use (EULA)** (`https://www.apple.com/legal/internet-services/itunes/dev/stdeula/`) and **Privacy Policy** (`https://nearmatch.in/privacy.html`) so links open cleanly above `/paywall`'s native iOS `formSheet`; aligned `SUPPORT_EMAIL` in `src/app/legal/[doc].tsx` to `getsupport@nearmatch.in`.
    - Preserved Build `#17`'s exact native fingerprint (`1a21368817a6545e82de9527d9117bc1d6a7c5ec`) so `.eas/workflows/deploy.yml` publishes the `production` iOS OTA directly onto Build `#17`.
  - **Verification:** `tsc --noEmit` (`0` errors), ESLint (`0` errors, `0` warnings), `eas-cli workflow:validate .eas/workflows/deploy.yml` (valid), and `expo export --platform ios` (`1,899` modules, `7 MB` Hermes bundle, exit `0`).
  - **Remaining Step:** Reply to Apple's Dec 22 Guideline 2.1 message in App Store Connect confirming `app.review@nearmatch.in` now has an expired subscription with full access to all 3 `NearMatch Premium` plans, and click **Resubmit to App Review** on Submission `77092278-859e-4395-9aad-fcea4c219e30`.

## Earlier Update (20 December 2026)

- **`NearMatch` `v1.2.0 (17)` + ALL 3 `NearMatch Premium` SUBSCRIPTIONS SUBMITTED TO APPLE APP REVIEW (`Waiting for Review`, 5 Items, 4:08 AM IST):**
  - **Official Apple Review Submission ID:** **`77092278-859e-4395-9aad-fcea4c219e30`** (`https://appstoreconnect.apple.com/apps/6840116941/distribution/reviewsubmissions/details/77092278-859e-4395-9aad-fcea4c219e30`) — **`5 Items Submitted`** with `0` validation errors:
    1. **`iOS App 1.2.0` (`1.2.0 (17)`)** — EAS Build `dc0d3f6f-7195-452e-97ae-792eebce6f90` (`finished`), Auto-Submit `59118742-1cd1-4e16-8860-f7f839398b60` (`finished`), updated `What's New` and `v1.2.0` Sandbox review notes.
    2. **`NearMatch Premium` Subscription Group (`22678445`)** (`English (U.S.)` & `English (U.K.)`).
    3. **`NearMatch Premium Weekly` (`nearmatch.premium.weekly`, `6846990005`)** — updated across 175 regions to **₹299/week**, uploaded `1290×2796` Review Information screenshot.
    4. **`NearMatch Premium Monthly` (`nearmatch.premium.monthly`, `6846990725`)** — updated across 175 regions to **₹799/month**, uploaded `1290×2796` Review Information screenshot.
    5. **`NearMatch Premium 3 Months` (`nearmatch.premium.quarterly`, `6846991101`)** — updated across 175 regions to **₹1,499/3 months** (dynamic `Save 37% vs monthly`), uploaded `1290×2796` Review Information screenshot.
  - **Build `#15` (`947e89e2`) Failure Root Cause & Fix:** Decompressed EAS brotli log and confirmed `EAS_BUILD_INCOMPATIBLE_PODS_ERROR` (CocoaPods trunk read-only at `PurchasesHybridCommon 20.16.0` vs `react-native-purchases@12.1.0` requesting `21.3.0`). Verified live against CocoaPods trunk and pinned `react-native-purchases@11.1.1` (`PurchasesHybridCommon 20.16.0` → `RevenueCat 5.105.0`), plus dynamic quarterly savings % in [`src/lib/purchases.ts`](../src/lib/purchases.ts).
  - **RevenueCat (`7d89dc45`) 100% Configured & Validated:** 3/3 iOS products created, entitlement **`premium`** (`entl518a802ffd`) attached to all 3, Current Offering **`default`** (`ofrngfa4eab5759`) with `$rc_weekly`, `$rc_monthly`, `$rc_three_month`, Apple `.p8` IAP key `K5V428A7AY.p8` (`Valid credentials`), and live `200 OK` webhook.
  - **Proactive 24h Pre-Renewal Reminders ([`supabase/migrations/0028_renewal_reminders.sql`](../supabase/migrations/0028_renewal_reminders.sql) — LIVE & VERIFIED):** RLS-protected `public.subscription_renewal_reminders`, `dispatch_renewal_reminders()`, and hourly `pg_cron` `nearmatch_renewal_reminders_hourly` (`15 * * * *`, `active: true`); **`32/32` public tables RLS-enabled (`tables_without_rls: 0`)**.
  - **Reviewer Feed Reset & Verified:** With owner approval, deleted ONLY `app.review@nearmatch.in`'s 7 old v1.1.0 review swipes; verified `remaining_swipes: 0`, `review_matches: 0`, `review_blocks: 0`, `review_discoverable: true`, `6/6` Bengaluru demo profiles ready.
  - **Supabase Auth Email Confirmation Enabled & Hardened (20 Dec 2026, 4:30 AM IST):** Flipped **Confirm email ON** (`auth/providers`), verified `Secure email change`, `Secure password change`, `Require current password`, and `Prevent leaked passwords` are all ON (backed by verified Resend Custom SMTP `NearMatch <getsupport@nearmatch.in>`), fixed **Site URL** from `http://localhost:3000` → **`https://nearmatch.in`** (`HTTP/2 200`), and saved Redirect URLs **`https://nearmatch.in/**`** and **`nearmatchrebuild://**`**. Verified `app.review@nearmatch.in` and all 6 Bengaluru demo accounts are already `email_confirmed = true`.
  - **Only Remaining Step:** Await Apple App Review approval on Submission `77092278-859e-4395-9aad-fcea4c219e30` (`1.2.0 (17)` + all 3 `NearMatch Premium` subscriptions, typically 24–48 hours).

## Earlier Update (17 December 2026)

- **`v1.1.0 (14)` APPROVED & LIVE, Resend Custom SMTP Saved, `NearMatch-Admin` `100/100`, & `v1.2.0` (`Build #15`) Merged to `main` (17 Dec 2026, 6:50 AM IST):**
  - **App Store Connect:** Verified live via Apple Lookup API & App Store Connect that **`NearMatch` `1.1.0 (14)`** is **`Ready for Distribution`** (went live Dec 16, 2026 at 3:05 PM IST).
  - **Resend Custom SMTP (`nearmatch.in`):** Added all 5 DNS records on Hostinger (`TXT @` verification, `TXT resend._domainkey` DKIM, `CNAME rsend`/`send` SPF, `TXT _dmarc`), verified `nearmatch.in` **`Verified`** in Resend (`yfor2890`), tested live `SMTP_SSL` (`smtp.resend.com:465`) delivery (`Delivered` to `getsupport@nearmatch.in`), and confirmed saved in Supabase Auth (`Confirm email` kept OFF for `1.2.0` review).
  - **`NearMatch-Admin` (`https://nearmatch-admin.vercel.app/`):** Verified **`Super Security Agent: 100/100`** (`10 pass · 0 warn · 0 critical`), live Apple Sales & Trends downloads (`ASC_*` `.p8` active), and live GitHub commit history (`YadavMatch/NearMatch.Rebuild`).
  - **Pre-Build Verification & SDK 58 Parity:** Applied 6 SDK 58 patch bumps via `expo install --fix` (`expo@~58.1.4`, `@expo/ui@~58.2.0`, `expo-notifications@~58.1.12`, `expo-router@~58.1.1`, `expo-updates@~58.0.24`, `react-native-worklets@0.13.3`); verified `tsc --noEmit` (`0` errors), ESLint (`0` errors/warnings), `expo-doctor` (`19/20`, local macOS CocoaPods check only), `eas-cli workflow:validate .eas/workflows/deploy.yml` (valid), EAS `production` env (`EXPO_PUBLIC_REVENUECAT_IOS_KEY` set), `npx expo export --platform ios` (`1,899` modules, `7MB` Hermes bundle), and live Supabase (`31/31` tables with RLS, `6/6` Edge Functions `ACTIVE`, `nearmatch_push_4x_daily_ist` cron active).
  - **2 Critical Pre-Submission Audit Catches (MUST complete before submitting `1.2.0 (15)` to Apple Review):**
    1. **RevenueCat Offerings is EMPTY (`0` offerings):** Must create `default` Offering containing `nearmatch.premium.weekly`, `nearmatch.premium.monthly`, and `nearmatch.premium.quarterly` and confirm entitlement **`premium`** is attached to all 3 products.
    2. **`app.review@nearmatch.in` has `7` swipes from `1.1.0` review** (all 6 Bengaluru demo profiles swiped): Clear those 7 swipes (with owner consent) before submitting `1.2.0 (15)` so Apple's reviewer sees a full 6-profile Discover deck.

## Earlier Update (16 December 2026)

- **RevenueCat Webhook Live `200 OK` End-to-End Verified (`feature/storekit-subscriptions`, 16 Dec 2026, 3:30 AM IST):**
  - Triggered **Send Test Event** directly inside RevenueCat (`Supabase_Webhook`, `Active`, `Both Production and Sandbox`) against `https://gsogrvpstliezlurjsvf.supabase.co/functions/v1/revenuecat-webhook`.
  - Observed **`Response 200`** with body `{"ok":true,"ignored":"TEST"}` (Deno Execution ID `cfef13e9-431b-4d75-bb08-c2322d890c11`) AND verified **`POST | 200 | https://gsogrvpstliezlurjsvf.supabase.co/functions/v1/revenuecat-webhook`** at `2026-12-15T22:00:27.392Z` in live Supabase `function_edge_logs` (confirming shared Bearer auth matches `REVENUECAT_WEBHOOK_SECRET` end-to-end while unauthenticated probes remain locked at `401`).
- **Multi-Photo Profiles (`0022`), Story Carousel, About/Founder Screen & `v1.2.0` Readiness (`feature/storekit-subscriptions`, 16 Dec 2026, 2:12 AM IST):**
  - **Live Supabase Migration `0022` (`supabase/migrations/0022_multi_photos.sql` — APPLIED LIVE & VERIFIED):** Added `profiles.photo_paths text[]` (`<= 6` constraint, backfilled legacy `photo_path`, explicit `grant update (photo_paths) to authenticated`; verified `auth_can_update_photo_paths: true`, `max_six_constraint: 1`, `tables_without_rls: 0`).
  - **6-Photo Gallery & Story UX:** Added `addProfilePhoto`, `removeProfilePhotoAt`, `setPrimaryProfilePhoto`, and batch `galleryPathsFor` signing in `src/services/supabase-service.ts` (zero change to `discover_feed()` signature); rebuilt photo uploader in `src/components/profile-form.tsx` as a 3×2 grid; added frosted story progress bars + left/right tap cycling in `src/components/swipe-card.tsx`; upgraded `src/app/profile/[id].tsx` with a horizontal paged gallery (`1 / N`).
  - **About NearMatch & Founder Screen:** Created `src/app/about.tsx` (linked from Settings → ABOUT) with version readout, India mission/DPDP safety promise, and **Avnish Yadav · Founder & Director** card opening `https://nearmatch-admin.vercel.app/director`.
  - **Release Readiness:** Bumped `app.json` `"version"` to `"1.2.0"` on `feature/storekit-subscriptions` (`main` remains `1.1.0` untouched until Apple approves `1.1.0 (14)`). Verified `tsc --noEmit` (`0` errors), `./node_modules/.bin/eslint src/` (`0` errors/warnings), and clean iOS Hermes bundle export.

## Earlier Update (15 December 2026)

- **Connected Backend Features + Editorial Luxury Swipe Upgrade on `feature/storekit-subscriptions` (15 Dec 2026, 10:35 AM IST):**
  - **End-to-End Audit & Fixes (15 Dec 2026, 6:17 PM IST):**
    - Verified `20/20` public tables have RLS enabled (`tables_without_rls: 0`), `5/5` Edge Functions `ACTIVE` (`delete-account`, `push-dispatcher`, `verification-start` with `verify_jwt: true`; `revenuecat-webhook`, `verification-webhook` with `verify_jwt: false`), EAS production env vars (`EXPO_PUBLIC_REVENUECAT_IOS_KEY`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`) + valid `.eas/workflows/deploy.yml`, live Vercel Admin Portal (`login: 200`, `director: 200`, `audit_unauth: 401`, `config_unauth: 401`, `enrolled: true`), and both GitHub repos synced cleanly.
    - **Fixed 3 loopholes immediately:** (1) Applied migration `0021_dynamic_like_cap.sql` live so `enforce_swipe_limit()` reads `public.app_config.daily_like_cap` dynamically instead of hardcoded `6`; (2) wired `useAppConfig().config.dailyLikeCap` into `src/app/paywall.tsx`; (3) added upper-portrait framing offset (`emojiPortraitOffset`) in `src/components/swipe-card.tsx` for emoji-only profiles.
    - **CRITICAL REVIEW FEED RESTORED (approved & verified live):** Cleared `app.review@nearmatch.in`'s `9` stale Dec 11–12 swipes AND caught/fixed a second issue where physical-device testing had moved `app.review@nearmatch.in`'s stored coordinates ~1,724 km away from Bengaluru; restored Bengaluru coordinates (`12.9716, 77.5946`, `50 km` radius) and verified **`6/6` demo profiles (`Divya, Kabir, Nisha, Priya, Sana, Vikram`)** are now live & visible in `app.review@nearmatch.in`'s Discover feed (`0` swipes, `0` blocks).
  - **RevenueCat iOS Key & Live Webhook LOCKED & VERIFIED (15 Dec 2026, 6:12 PM IST):** Saved `EXPO_PUBLIC_REVENUECAT_IOS_KEY` into EAS Environment Variables (`production`, `preview`, `development`, plaintext) and gitignored `.env.local`; verified clean iOS Hermes bundle export with `EXPO_PUBLIC_REVENUECAT_IOS_KEY` loaded. Confirmed `REVENUECAT_WEBHOOK_SECRET` live on Supabase — live unauthenticated probe of `https://gsogrvpstliezlurjsvf.supabase.co/functions/v1/revenuecat-webhook` now returns `HTTP 401 {"error":"Unauthorized"}` (locked & ready for RevenueCat `200 OK` test/production events). Also pushed `NearMatch-Admin` cleanly to private `github.com/YadavMatch/NearMatch-Admin` (`07a0464`, `0` secrets tracked).
  - **SQL Migration `0020` (`supabase/migrations/0020_push_cron_schedule.sql` — APPLIED LIVE & ACTIVE on `gsogrvpstliezlurjsvf`):** Enabled `pg_cron` (`1.6.4`), created `service_role`-only `public.dispatch_scheduled_push_campaign()` (honors IST quiet hours `22:30–09:00`, matches IST time-of-day vibe, rotates the `24` witty templates, excludes deleted / `push_marketing_opt_in = false` users, dispatches batches of 100 to Expo Push via `pg_net`, logs every run to `push_deliveries`), and scheduled `nearmatch_push_4x_daily_ist` (`jobid: 1`, `schedule: '0 4,8,13,16 * * *'` = `09:30, 13:30, 18:30, 21:30 IST`, `active: true`).
  - **Live App Store Check (15 Dec 2026, 4:44 PM IST via Apple Lookup API):** `1.0` (`NearMatch.Rebuild`) is still the live India store version (`1.1.0 (14)` with `NearMatch` rename & exact couple icon is still in Apple's review queue — ~29h since submission).
  - **SQL Migration `0019` (`supabase/migrations/0019_v12_connected_features.sql` — APPLIED LIVE & VERIFIED on `gsogrvpstliezlurjsvf`):** Added `profiles.gender` (with column-level `UPDATE` grant to `authenticated`), `profiles_private.{interested_in, min_age, max_age}`, partial indexes on `swipes` & `entitlements`, covering FK indexes on `push_deliveries`, dropped duplicate `idx_matches_user_b_fk`, Priority Likes + gender/age filters in `discover_feed()` (same return signature, backward compatible with `1.0`/`1.1.0`), server-gated `incoming_likes()` ("See Who Liked You"), `discovery_preferences()` RPC, and `authenticated`-only flood-guarded `log_mobile_event()` telemetry RPC writing into `public.system_events`. Verified live: `has_gender_col=1`, `private_cols_count=4`, `auth_can_update_gender=true`, `rpc_count=4`, `partial_idx_count=2`, `discoverable_demo_count=6`, `review_acct_discoverable=true`, `0` anon security definer warnings, `0` duplicate/unindexed FK warnings.
  - **SDK 58 Patch Alignment:** Updated `expo@~58.1.3`, `@expo/ui@~58.1.2`, `expo-dev-client@~58.0.23`, `expo-router@~58.1.0` (`bunx expo install --check` up to date; `tsc --noEmit` `0` errors; `eslint` `0` errors/warnings; clean iOS Hermes bundle export).
  - **Live Admin Portal (`app_config`) & Telemetry:** Added `src/store/app-config.tsx` (Maintenance Mode gate in `_layout.tsx`, dynamic Welcome headline/tagline, dismissible Discover announcement banner, dynamic `dailyLikeCap`) and `src/lib/telemetry.ts` (forwards uncaught JS exceptions & Root `ErrorBoundary` crashes into `public.system_events`).
  - **Real "See Who Liked You" + Apple 3.1.2-Safe Premium:** Upgraded `src/app/(tabs)/likes.tsx` with `Liked You` (blurred Free preview / instant Like Back for Premium) & `You Liked` tabs; updated `src/app/(tabs)/premium.tsx` so every listed perk is genuinely implemented and server-enforced.
  - **Settings:** Added `src/components/discovery-filters.tsx` (Gender / Show Me / Age Range) and Apple Guideline 4.5.4 `Fun nudges & offers` toggle (`push_marketing_opt_in`) in `src/app/(tabs)/settings.tsx`.
  - **Editorial Luxury Swipe Experience:** Rebuilt `src/components/swipe-card.tsx` and `src/components/swipe-deck.tsx` with full-bleed portrait cards, espresso vignette scrim, serif editorial typography, frosted glass pills & directional stamps (`♥ LIKE` / `✕ PASS` / `✦ SUPER LIKE`), 120fps real-time depth-stack promotion via shared `dragProgress`, organic arc glide, and a 5-button floating dock (`↺ Rewind` · `✕` · `✦` · `♥` · `↗`).
  - **Live Infra Completed (14–15 Dec 2026):** `revenuecat-webhook` deployed live on Supabase (`ACTIVE`, `v1`, `verify_jwt: false`, ID `71f854d4-e25d-4508-a0be-328d63b01997`); Vercel Admin Portal (`https://nearmatch-admin.vercel.app`) redeployed live (`HusVSbj36jEtASsqsuMoyPuY5VCG`) with encrypted `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_TOTP_SECRET`, and `ADMIN_SESSION_SECRET`; GitHub remote switched to permanent SSH (`main` `1f5d84a` & `feature/storekit-subscriptions` synced).
  - **Verification (`feature/storekit-subscriptions`):** `tsc --noEmit` (`0` errors), `./node_modules/.bin/eslint src/` (`0` errors, `0` warnings), `npx expo export --platform ios` (clean Hermes bundle, `1,891` modules).

## Earlier Update (14 December 2026)

- **NearMatch Premium Subscriptions Created in App Store Connect & Wired End-to-End on `feature/storekit-subscriptions` (14 Dec 2026, 12:04 PM IST):**
  - **App Store Connect (`NearMatch Premium` · Group ID `22678445`):** Created all 3 Auto-Renewable Subscriptions with Availability (`175/176` regions), exact INR pricing, and saved `English (U.S.)` localizations — all in **`Prepare for Submission`** (active `1.1.0 (14)` Waiting for Review submission untouched):
    - **1 Week:** `nearmatch.premium.weekly` (Apple ID `6846990005`, **`₹499.00`**)
    - **1 Month:** `nearmatch.premium.monthly` (Apple ID `6846990725`, **`₹999.00`**)
    - **3 Months:** `nearmatch.premium.quarterly` (Apple ID `6846991101`, **`₹1,999.00`**)
  - **Mobile Client (`feature/storekit-subscriptions`):** Implemented [`src/lib/purchases.ts`](../src/lib/purchases.ts) (`react-native-purchases@12.1.0`, entitlement `'premium'`, guarded by `EXPO_PUBLIC_REVENUECAT_IOS_KEY`), Apple Guideline 3.1.1/3.1.2-compliant [`src/components/premium-plans.tsx`](../src/components/premium-plans.tsx) (live StoreKit `priceString`, Restore Purchases, Manage Subscription, auto-renewal disclosure, Terms & Privacy links), wired into `src/app/(tabs)/premium.tsx`, `src/app/paywall.tsx`, `src/app/(tabs)/_layout.tsx`, `src/components/tab-bar.tsx` (raised crown center tab when configured), `src/app/(tabs)/settings.tsx`, `src/store/auth.tsx` (binds RevenueCat `app_user_id` to Supabase UUID), `src/store/decisions.tsx` (`refreshEntitlement`), and updated Terms clause in `src/app/legal/[doc].tsx`.
  - **Backend Webhook:** Added [`supabase/functions/revenuecat-webhook/index.ts`](../supabase/functions/revenuecat-webhook/index.ts) (`verify_jwt: false` in `supabase/config.jsonc`) verifying `REVENUECAT_WEBHOOK_SECRET` in constant time, calling `grant_premium` / `revoke_premium`, and logging INR lifecycle events into `public.subscription_events` (feeding `NearMatch-Admin`).
  - **Verification (`feature/storekit-subscriptions`):** `npm run typecheck` (`0` errors), `./node_modules/.bin/eslint src/` (`0` errors, `0` warnings), `npx expo export --platform ios` (`1,889` modules, `6.9 MB` Hermes bundle, exit `0`), `bunx expo-doctor` (`19/20` — only 4 newly published SDK 58 patch bumps remain to apply via `bunx expo install --fix` before cutting `v1.2.0` Build `#15`).
- **iOS `1.1.0` (Build `#14`) SUBMITTED TO APPLE APP REVIEW & CLAIMED EXACT NAME `NearMatch` (14 Dec 2026, 11:23 AM IST):**
  - Renamed unused placeholder app `6825091315` (`in.nearmatch.avnish`) from `NearMatch` → `NearMatch Legacy Archive` (`HTTP 200`, non-destructive).
  - Renamed live app `6840116941` (`com.nearmatch.rebuild`) from `NearMatch.Rebuild` → **`NearMatch`** (`HTTP 200`, `0` errors).
  - Submitted **iOS Version `1.1.0` (Build `#14`)** to Apple App Review — Submission ID **`1382f5d1-ac82-4aa7-ab0c-f489c1b58261`** (`HTTP 200`, `0` validation errors, status: **`Waiting for Review`**).
  - Verified App Store Connect **Business → Paid Apps Agreement: `Active`** (through `22 Jul 2027`), **IndusInd Bank Ltd (`9962`, `INR`/`USD`, `Active`)**, **W-8BEN Tax Forms (`Active`)**, and **DSA (`Active`)** — 100% cleared to create INR subscription tiers inside `NearMatch Premium` (`22678445`).
  - **NearMatch Admin & Director Portfolio** deployed live 24/7 on Vercel (`https://nearmatch-admin.vercel.app` & `/director`, both verified `HTTP 200`).
- **Push Automation (`0018`), `NearMatch-Admin` Portal & Build `#14` Attached (11 Dec 2026, 8:00 AM IST):**
  - **Live Supabase (`gsogrvpstliezlurjsvf`):** Applied `0017` (`app_config`, `app_config_history`, `subscription_events`, `system_events`, `security_audits`, `admin_security_inventory()`, revoked `anon` execute on `public.is_blocked`) and `0018_push_campaigns.sql` (`1` active 4×/day IST campaign + `24` witty Hinglish/English jokey templates + `push_deliveries` + `push_marketing_opt_in`); deployed `push-dispatcher` Edge Function live (`ACTIVE`, `v1`, `verify_jwt: true`).
  - **App Store Connect (`6840116941`):** Build `1.1.0 (14)` passed processing (`Ready to Submit`), attached & saved cleanly on Version `1.1.0` (`0` validation errors, exact couple icon verified). Unreleased placeholder `6825091315` (`in.nearmatch.avnish`, `1.0 Prepare for Submission`) currently holds the name `NearMatch`; App Store Connect session expired right before renaming it & submitting — sign in once in the built-in browser pane to finish v1.1.0 submission.
  - **Standalone `NearMatch-Admin` (`/Users/nearmattch/Desktop/NearMatch-Admin`):** Built Next.js 15 Owner Command Portal (`getsupport@nearmatch.in`) with 30s rotating TOTP + one-time QR lock, high-tech motion & live IST telemetry, Errors & Warnings Console, live Super Security Agent, Zomato-style Push Campaigns Studio, and interactive 3D/constellation Director Portfolio (`/director`).
- **End-to-End Audit, Supabase Hardening & Apple `90101` Fix (11 Dec 2026, 6:15 AM IST):**
  - **Live Supabase (`gsogrvpstliezlurjsvf`):**
    - Deployed `delete-account` Edge Function live (`HTTP 201`, `ACTIVE`, `version: 1`, `verify_jwt: true`, `https://gsogrvpstliezlurjsvf.supabase.co/functions/v1/delete-account`).
    - Confirmed `public."SQL Editor"` no longer exists (`42P01`), **12/12 `public` tables have RLS enabled (`rowsecurity = true`)**, Security & Performance Advisors report **`0` Errors** (minor warnings: `public.is_blocked` executable by `anon`/`public`, duplicate index on `public.matches`), and `app.review@nearmatch.in` + `6` Bengaluru `demo.*` profiles are `is_discoverable = true` with `0` swipes/blocks.
    - Auth: `Custom SMTP = OFF`, `Confirm email = OFF`, `Allow new users to sign up = ON` (keep `Confirm email = OFF` until Custom SMTP is configured).
  - **App Store Connect (`6840116941`, Version `1.1.0` Draft Saved):**
    - Created iOS Version `1.1.0` (`Prepare for Submission`) with saved release notes and verified App Review info (`app.review@nearmatch.in`).
    - **PERMANENT RULE (`Apple Error 90101` / QA1623):** Build `#12` failed App Store Connect processing because `supportsTablet: false` dropped iPad support after `1.0.0 (10)` shipped with `supportsTablet: true`. **Never set `ios.supportsTablet: false` on `com.nearmatch.rebuild`.** Restored `ios.supportsTablet: true` in `app.json` and shipped **Build `#14` (`1.1.0 (14)`)** (`34b0dc74-ac81-4d4b-b661-d11ae71c604d`, runtime `4b52cd05`) + auto-submit (`dcf8ae38-9c62-4f01-a25b-3b75376debc0`) — both **`finished`** cleanly at `6:25:34 AM IST`.
    - **App Store Display Name (`HTTP 409`):** `NearMatch` is already owned by another app record in the owner's own Apple Developer account; reverted field to `NearMatch.Rebuild` pending owner decision (free up the old app's name or pick an alternate App Store title).
- **`v1.1.0` (Build `#12`) BUILT & UPLOADED TO APP STORE CONNECT (`main`, 11 Dec 2026, 5:59 AM IST):**
  - Fast-forward merged `feat/v1.1-build11` → `main` (`89cfa15`) and pushed to GitHub.
  - **Root cause found for GitHub-triggered `deploy.yml` native build failures (`f3be9cdf`, `b1937a04`):** Expo account `nearmatch.in2010` has **Credentials Protection** enabled, which blocks the GitHub App robot actor from reading iOS signing credentials (`Entity Not Authorized: Reading this credential requires the Release Manager role or higher`). Native iOS builds must therefore be run via authenticated Owner CLI (`bunx eas-cli build --platform ios --profile production --auto-submit`), while subsequent JS/asset pushes to `main` match the existing build's fingerprint and publish OTAs cleanly via `deploy.yml`.
  - **Build `#12` (`5720e9fe-f49b-4b1b-be62-4f45fb5217fd`) & Auto-Submit (`2762fae5-c298-4123-b93b-9d5499b07e78`) both `finished` cleanly:** `Version 1.1.0`, `Build number 12`, runtime fingerprint `9bc6e319896f62d155b0ee35d0bfd1215b64d928`, uploaded to `ASC App ID 6840116941` (`5:59:26 AM IST`). Ready to attach to a new `1.1.0` release in App Store Connect (and test immediately on TestFlight once Apple finishes processing).
  - Renamed app from `NearMatch.Rebuild` → `NearMatch` and bumped `version` to `1.1.0` in `app.json`; set `ios.supportsTablet: false`; updated splash screen to `#241611` + `heart-mark.png`; updated Android adaptive icon to `#241611` background.
  - Replaced default Expo blue icon with owner's exact uploaded custom artwork formatted as an opaque `1024×1024` PNG (`assets/images/icon.png`, `assets/images/android-icon-foreground.png`, `48×48` `assets/images/favicon.png`; verified `hasAlpha: no`).
  - Added `headerBackButtonDisplayMode: 'minimal'` in `src/app/_layout.tsx` (removes `< (tabs)` / `< welcome` iOS back labels).
  - Added inline **Forgot password?** flow (`src/app/sign-in.tsx`, `src/store/auth.tsx` → `resetPasswordForEmail`) and `aria-checked={consented}` on `/age-gate` consent checkbox.
  - Added `supabase/functions/delete-account/index.ts` (calls `delete_my_profile()`, purges `profile-photos/<uid>/*`, hard-deletes `auth.users` row via service-role Admin API) and wired `deleteMyProfile()` in `src/services/supabase-service.ts` to call it with graceful fallback to `delete_my_profile()`.
  - **Verification results on `feat/v1.1-build11`:** `npm run typecheck` (`0` errors), `./node_modules/.bin/eslint src/` (`0` errors, `0` warnings), `bunx expo install --check` (`Dependencies are up to date`), `bunx expo-doctor` (`20/20 checks passed`), `bunx eas-cli workflow:validate .eas/workflows/deploy.yml` (valid), `npx expo export --platform ios` (clean `5MB` Hermes bundle with `assets/images/welcome-bg.jpg` embedded), and live UI smoke test on `http://localhost:8081` (`0` console/network errors across `/welcome`, `/sign-in` Forgot Password, Discover, `/profile/p1`, `/likes`, `/messages`, `/settings`, and `/paywall`).
  - **Live `production` OTA check (`u.expo.dev`):** Confirmed `createdAt: 2026-12-10T22:39:49.340Z` for Build `#10` runtime `e75abaff8ff8da3638ac9250b7fc2c4c68923774` DOES include `welcome-bg.jpg` (`key: ea0698eef109b16efe1ffcb4ec597cb7`, `image/jpeg`). Build `#10` shows the old embedded floating-hearts screen on Launch #1 because `EXUpdatesLaunchWaitMs: 0`; a force-quit + reopen after ~10–15s on Wi-Fi loads the OTA, and Build `#11` will bake the sunset Welcome background directly into the binary from Launch #1.
- **App Store Review Status (`NearMatch.Rebuild`, App ID `6840116941`, Build `10` / `1.0.0`):**
  - **APPROVED & `Ready for Distribution` on Dec 11, 2026 at 4:16 AM IST!**
  - Submission `06424d7c-7d61-4650-b32f-4a1eb7cfaa44` (`Review Completed` / `Approved`) cleared the Dec 8 Guideline 2.1 Info Needed request after submitting our 7-point reply (`2:56 AM IST`, HTTP `201`), saved App Review Notes (`2,661` chars), and physical iPhone walkthrough (`nearmatch_review_walkthrough.mp4`, ID `69fdd8cb-4265-4ac5-ae2e-8bb6b7797797`).
  - Release mode is **`Automatically release this version`** (India App Store).
- **Live OTA & Supabase Review Prep (11 Dec 2026):**
  - Published `/paywall` iOS `formSheet` fix live to `production` via EAS Update (`Group: 46620d79-cc0d-4acf-acd9-eaa9b305b037`, `iOS Update ID: 01a2610f-a4d9-76d9-b6a9-9e2f3766e7c2`, runtime `e75abaff`).
  - Turned **Confirm email** OFF in Supabase Auth (`gsogrvpstliezlurjsvf/auth/providers`) to avoid the 2 emails/hr built-in SMTP cap during App Review (reconnect Custom SMTP like Resend and re-enable Confirm email after v1.0 approval).
  - Reset `app.review@nearmatch.in`'s test swipes/blocks/reports/matches cleanly and restored `is_discoverable = true` (all `6/6` active Bengaluru `demo.*` profiles verified live in `discover_feed`).
  - Staged & verified all 6 Expo SDK 58 package updates (`expo@~58.1.2`, `react-native@0.88.2`, `react-native-screens@~4.31.0`, `expo-router@~58.0.35`, `@expo/ui@~58.1.1`, `expo-status-bar@~58.0.6` + plugin) on branch `chore/sdk-58-updates` (`20/20` `expo-doctor`, `0` TS/ESLint errors, clean iOS export) — kept off `main` until Build `#10` clears review so Build `#10`'s native fingerprint (`e75abaff`) stays OTA-compatible.
- **App Store Connect Subscriptions Check (9 Dec 2026):**
  - Subscription Group **`NearMatch Premium`** (`ID: 22678445`, status `Prepare for Submission`) exists, with **`0` Auto-Renewable Subscriptions** and **`0` In-App Purchases** configured yet (no product IDs or prices created yet). Do not expose purchase buttons in production until products are created inside group `22678445` and wired via StoreKit/RevenueCat (Guideline 3.1.1).
- **Code & Documentation Updates (`main` / `feat/age-consent-and-docs`):**
  - Fixed blank iOS `formSheet` on `/paywall` (`src/app/paywall.tsx`, `src/app/_layout.tsx`) caught during Dec 10 iPhone TestFlight recording: removed the outer `flex: 1` wrapper around `ScrollView` and updated `sheetAllowedDetents` to `[0.55, 1]`.
  - Replaced the flat Welcome screen gradient in `src/app/welcome.tsx` with a clean, optimized `205 KB` (`756 × 1344`) full-bleed sunset beach background (`assets/images/welcome-bg.jpg`) using `expo-image` (`cachePolicy="memory-disk"`, `priority="high"`) and a full-height contrast scrim; removed `WelcomeEffects` orb/heart animations from Welcome to reduce GPU overhead.
  - Upgraded `src/app/age-gate.tsx` into a first-screen **18+ Acknowledgement & Consent** mask (DOB + mandatory consent checkbox + tappable Terms/Privacy links before Welcome → Sign Up/Log In).
  - Updated `src/store/decisions.tsx` and `src/app/(tabs)/settings.tsx` so **Withdraw consent** and **Delete account** clear local 18+ consent (`reset({ clearConsent: true })`) and return to `/age-gate`; added a server-entitlement-only `👑 NearMatch Premium active` membership row in Settings for recognized Premium members (`state.premium === true`).
  - Replaced boilerplate `README.md` with full system architecture, Mermaid onboarding/consent flow diagram, branch strategy, migration ledger, and release status.
  - Preserved `react-native-purchases` (`12.1.0`) separately on `feature/storekit-subscriptions`.

---

## What this app is

NearMatch, an Expo SDK 58 / React Native dating app for India, on Supabase.
Continuous Native Generation — there is no `ios/` or `android/` directory and
you must not create one. Native behaviour is configured in `app.json` and
config plugins.

Read `AGENTS.md` first. Its most important rule: **Expo's APIs move between
SDK releases, so do not answer from memory.** Check `package.json` for the
major, then read the matching versioned docs.

---

## The state of the database

Migrations `0001`–`0016` are in `main`.

| | |
| --- | --- |
| `0001` | the initial schema: profiles, matches, swipes, messages, blocks, reports, entitlements, verification_attempts |
| `0002`–`0004` | geo moved off `profiles` into `profiles_private`, feed rebuilt around it |
| `0005`–`0007` | profile photos, message push, premium and verification grant functions |
| `0008` | `verification_attempts.inquiry_id`, so a retried webhook is harmless |
| `0009` | `delete_my_profile()` — a member can erase their own account |
| `0010` | `is_discoverable` defaults false, clamped until a profile is ready |
| `0011` | proximity discovery: six radii, mutual eligibility, coarse locations |
| `0012` | the photo bucket policy, which used to let anyone read any photo |
| `0013` | advisory lock on the like cap |
| `0014` | message rate limits |
| `0015` | the moderation queue |
| `0016` | a fabricated date of birth no longer stands in for an 18+ declaration |

### Which of these are applied to the live project

**Verified live on `gsogrvpstliezlurjsvf` on 8 December 2026 (`supabase_mcp`):**
- `part1-preflight.sql`: `0008`, `0009`, `0010` (`is_discoverable` default + clamp trigger), and `messages` in `supabase_realtime` are all **applied** (`0` placeholder profiles discoverable).
- `A-preflight-0011-0016.sql`: all 8 checks for migrations `0011`–`0016` read **`applied`** (`0` fabricated `1900-01-01` dates of birth remain).
- `D-postcheck.sql`: **8 of 8 PASS**.
- `supabase/tests/verify_on_supabase.sql`: **26 of 27 PASS**. Only check `#4` (`No table left without a policy`) fails due to the `0`-row stray table `public."SQL Editor"` (`DROP TABLE` confirmations were auto-cancelled by the MCP client, so run `drop table if exists public."SQL Editor";` directly in the Supabase Dashboard SQL Editor).

Run `supabase/tests/verify_on_supabase.sql` in the SQL editor. It reports 27
checks covering `0001`–`0010` and `0016`. Checks 1 and 15 are expected to fail
locally but should pass on the live project.

**The paste-ready scripts are in [`docs/sql-editor/`](sql-editor/)**, with
their running order and what each one changes in that directory's README.
Parts 1–4 take the project to `0010`; files A→B→C→D take it from `0011` to
`0016`. All nine were tested end to end against real PostGIS on a database
seeded with the live project's own state, twice for idempotency — 27 of 27
checks PASS. Read file A's impact counts before running B and C: two steps
cannot be undone.

Two traps that the testing found, worth knowing if you write more of these:
the Supabase SQL Editor renders **only the last statement's result**, so a
read-only report has to be one statement; and `\echo` is a *psql*
meta-command that fails there, however well it works in the test harness.

---

## The two test harnesses, and why there are two

```
supabase/tests/run.sh              privileges, policies, triggers
supabase/tests/run_proximity.sh    anything geographic
```

`run.sh` **stubs PostGIS out** — `geography` becomes `text`, `st_dwithin`
becomes `true`. That is fine for what it tests and fatal for anything about
distance, so migrations that need real geometry carry a
`-- requires-postgis:` marker and `run.sh` skips them, saying so.

`run_proximity.sh` applies the whole chain against real PostGIS. It needs:

```bash
apt-get install -y postgresql-16-postgis-3
```

It skips with a message rather than passing vacuously if PostGIS is missing.
**CI has no PostGIS**, so the proximity assertions do not run there. If you
change `0011` or anything about distance, you must run this harness yourself.

Both need an unprivileged user: `runuser -u postgres -- bash supabase/tests/run.sh`.

### The RLS harness

`supabase/tests/verify_rls.mjs` attacks the **live** API as real users. It
scored 33/34 when last run. Before you run it:

- it needs a `.env` with `EXPO_PUBLIC_SUPABASE_URL` and `_ANON_KEY`
- it needs "Confirm email" turned **off** in Supabase Auth
- **it creates nine accounts it cannot delete.** They are prefixed
  `nearmatch.rls.` and have to be removed by hand under Authentication →
  Users. Do not run it casually.

---

## Open issues (live verification status)

- [#13](https://github.com/YadavMatch/My-rebuild/issues/13) — **Verified resolved live on 8 Dec 2026:** `0010` is applied and `placeholder profiles still discoverable` is `0`.
- [#20](https://github.com/YadavMatch/My-rebuild/issues/20) — **Verified resolved live on 8 Dec 2026:** `messages` is published in `supabase_realtime` (check 15 of `verify_on_supabase.sql` reads `PASS`).
- **Remaining launch cleanup:** Drop the empty `0`-row stray table `public."SQL Editor"` in the Supabase SQL Editor, decide whether to set `discovery_radius_m` on the `10` kept `demo.*` TestFlight seed accounts (currently `null`) or remove them before App Store launch, and re-enable **Confirm email** in Authentication settings.

---

## The identity check, and why it is stuck

Persona, Hosted Flow, opened in the system browser. Read
`docs/verification-provider.md` — it is long because the dead ends are
recorded, which is the point.

What works, verified: `verification-start` returns a hosted link; the
template asks for a government ID plus a selfie; India offers driving
licence, national ID, PAN, passport and voter ID, with **no Aadhaar**;
redaction works and sets `redacted-at`; nothing reaches the client but a
result.

**What blocks it is not code.** A completed inquiry parks at *Needs Review*
and no verdict event ever fires, so `verification-webhook` — which acts on
`inquiry.approved`/`declined`/`failed` and ignores `completed`, correctly —
never hears anything. Automating the verdict needs a Workflow with an
*Approve Inquiry* action, which Persona lists as **unavailable on its Startup
plan**.

So the first question is which plan the account is on. If it is Startup, this
feature cannot ship as designed and no amount of code changes that.

**There is a priced fallback if that happens.** `docs/verification-provider.md`
now carries *The alternatives, evaluated* — five providers against the same
four constraints. The useful one is **Didit**: $0.33 for a full check against
Sumsub's $1.35, an uncapped per-session delete, signed webhooks that carry
their own `live`/`sandbox` marker, a hosted flow needing no native SDK, and an
Aadhaar lookup against UIDAI that Persona does not offer at all. Two things to
confirm before counting on it — whether an Indian company can be billed (that
is the question that killed Stripe Identity, and nothing on Didit's site
answers it), and that its Indian document coverage is wide enough, since PAN
and voter ID are lookup fields there rather than documents it reads.

What switching does *not* fix is the cross-border problem: Didit defaults to
the EU and Sumsub names no India region, so a provider change relocates the
transfer rather than removing it.

Also outstanding there:

- The Sandbox webhook does not exist. Webhooks are **per-environment** and
  fail silently: a completed sandbox inquiry produced zero delivery attempts
  because the only webhook lived in Production. The endpoint is

  ```
  https://gsogrvpstliezlurjsvf.supabase.co/functions/v1/verification-webhook
  ```

  which was confirmed live on 27 November — `GET` returns 405, an unsigned
  `POST` returns 401 `Invalid signature`. Create it in **Sandbox**, subscribe
  it to `inquiry.approved`, `inquiry.declined`, `inquiry.failed` — **not**
  `inquiry.completed` — and set `PERSONA_WEBHOOK_SECRET` to that webhook's
  secret. The handler's responses tell the two failure modes apart: 401 in
  Persona's delivery log means the wrong secret, 503 means no secret is set,
  and no delivery attempts at all means the wrong environment. It answering
  401 rather than 503 today proves a secret *is* set — the Production one.
- Open item 4 of the decision record: Persona's own consent screen says
  biometric data is kept "for no more than 3 years" and used to "improve
  Persona's platform", while earlier `src/app/edit-profile.tsx` copy told
  users both images "are deleted once the check finishes". The ID Verification
  section in `src/app/edit-profile.tsx` was hidden for v1.0 (`2a3c653`), so
  users cannot trigger it in the release build, but resolving that policy
  contradiction remains a launch blocker before re-enabling verification.

---

## What is genuinely not built

**The moderation queue has no human.** `0015` makes reports queryable and
actionable by something holding the service key. There is no moderator UI, no
notification, no assignment, and resolving a report as `actioned` suspends
nobody. The store copy in `docs/product-spec.md` claims "real moderation";
that is not true yet, and the spec says so.

**Nothing inspects an uploaded photo.** The bucket, its policies and the
picker all work. Moderation on upload needs a service.

**There is no billing.** Premium works end to end in the database — the cap
lifts for a live entitlement, the feed ranks premium likers first — and there
is no way to buy one.

---

## Traps that cost time in this session

**Migration numbering.** `0002` collided once already: the live project had
`0002_hide_geo` applied while `main` carried `0002_verification_inquiry_id`.
The latter was renumbered to `0008`. Check both `main` and any open branch
before choosing a number.

**`run.sh`'s stubs can corrupt qualified calls.** Its sed replaces
`st_distance(pp.geo, me.geo)` with `0`, which turns
`extensions.st_distance(...)` into `extensions.0`. Hence the
`requires-postgis` marker.

**`service_role` in `run.sh` now has `BYPASSRLS`,** as Supabase's does.
Without it a service-role read returns nothing and reads as a broken
function.

**`information_schema.columns` says nothing about a function's OUT columns.**
A privacy check written against it returns no rows and passes vacuously. Use
`pg_proc.proargnames`/`proargmodes`.

**`@example.com` signups are rejected** by the project's Auth settings, so
test users need another domain. `verify_rls.mjs` uses `@gmail.com`.

**`saveLocation` used to invent a date of birth** (`1900-01-01`) when no
`profiles_private` row existed, which satisfied `0010`'s "has a date of birth"
clamp without the member ever having passed the age gate — a profile could go
into the deck claiming to be 18 with nobody having said so. **Fixed**:
`saveLocation` no longer sends the column, and `0016` makes it nullable, nulls
the existing sentinels, adds a check constraint so the next piece of code with
nothing to put there fails loudly, and hides anyone already discoverable on
one. The lesson generalises: a `not null` column with no honest value to put
in it gets a placeholder, and a placeholder satisfies every `is not null`
gate downstream.

**EAS CLI and Apple signing are now configured and working.**
`nearmatch.in2010` is authenticated, `bunx expo install --fix` and
`bunx expo-doctor` (`20/20`) run cleanly, `eas.json` carries
`EXPO_APPLE_TEAM_ID` (`KP5Y9FLN2S`), `appleTeamId`, `ascAppId` (`6840116941`),
and `autoIncrement: true`, and `EXPO_PUBLIC_SUPABASE_URL` / `_ANON_KEY` are
scoped to `production`, `preview`, and `development` in EAS. Production iOS
Build #10 (`e1c7fa1c-ce47-4597-b1ae-0f9950ef1258`, commit `cd7e979`, Version
`1.0.0`, Build `10`) and TestFlight submission
(`12805ae9-fbf6-4304-afe3-8ae1687c4d10`) both finished cleanly. Before any new
build or submission, follow the mandatory **Pre-Build & Pre-Submit Verification
Protocol** in `AGENTS.md` (past submission failures `532fdcc9`, `eaee37fd`, and
`430f78c0` came from re-submitting duplicate build numbers with
`EAS_UPLOAD_TO_ASC_VERSION_DUPLICATE`). Note that in sandboxed agent runs,
`eas-cli` requires unsandboxed execution to read `~/.expo/state.json`, and
`supabase_mcp` currently returns `oauth2: cannot fetch token: 404 Not Found`
until re-authenticated.

**The agent proxy blocks git ref deletion** (HTTP 403), so stale branches
have to be deleted in GitHub's UI.

---

## Test accounts cleanup in the live project

Cleaned up live on 8 December 2026: **140** harness/test accounts (`nearmatch.rls.*`, `nearmatch.feedcheck.*`, `rt*`, `live.*`, `app.*`, `setup.*`, `pair.*`, `msg.*`, `cap*`, `bucket.*`, `probe.*`, `viewer.*`, `loc.*`) were deleted from `auth.users`. Remaining (`11` total):

- `1` owner account: `yfor2890@gmail.com` (`discovery_radius_m = 150000`)
- `10` `demo.*` seed profiles intentionally retained for TestFlight verification (note: `discovery_radius_m` is `null` on these rows, so `discover_feed()` hides them until a radius is set)

Sandbox Persona inquiries created during testing were all redacted.

---

## If you are an agent picking this up

The owner's standing rules are in their preferences and they matter:

- read the actual files before proposing changes; do not guess IDs, keys or
  API behaviour
- ask before anything destructive, before touching live Supabase RLS or auth
  settings, and before EAS builds or submissions
- never leave mocked logic in place of real functionality unless asked, and
  label it if you do
- never commit or print API keys, `.p8` files, JWT secrets or Expo tokens
- **run the checks and quote the output.** Do not report something as working
  that you have not seen pass. This file tries to hold to that: where
  something is unverified it says so.

### 2026-12-16 · feature/storekit-subscriptions

Apple 1.1.0 stays in review. The 1.2.0 client changes are prepared on this branch only. No new binary or OTA was published. Profile detail remounts per member, plan loading follows the member ID, and the client refreshes public configuration on foreground and database changes.

Production backend flow after applying 0023–0027 (requires the admin portal's 0017 tables)

- Admin → service-role reads and moderated writes → action history. Mobile clients read only public configuration columns. Configuration and history are written atomically.
- Manual push preview or dispatch → push-dispatcher → admin_push_targets. Scheduled dispatch → pg_cron → the same target selector → Expo → ticket reconciliation. Provider acceptance does not prove delivery. The server and Edge Function share PUSH_DISPATCH_SECRET.
- RevenueCat → authenticated webhook → apply_billing_event → deduplicated receipt, ledger and entitlement transaction. Sandbox sales are excluded from INR totals. Account deletion preserves anonymous aggregate sales.
- Database health checks run every 15 minutes. The admin project runs a daily audit and Apple report sync.

Verified typecheck, lint, Expo Doctor 20/20, dependency check, workflow validation and iOS Hermes export. SQL tests under supabase/tests roll back their fixtures. Production previews passed for all four audiences. Still pending real purchase and device delivery tests, mobile release, and authenticated device QA.

## 2026-12-31 · feature/v1.3-apple-signin · Member pauses

Settings → Pause & Resume → my_membership → member_pauses → discovery filters and benefit_access.
Premium tab → pause or resume benefits → same authenticated RPC.
Store webhook → entitlements → roll_benefit_time → updated access balance.

Migration 0031 deployed. Discovery suppression is independent of profile eligibility.
Frozen time persists through normal expiry, paid extensions add time, and early revocation removes the revoked remainder.
The store still bills and the admin expiry date remains the store term. Store management stays separate.
No customer account was paused for testing. Run scripts/check-pauses.cjs with @electric-sql/pglite installed in a test environment.
Typecheck, lint, isolated PostgreSQL timing tests and iOS export passed. Pending device tests with sandbox purchases, signed build and release.

## 2026-12-31 · feature/v1.3-apple-signin · iOS release preparation

Aligned Expo SDK 58 patch dependencies. Excluded the local AnyDesk alias from packaging.
Owner CLI → signed EAS production build → TestFlight → review. Prior workflow credential failures require a release-authorized identity.
Passed typecheck, lint, Expo install check, Doctor (20/20), workflow validation and iOS export. Device, Apple sandbox and review pending.

## 2026-12-31 · feature/v1.3-apple-signin · 1.3.0 (20)

Commit e262c6b → signed EAS build d5638da9-c51f-4ed4-a29c-4be36c600f9b → App Store Connect VALID → internal TestFlight IN_BETA_TESTING → WAITING_FOR_REVIEW at 23:34 IST. Submission ddf07a90-5541-4b6a-8d8e-141101806a8a. Manual release only.
Dedicated free review login tested, Discovery hide/show RPC passed, simulated billing lifecycle passed in a rolled-back transaction. No existing subscription was altered.
Pending before release: physical iPhone, Apple sign-in and real sandbox purchase/restore, freeze/renew/resume, refund and messaging. Instruments detected only the Mac. CoreSimulator unavailable. Maestro flow prepared but not executed (hosted job requires paid plan).

## 2027-01-01 · feature/v1.3-apple-signin · 1.3.0 rejection repairs

Reviewed fix branch → codex/review-130-ready-* push → EAS validation → production iOS build → TestFlight upload. No main push or public OTA. Manual workflow runs and the reserved ready-test branch validate only.
Cloud validation passed in run 01a2cd7c-5972-7d2e-a6c4-d3b57acfa233 after generating Expo types for clean checkouts. Signing requires the YadavMatch GitHub robot to have Release Manager. Actual replacement and Apple resubmission remain untested. Never trigger for pending or approved submissions. Preserve manual release.
