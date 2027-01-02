# NearMatch

An 18+ proximity-based dating and social discovery mobile application for India, built with **Expo SDK 58 (React Native)**, **Expo Router**, **Supabase** (PostgreSQL + PostGIS, Row-Level Security, Realtime, Private Storage, Edge Functions), and **EAS Build / Submit / Update**.

> **Continuous Native Generation (CNG):** Native behavior is configured through [`app.json`](app.json) and Expo config plugins ([`plugins/`](plugins/)). Do not commit or hand-edit generated `ios/` or `android/` folders. Always follow [`AGENTS.md`](AGENTS.md) before modifying Expo/React Native code or running EAS builds.

---

## Table of Contents

1. [System Architecture](#system-architecture)
2. [Onboarding, 18+ Consent & Navigation Flow](#onboarding-18-consent--navigation-flow)
3. [Core Product Logic & Safety Guardrails](#core-product-logic--safety-guardrails)
4. [Repository Layout](#repository-layout)
5. [Branching & Sync Discipline](#branching--sync-discipline)
6. [Database Schema & Migrations (`0001`–`0030`)](#database-schema--migrations-00010030)
7. [Local Development & Verification Gates](#local-development--verification-gates)
8. [EAS Build, Release Ledger & App Store Status](#eas-build-release-ledger--app-store-status)
9. [Documentation Index](#documentation-index)

---

## System Architecture

```mermaid
flowchart LR
  subgraph Client["Mobile App (Expo SDK 58 / React Native / TypeScript)"]
    Router["Expo Router (src/app/)"]
    ConfigCtx["AppConfigProvider (src/store/app-config.tsx)"]
    AuthCtx["AuthProvider (src/store/auth.tsx)"]
    DecCtx["DecisionsProvider (src/store/decisions.tsx)"]
    Svc["DataService Contract (src/services/)"]
    Router --> ConfigCtx
    Router --> AuthCtx
    Router --> DecCtx
    Router --> Svc
  end

  subgraph Supabase["Supabase (ap-south-1 · gsogrvpstliezlurjsvf)"]
    Auth["Supabase Auth"]
    DB["PostgreSQL + PostGIS + RLS"]
    RT["Realtime (messages)"]
    Storage["Private Photos Bucket (Signed URLs)"]
    Edge["Edge Functions (delete-account, push-dispatcher, revenuecat-webhook, verification-start, verification-webhook)"]
  end

  subgraph External["External Platforms"]
    APNs["Expo Push / Apple APNs"]
    ASC["App Store Connect / StoreKit (NearMatch Premium · 3 INR Tiers Ready)"]
    KYC["ID Verification Provider (v1.2: Persona / Didit)"]
  end

  AuthCtx <--> Auth
  Svc <--> DB
  Svc <--> RT
  Svc <--> Storage
  Svc <--> Edge
  DB -->|Match & Message Triggers| APNs
  Client <-->|StoreKit / RevenueCat| ASC
  ASC -.->|RevenueCat Webhook -> grant_premium + subscription_events| Edge
  Edge -.->|Hosted Flow + Signed Webhook| KYC
```

---

## Onboarding, 18+ Consent & Navigation Flow

NearMatch enforces a strict **18+ Acknowledgement & Consent** gate before account creation, aligning with **India's Digital Personal Data Protection (DPDP) Act, 2023 (Section 9)** and Apple App Store 18+ safety standards.

```mermaid
flowchart TD
  Start(["App Launch"]) --> Hydrate["Hydrate AsyncStorage + Supabase Session"]
  Hydrate --> UnderageCheck{"underageBlockedAt set?"}
  UnderageCheck -- Yes --> Underage["/underage (Permanent Hard Stop)"]
  UnderageCheck -- No --> AgeCheck{"ageConfirmedAt set?"}

  AgeCheck -- No --> AgeGate["/age-gate: 18+ Acknowledgement & Consent\n(DOB DD/MM/YYYY + Required Consent Checkbox\n+ Terms & Privacy Links)"]
  AgeGate --> IsAdult{"DOB >= 18 & Consented?"}
  IsAdult -- "Under 18" --> BlockMinor["blockUnderage() — Zero Data Sent to Server"] --> Underage
  IsAdult -- "18+ Confirmed" --> Welcome

  AgeCheck -- Yes --> WelcomeCheck{"seenWelcome?"}
  WelcomeCheck -- No --> Welcome["/welcome\n(Continue with Apple · Create Account · Sign In · Skip for Now)"]
  WelcomeCheck -- Yes --> Tabs

  Welcome -->|"Continue with Apple (iOS)"| NeedsSetup{"Placeholder Name / New Account?"}
  Welcome --> SignIn["/sign-in\n(Continue with Apple · Email Sign Up / Sign In · Forgot Password)"]
  SignIn -.->|"nearmatchrebuild://reset-password"| ResetPwd["/reset-password\n(Set New Password In-App)"] --> Tabs
  Welcome -->|"Skip for now"| Tabs

  SignIn --> NeedsSetup
  NeedsSetup -- Yes --> Setup["/profile-setup\n(Pre-filled Apple First Name, Bio, Interests, Photo, Location)"] --> Tabs
  NeedsSetup -- No --> Tabs

  subgraph Tabs["Main App Tabs (src/app/(tabs)/)"]
    Discover["Discover (Proximity Swipe Deck)"]
    Likes["Likes"]
    Messages["Messages (Realtime Chat)"]
    Settings["Settings (Range, Profile, Legal, Safety)"]
    Premium["Premium (Server Entitlement-Backed · Gated until IAP Live)"]
  end

  Settings -->|"Withdraw Consent / Delete Account"| ClearConsent["Clear Server Profile + reset({ clearConsent: true })"] --> AgeGate
```

---

## Core Product Logic & Safety Guardrails

| Capability | Where Enforced | Current State |
| --- | --- | --- |
| **18+ Age & Consent Gate** | `src/app/age-gate.tsx`, `src/store/decisions.tsx`, migrations `0010` & `0016` | **Live** — Timestamped DOB + explicit consent checkbox before sign-up; server check rejects fabricated DOBs and clamps `is_discoverable`. |
| **Privacy-First Proximity** | `profiles_private` + `discover_feed()` (migrations `0002`–`0004`, `0011`) | **Live** — Coordinates live in owner-only `profiles_private`, snapped to ~1 km grid; 6 selectable radii with mutual eligibility. |
| **Swipe, Rewind & Match Engine** | `swipes_create_match` + `swipes_rate_limit` + `rewind_swipe()` + `notify_on_match()` (migrations `0001`, `0013`, `0021`, `0030`), `src/store/decisions.tsx` | **Live (DB `0030` + `feature/v1.3-apple-signin`)** — Server-side mutual match creation + instant background `"It’s a Match!"` Expo push notification (`notify_on_match`); `DecisionsProvider` hydrates `liked`, `passed`, `blocked`, and `likesUsedToday` from `public.swipes` & `public.blocks` across sign-outs/devices; server-backed `Rewind (↺)` (`rewind_swipe(uuid)`) safely deletes unmatched swipes (anytime for `pass` or active Premium; latest within 5 min for free tier so the daily cap cannot be bypassed). |
| **Realtime Chat, Read Receipts, Unmatch & Push** | `supabase_realtime` (`messages`), `0006` & `0030` triggers/policies, `0014` rate limit, `src/app/chat/[id].tsx` | **Live (DB `0030` + `feature/v1.3-apple-signin`)** — 20 msg/min global and 60 msg/hr per-match server limits; live `INSERT`/`UPDATE` Realtime sync with column-restricted `read_at` updates (`✓ Sent` / `✓✓ Seen` + unread dot in Messages); in-chat `···` menu with **View profile**, **Unmatch** (`matches_unmatch` RLS policy), and **Report or block**; push suppressed for blocked users. |
| **Blocking & Reporting** | `src/app/profile/[id].tsx`, `src/app/report/[id].tsx`, migration `0015` | **Live in-app + DB** — Blocking enforced across 9 server call sites; reporting also blocks immediately. Moderator UI / photo upload screening planned for v1.1. |
| **Sign in with Apple (`v1.3.0`)** | `app.json`, `src/lib/apple-auth.ts`, `src/components/apple-sign-in-button.tsx`, `src/store/auth.tsx`, `src/app/welcome.tsx`, `src/app/sign-in.tsx`, `src/components/profile-form.tsx` | **Ready on `feature/v1.3-apple-signin`** — Native iOS `ASAuthorizationAppleIDButton` (`expo-apple-authentication@~58.0.3`, `ios.usesAppleSignIn: true`) exchanges `identityToken` via `supabase.auth.signInWithIdToken({ provider: 'apple' })` (no 6-month `.p8` OAuth rotation required), pre-fills first name in `/profile-setup` on first authorization, silently handles `ERR_REQUEST_CANCELED`, and auto-signs out on iOS credential revocation. Apple Bundle ID `com.nearmatch.rebuild` (`APPLE_ID_AUTH`) & Supabase Apple provider (`external.apple: true`) verified active. |
| **Password Recovery** | `src/app/sign-in.tsx`, `src/store/auth.tsx`, `src/hooks/use-auth-deep-links.ts`, `src/app/reset-password.tsx` | **Ready on `feature/v1.3-apple-signin`** — `resetPasswordForEmail` sends `redirectTo: 'nearmatchrebuild://reset-password'`; `useAuthDeepLinks()` consumes incoming recovery tokens/codes and opens `/reset-password` to set a new password via `supabase.auth.updateUser({ password })`. |
| **Withdraw Consent & Deletion** | `src/app/(tabs)/settings.tsx`, `delete_my_profile()` (`0009`), `supabase/functions/delete-account` | **Live (Hard Delete ACTIVE)** — Withdraw Consent hides profile & signs out; Delete Account invokes live `delete-account` Edge Function (`ACTIVE`, `v1`, `verify_jwt: true` — soft-deletes profile, purges `profile-photos/<uid>/*`, hard-deletes `auth.users` row) with graceful fallback to `delete_my_profile()`. Both clear local consent and return to `/age-gate`. |
| **Premium Subscriptions** | `entitlements`, `grant_premium` / `revoke_premium` (`0007`), `subscription_events` (`0017`), `src/lib/purchases.ts`, `src/components/premium-plans.tsx`, `src/app/(tabs)/premium.tsx`, `src/app/paywall.tsx`, `supabase/functions/revenuecat-webhook` | **Ready on `feature/storekit-subscriptions` & App Store Connect (`v1.2`)** — All 3 INR auto-renewable subscriptions created & localized in App Store Connect group `NearMatch Premium` (`22678445`, status `Prepare for Submission`): **1 Week** (`nearmatch.premium.weekly`, `₹499`), **1 Month** (`nearmatch.premium.monthly`, `₹999`), **3 Months** (`nearmatch.premium.quarterly`, `₹1,999`). Client StoreKit/RevenueCat wrapper + Apple 3.1.1/3.1.2-compliant plan selector (live StoreKit prices, Restore Purchases, Manage Subscription, auto-renewal disclosure, Terms/Privacy links) + `revenuecat-webhook` Edge Function are wired and verified; gated automatically by `EXPO_PUBLIC_REVENUECAT_IOS_KEY` so unconfigured builds stay Guideline 3.1.1 safe. |
| **Identity Verification** | `supabase/functions/verification-start`, `verification-webhook` | **Hidden for v1.0** — Blocked by Persona Startup plan lacking automated *Approve Inquiry* workflow; **Didit** evaluated as v1.1 fallback (see [`docs/verification-provider.md`](docs/verification-provider.md)). |

---

## Repository Layout

```text
NearMatch.Rebuild/
├── .eas/workflows/
│   └── deploy.yml                  # EAS CI workflow (iOS fingerprint -> build/submit or OTA update)
├── assets/                         # App icons, splash icon, heart mark
├── docs/                           # Architecture, handoff, launch checklist, SQL runbooks
│   ├── handoff.md                  # Source-of-truth engineering handoff & live status
│   ├── going-live.md               # Pre-launch checklist
│   ├── product-spec.md             # Product spec & claim-by-claim status table
│   ├── data-model.md               # Database schema & RLS architecture
│   ├── supabase-setup.md           # Supabase configuration reference
│   ├── verification-provider.md    # KYC evaluation (Persona vs Didit/Sumsub/Veriff/Stripe)
│   └── sql-editor/                 # Paste-ready idempotent SQL Editor scripts (Parts 1–4, A–D)
├── plugins/
│   └── disable-sandboxing.js       # Xcode config plugin (ENABLE_USER_SCRIPT_SANDBOXING = NO)
├── src/
│   ├── app/                        # Expo Router screens
│   │   ├── (tabs)/                 # Tab navigator: index (Discover), likes, messages, premium, settings
│   │   ├── age-gate.tsx            # First-screen 18+ acknowledgement & consent gate
│   │   ├── underage.tsx            # Permanent under-18 stop screen
│   │   ├── welcome.tsx             # Welcome entry (Create Account / Sign In / Skip)
│   │   ├── sign-in.tsx             # Email/password signup, login, and inline Forgot Password reset
│   │   ├── reset-password.tsx      # Deep-linked in-app password update screen
│   │   ├── profile-setup.tsx       # Initial profile onboarding
│   │   ├── edit-profile.tsx        # Profile editing
│   │   ├── profile/[id].tsx        # Full profile view + Report / Block controls
│   │   ├── chat/[id].tsx           # Realtime match conversation
│   │   ├── match/[id].tsx          # Full-screen match modal
│   │   ├── report/[id].tsx         # Native formSheet report flow
│   │   ├── legal/[doc].tsx         # Privacy Policy, Terms & Conditions, Data Request / Support
│   │   ├── paywall.tsx             # Daily like cap sheet + StoreKit plans
│   │   ├── about.tsx               # About NearMatch & Founder / Director Portfolio link
│   │   └── invite.tsx              # Native App Store invite share sheet & copy-link screen
│   ├── components/                 # Reusable UI components (editorial swipe-card/swipe-deck, tab-bar, premium-plans, discovery-filters, etc.)
│   ├── constants/                  # App name/tagline, theme tokens, typography
│   ├── hooks/                      # Color scheme, theme, push notification & auth deep-link routing
│   ├── lib/                        # Age math, location capture, photo signing, purchases (RevenueCat/StoreKit), push registration, error telemetry
│   ├── services/                   # DataService interface + Supabase / local seed implementations
│   ├── store/                      # AppConfigProvider, AuthProvider & DecisionsProvider (AsyncStorage + server sync)
│   └── types/                      # Shared TypeScript models & constants
├── supabase/
│   ├── migrations/                 # Ordered SQL migrations 0001 through 0030
│   ├── functions/                  # Edge Functions: delete-account, push-dispatcher, revenuecat-webhook, verification-start, verification-webhook
│   └── tests/                      # run.sh, run_proximity.sh, verify_on_supabase.sql, verify_rls.mjs
├── AGENTS.md                       # Mandatory agent & EAS pre-build verification protocol
├── app.json                        # Expo CNG configuration (bundleIdentifier, plugins, runtimeVersion)
├── eas.json                        # EAS build/submit profiles (autoIncrement, Team ID, ASC App ID)
└── package.json                    # Dependencies & scripts
```

---

## Branching & Sync Discipline

Keep `main` always buildable and App-Store-safe; isolate native/monetization changes on dedicated feature branches until verified and ready to ship.

| Branch | Purpose | Push / Merge Policy |
| --- | --- | --- |
| `main` | Production release line (triggers `.eas/workflows/deploy.yml` on push) | Only merge after `typecheck`, `lint`, `expo-doctor`, and `expo export --platform ios` pass cleanly. |
| `feat/v1.1-build11` | Complete `v1.1.0` (Build `#11`) release candidate: renamed app `NearMatch`, owner-supplied custom `1024×1024` opaque PNG app icon + `#241611` splash, `supportsTablet: false`, minimal iOS back buttons, Forgot Password reset flow, `delete-account` hard-delete Edge Function, `aria-checked` on age-gate checkbox, and all 6 SDK 58 updates | Verified `20/20` on `expo-doctor`, `0` TS/ESLint errors, clean iOS export, and live UI smoke test; awaiting owner approval to merge to `main` and trigger Build `#11`. |
| `chore/sdk-58-updates` | SDK 58 package updates (`expo` `58.1.2`, `react-native` `0.88.2`, `react-native-screens` `4.31.0`, `expo-router` `58.0.35`, `@expo/ui` `58.1.1`, `expo-status-bar` `58.0.6` + plugin) verified `20/20` on `expo-doctor` | Included in `feat/v1.1-build11`. |
| `feat/age-consent-and-docs` | First-screen 18+ acknowledgement & consent gate, recognized-Premium indicator, and full engineering `README.md` / `handoff.md` sync | Merged into `main`. |
| `feature/storekit-subscriptions` | Complete StoreKit / RevenueCat (`react-native-purchases` `12.1.0`) Premium IAP integration (`src/lib/purchases.ts`, `src/components/premium-plans.tsx`, `Premium` tab, `/paywall`, `TabBar`, `Settings`, `auth.tsx`, `decisions.tsx`, `supabase/functions/revenuecat-webhook`) mapped to App Store Connect group `22678445` (`₹499/wk`, `₹999/mo`, `₹1,999/3mo`) | Ready for `v1.2`: keep isolated from `main` while `1.1.0 (14)` is `Waiting for Review`; merge once RevenueCat project keys & webhook secret are connected. |

---

## Database Schema & Migrations (`0001`–`0030`)

All 30 migrations (`0001`–`0030`) are verified **applied** on live Supabase project `gsogrvpstliezlurjsvf` (`ap-south-1`, `32/32` public tables with RLS enabled):

| Migration | Responsibility |
| --- | --- |
| `0001_initial_schema.sql` | Core tables: `profiles`, `matches`, `swipes`, `messages`, `blocks`, `reports`, `entitlements`, `verification_attempts` |
| `0002`–`0004` | Moves geo coordinates off `profiles` into owner-only `profiles_private`; rebuilds `discover_feed` |
| `0005`–`0007` | Private profile photos, message push trigger, `service_role`-only `grant_premium` / `revoke_premium` / verification grants |
| `0008_verification_inquiry_id.sql` | Idempotent `verification_attempts.inquiry_id` for retried webhooks |
| `0009_account_deletion.sql` | `delete_my_profile()` RPC for permanent self-service account deletion |
| `0010_discoverable_when_ready.sql` | `is_discoverable` defaults false; trigger clamps until profile + DOB are complete |
| `0011_proximity_discovery.sql` | Six selectable discovery radii, mutual eligibility, ~1 km coarse locations |
| `0012_photo_access.sql` | Restricts profile photo bucket policies to authenticated members |
| `0013_swipe_lock.sql` | Advisory lock enforcing the daily free like cap (`6`/day) |
| `0014_message_rate_limit.sql` | Server-side messaging rate limits (20/min overall, 60/hr per match) |
| `0015_moderation_queue.sql` | Service-role report queue functions (oldest-first listing, claim, resolve) |
| `0016_declared_age.sql` | Eliminates `1900-01-01` sentinel DOBs; enforces honest 18+ age declaration |
| `0017`–`0029` | Admin portal & billing ledger (`app_config`, `subscription_events`, `billing_receipts`, `system_events`), 4×/day IST push campaigns (`pg_cron`), Priority Likes + `incoming_likes()`, dynamic `daily_like_cap`, 6-photo `photo_paths` + multi-photo storage RLS (`0029`), and 24h pre-renewal reminders (`0028`) |
| `0030_v13_core_fixes.sql` | Quota-safe `rewind_swipe(uuid)` RPC, `notify_on_match()` Expo push trigger on `public.matches`, column-restricted `messages.read_at` grant + `messages_mark_read` RLS policy, `matches_unmatch` `DELETE` RLS policy, and hiding `demo.*@gmail.com` seed profiles outside App Review windows |

### Database Test Suites

```bash
# Privileges, RLS policies, and triggers (PostGIS stubbed)
runuser -u postgres -- bash supabase/tests/run.sh

# Full geographic proximity assertions (requires real PostGIS)
runuser -u postgres -- bash supabase/tests/run_proximity.sh
```

Live verification queries live in [`supabase/tests/verify_on_supabase.sql`](supabase/tests/verify_on_supabase.sql) and [`docs/sql-editor/`](docs/sql-editor/).

---

## Local Development & Verification Gates

### Setup

```bash
bun install                 # or npm install
cp .env.example .env.local  # populate EXPO_PUBLIC_SUPABASE_URL & EXPO_PUBLIC_SUPABASE_ANON_KEY
bunx expo start             # launch dev server
```

> Always install Expo/React Native packages via `bunx expo install <pkg>` (never bare `npm`/`bun add`) so SDK 58 version constraints stay aligned.

### Mandatory Verification Before Commit / EAS Build

```bash
npm run typecheck                                        # 0 TypeScript errors
npm run lint                                             # 0 ESLint errors/warnings
bunx expo install --check                                # SDK dependency alignment
bunx expo-doctor                                         # 20/20 health checks
bunx eas-cli workflow:validate .eas/workflows/deploy.yml # Valid CI workflow YAML
npx expo export --platform ios                           # Clean Hermes bundle export
```

---

## EAS Build, Release Ledger & App Store Status

- **Expo Project:** `@nearmatch.in2010/nearmatch-rebuild` (`084a73e0-c7b8-4b28-969d-c2c0a5181b54`)
- **Apple App ID:** `6840116941` · **Bundle ID:** `com.nearmatch.rebuild` · **Team ID:** `KP5Y9FLN2S`

| Build | Version | Date | EAS Status | App Store Connect / Notes |
| --- | --- | --- | --- | --- |
| `#1` | `1.0.0 (1)` | Nov 21 / Nov 27, 2026 | Finished | Initial upload (`47141302`). |
| `#4` | `1.0.0 (4)` | Nov 28, 2026 | Finished | Uploaded (`af895bc1`). |
| `#7` | `1.0.0 (7)` | Dec 2, 2026 | Finished | Uploaded (`4ff09107`); superseded before submission. |
| `#10` | `1.0.0 (10)` | Dec 8–11, 2026 | **Finished** | **APPROVED & `Ready for Distribution` (Dec 11, 2026, 4:16 AM IST)** — Submission `06424d7c-7d61-4650-b32f-4a1eb7cfaa44` (`Review Completed` / `Approved`). Cleared Dec 8 Guideline 2.1 Info Needed with physical iPhone walkthrough (`nearmatch_review_walkthrough.mp4`), 7-point reply + saved App Review Notes, and live `/paywall` OTA fix (`fe4ec9c9`). |
| `#12` | `1.1.0 (12)` | Dec 11, 2026 | Finished (ASC Failed `90101`) | Built (`5720e9fe`) & uploaded (`2762fae5`), rejected by App Store Connect validation `90101` (QA1623) because `supportsTablet: false` removed iPad support that v1.0.0 shipped with. Fixed immediately by restoring `supportsTablet: true` for Build `#13`. |
| `#14` | `1.1.0 (14)` | Dec 11–16, 2026 | **Finished** | **APPROVED & `Ready for Distribution` (Dec 16, 2026, 3:05 PM IST)** — Live on India App Store under exact name **`NearMatch`** with owner's `1024×1024` couple icon, sunset Welcome screen, Forgot Password, live `delete-account` hard deletion, `supportsTablet: true`, and SDK 58 updates (Build `34b0dc74-ac81-4d4b-b661-d11ae71c604d`, Submission `1382f5d1-ac82-4aa7-ab0c-f489c1b58261`). |
| `#15` | `1.2.0 (15)` | Dec 20, 2026 | Errored (`INSTALL_PODS`) | Failed in CocoaPods (`EAS_BUILD_INCOMPATIBLE_PODS_ERROR`, `947e89e2`): CocoaPods trunk became permanently read-only at `PurchasesHybridCommon 20.16.0`, while `react-native-purchases@12.1.0` requested `21.3.0`. Fixed by pinning `react-native-purchases@11.1.1` (`PurchasesHybridCommon 20.16.0` → `RevenueCat 5.105.0`, both verified on CocoaPods trunk). |
| `#17` | `1.2.0 (17)` | Dec 20–31, 2026 | **Finished & LIVE** | **APPROVED & `Ready for Distribution` (Dec 31, 2026, 5:37 PM IST)** — Submission `77092278-859e-4395-9aad-fcea4c219e30` (`COMPLETE`, all **5/5 items `APPROVED`**): **`iOS App 1.2.0 (17)`** + **`NearMatch Premium` Group (`22678445`)** + **`nearmatch.premium.weekly` (₹299/wk)** + **`nearmatch.premium.monthly` (₹799/mo)** + **`nearmatch.premium.quarterly` (₹1,499/3mo)**. Verified live on public India App Store (`itunes.apple.com/lookup?id=6840116941&country=in` serving `version: "1.2.0"`) with live `PRODUCTION` ₹299 StoreKit → RevenueCat → Supabase billing verified end-to-end. |

> **Review Test Accounts:** `app.review@nearmatch.in` (`Aaranya`) and the `6` Bengaluru `demo.*@gmail.com` profiles (`Divya, Kabir, Nisha, Priya, Sana, Vikram`) on `gsogrvpstliezlurjsvf`. Note: `0030` sets `is_discoverable = false` on `demo.*@gmail.com` while `v1.2.0` is live so real Bengaluru users do not see dummy profiles — flip `is_discoverable = true` on those 6 demo profiles right before submitting `v1.3.0` to Apple App Review.

---

## Dated Change, Branch & Remaining Work Log

Every change made to NearMatch is recorded here by date and branch so local and GitHub remain a complete source of truth.

| Date (IST) | Branch | Changes Made | Still Pending / Blocked |
| --- | --- | --- | --- |
| **2026-12-31** | `feature/v1.3-apple-signin` | **All 5 Live User-Facing Flow Fixes + Invite Share Screen + Live Migration `0030` Verified (`11:05 PM IST`):**<br>• **Live Supabase Migration [`0030_v13_core_fixes.sql`](supabase/migrations/0030_v13_core_fixes.sql) (`APPLIED LIVE` on `gsogrvpstliezlurjsvf`):** Added quota-safe `public.rewind_swipe(uuid)` (`SECURITY DEFINER`, `authenticated`-only, refuses matched swipes, enforces 5-minute latest-like window for free tier so the daily like cap cannot be farmed while allowing anytime unmatched rewind for `pass` & active Premium); added `public.notify_on_match()` + `matches_notify` trigger sending `"It’s a Match!"` Expo push alerts (`data.url = '/chat/' \|\| new.id`) to the waiting member; granted column-only `UPDATE (read_at)` on `public.messages` + `messages_mark_read` RLS policy (`body`/`sender_id` remain immutable); added `matches_unmatch` `DELETE` RLS policy; and set `is_discoverable = false` on the 6 `demo.*@gmail.com` review profiles (`32/32` RLS tables, `0` Security/Performance Advisor errors).<br>• **1. Password Recovery Deep Link & In-App Reset ([`src/store/auth.tsx`](src/store/auth.tsx), [`src/hooks/use-auth-deep-links.ts`](src/hooks/use-auth-deep-links.ts), [`src/app/reset-password.tsx`](src/app/reset-password.tsx), [`src/app/_layout.tsx`](src/app/_layout.tsx)):** `resetPasswordForEmail` now passes `redirectTo: 'nearmatchrebuild://reset-password'`; incoming recovery tokens/codes establish the session and open `/reset-password` to call `supabase.auth.updateUser({ password })`.<br>• **2 & 3. Server-Backed Rewind & Server-Hydrated Decisions ([`src/store/decisions.tsx`](src/store/decisions.tsx), [`src/services/supabase-service.ts`](src/services/supabase-service.ts)):** Hydrates `liked`, `passed`, `blocked`, and `history` (`likesUsedToday` & `Likes → You Liked`) from `public.swipes` + `public.blocks` on sign-in, and wires `undo()` to `rewind_swipe(uuid)` so rewound profiles can be re-swiped cleanly without `(actor_id, target_id)` conflicts.<br>• **4 & 5. Real Read Receipts, Unread Dots & Unmatch ([`src/components/message-bubble.tsx`](src/components/message-bubble.tsx), [`src/app/chat/[id].tsx`](src/app/chat/[id].tsx), [`src/app/(tabs)/messages.tsx`](src/app/(tabs)/messages.tsx)):** Subscribes to both `INSERT` and `UPDATE` Realtime events on `public.messages`, marks incoming messages read on open/arrival, renders `✓ Sent` / `✓✓ Seen` receipts + unread indicator dots in Messages, and adds a `···` chat menu with **View profile**, **Unmatch**, and **Report or block**.<br>• **6. Functional App Store Invite Screen ([`src/app/invite.tsx`](src/app/invite.tsx), [`src/app/(tabs)/settings.tsx`](src/app/(tabs)/settings.tsx)):** Replaced the `"coming soon"` placeholder with native `Share.share` + `Clipboard.setStringAsync` for `https://apps.apple.com/in/app/nearmatch/id6840116941` and linked **Invite friends to NearMatch** under `Settings → ABOUT`.<br>• **Verification:** `tsc --noEmit` (`0` errors), ESLint (`0` errors, `0` warnings), `expo export --platform ios` (`1,915` modules, `7 MB` Hermes bundle, exit `0`), and live SQL privilege/RLS verification passed. | 1. **Before submitting `v1.3.0` (`Build #18`) to Apple App Review:** Re-enable `is_discoverable = true` on the 6 `demo.*@gmail.com` Bengaluru seed profiles so Apple's reviewer sees a populated Discover deck.<br>2. **Future roadmap:** `NearMatch-Admin` Moderation Queue UI (`0015`), automated KYC (`Didit` vs `Persona`), and Android Play Store setup. |
| **2026-12-31** | `feature/v1.3-apple-signin` | **Native iOS Sign in with Apple Implemented & Verified (`v1.3.0` Ready, `10:06 PM IST`):**<br>• **Native SDK & Config ([`app.json`](app.json), [`package.json`](package.json)):** Installed `expo-apple-authentication@~58.0.3` via `expo install`, bumped version to `"1.3.0"`, enabled `ios.usesAppleSignIn: true`, and registered the `expo-apple-authentication` config plugin (isolated on `feature/v1.3-apple-signin` so `main` retains `v1.2.0 (17)` OTA compatibility).<br>• **HIG & Guideline 4.8-Compliant Client Flow:** Added [`src/lib/apple-auth.ts`](src/lib/apple-auth.ts) and [`src/components/apple-sign-in-button.tsx`](src/components/apple-sign-in-button.tsx) (`ASAuthorizationAppleIDButton`, silent `ERR_REQUEST_CANCELED` handling, iOS credential revocation listener); wired `signInWithApple()` via `supabase.auth.signInWithIdToken({ provider: 'apple' })` in [`src/store/auth.tsx`](src/store/auth.tsx); added 1-tap Sign in with Apple to [`src/app/welcome.tsx`](src/app/welcome.tsx) and [`src/app/sign-in.tsx`](src/app/sign-in.tsx); pre-populated first-time Apple `given_name` in [`src/components/profile-form.tsx`](src/components/profile-form.tsx) while preserving migration `0010` profile-setup gating.<br>• **Backend & Verification:** Verified Apple Developer Bundle ID `com.nearmatch.rebuild` (`A38MWCC92U`) already has `APPLE_ID_AUTH` enabled and Supabase Auth has `external.apple: true`; verified `tsc --noEmit` (`0` errors), ESLint (`0` errors/warnings), and clean iOS Hermes bundle export (`1,907` modules, `7 MB`, exit `0`). | 1. Confirm `com.nearmatch.rebuild` is listed in Supabase Auth → Providers → Apple → `Client IDs`.<br>2. When ready to ship `v1.3.0`, merge `feature/v1.3-apple-signin` → `main` and build `1.3.0` (`Build #18`) via Owner EAS CLI (`eas build --platform ios --profile production --auto-submit`). |
| **2026-12-31** | `main` | **`v1.2.0 (17)` + ALL 3 `NearMatch Premium` SUBSCRIPTIONS APPROVED & LIVE ON THE APP STORE (`5:37 PM IST`)!**<br>• **Apple App Review (`77092278-859e-4395-9aad-fcea4c219e30` — `COMPLETE`):** Following our Dec 28 `6:16 AM IST` resubmission, Apple reviewed `app.review@nearmatch.in` at `5:31 PM IST` (`12:01:13Z`) and **APPROVED all 5/5 items** at **`5:37 PM IST` (`2026-12-31T12:07:13Z`)**: `iOS App 1.2.0 (17)`, `NearMatch Premium` group (`22678445`), `nearmatch.premium.weekly` (`6846990005`, ₹299/wk), `nearmatch.premium.monthly` (`6846990725`, ₹799/mo), and `nearmatch.premium.quarterly` (`6846991101`, ₹1,499/3mo).<br>• **Public App Store & Production Billing Verified Live:** Public Apple Lookup API now serves `version: "1.2.0"`, and first live `PRODUCTION` ₹299 Weekly purchase (`2026-12-31T14:38:17Z` / `8:08 PM IST`) settled end-to-end into `public.entitlements` & `public.subscription_events` with `0` system errors. | **Future v1.3:** Didit / Persona ID verification + Sign in with Apple + moderation UI / photo upload screening. |
| **2026-12-28** | `main` | **Resolved Apple Dec 22 Guideline 2.1 Subscription Review Blocker & Hardened Guideline 3.1.2(c) Purchase Flow (`6:02 AM IST`):**<br>• **Root Cause Resolved Live Across RevenueCat & Supabase:** Deleted stale Dec 20 Sandbox customer `c3eeedfe-510d-4fbb-af18-f6dad39b543f` in RevenueCat (`GET /v1/subscribers/...` verified `entitlements: {}`, `subscriptions: {}`); set `app.review@nearmatch.in` in Supabase `public.entitlements` to an **expired subscription** (`tier = 'premium'`, `expires_at = '2026-12-21 02:16:35+00'`, `is_currently_active_premium: false`); restored Bengaluru coordinates (`POINT(77.59 12.97)`, `50 km`, `6/6` Discover profiles, `0` likes used today, locked admirers ready in `Likes → Liked You`); deployed **`revenuecat-webhook` `v7`** live ignoring residual Sandbox auto-renewals on retired Dec 20 test transaction `2000001281521268`.<br>• **Client Guideline 3.1.2(c) & Purchase Accessibility Hardening:** Updated [`src/lib/purchases.ts`](src/lib/purchases.ts), [`src/components/premium-plans.tsx`](src/components/premium-plans.tsx), and [`src/app/legal/[doc].tsx`](src/app/legal/[doc].tsx) with client-side retired-Sandbox receipt ignore, localized `pricePerMonthString` unit price on `3 Months`, explicit `NearMatch Premium` paywall title, `View or switch plans` switcher when active, `WebBrowser.openBrowserAsync` (`SFSafariViewController`) links to Apple Standard EULA + `nearmatch.in/privacy.html` (working cleanly above `/paywall`'s `formSheet`), and `getsupport@nearmatch.in` support email. Preserved Build `#17` native fingerprint (`1a213688`) for OTA delivery via `deploy.yml`.<br>• **Verification:** `tsc --noEmit` (`0` errors), ESLint (`0` errors/warnings), `workflow:validate` (valid), clean `7 MB` iOS Hermes bundle export (`1,899` modules), live EAS `production` OTA (`01a2ba11-f4b9-7e18-8622-9e0b09c9f2b9`, `HTTP 200`), and full security audit + live migration [`0029_multi_photo_storage_policy.sql`](supabase/migrations/0029_multi_photo_storage_policy.sql) enabling signed URLs across secondary `photo_paths` gallery photos + `admin_push_batches_delivery_idx` (`32/32` RLS tables, `0` unindexed FKs, `6/6` Edge Functions locked at `HTTP 401`, `0` cross-user RLS leaks). | 1. **Reply & Resubmit Submission `77092278-859e-4395-9aad-fcea4c219e30`** in App Store Connect (`1.2.0 (17)` + 3 `NearMatch Premium` plans; never run local Sandbox purchases while logged into `app.review@nearmatch.in`).<br>2. **Future v1.3:** Didit / Persona ID verification + Sign in with Apple. |
| **2026-12-20** | `main` | **`v1.2.0 (17)` + ALL 3 `NearMatch Premium` SUBSCRIPTIONS SUBMITTED TO APPLE APP REVIEW (`Waiting for Review`, 5 Items, 4:08 AM IST)!**<br>• **EAS Build `#17` & Auto-Submit FINISHED (`0` Errors):** Fixed Build `#15` (`947e89e2`) `EAS_BUILD_INCOMPATIBLE_PODS_ERROR` (CocoaPods trunk read-only freeze at `PurchasesHybridCommon 20.16.0`) by pinning `react-native-purchases@11.1.1` (`PurchasesHybridCommon 20.16.0` → `RevenueCat 5.105.0`, both verified live on CocoaPods trunk). Updated [`src/lib/purchases.ts`](src/lib/purchases.ts) for dynamic quarterly savings (`Save 37% vs monthly`). Build `dc0d3f6f-7195-452e-97ae-792eebce6f90` (`6m 34s`) and Auto-Submit `59118742-1cd1-4e16-8860-f7f839398b60` both **`finished`** cleanly.<br>• **RevenueCat (`7d89dc45`) 100% Wired & Validated:** Created 3/3 iOS products, entitlement **`premium`** (`entl518a802ffd`) attached to all 3, Current Offering **`default`** (`ofrngfa4eab5759`) with `$rc_weekly`, `$rc_monthly`, `$rc_three_month`, validated Apple `.p8` IAP key `K5V428A7AY.p8`, and live `200 OK` webhook.<br>• **Proactive 24h Pre-Renewal Push Reminders ([`0028_renewal_reminders.sql`](supabase/migrations/0028_renewal_reminders.sql) — LIVE & VERIFIED):** RLS-protected `public.subscription_renewal_reminders`, `dispatch_renewal_reminders()`, and hourly `pg_cron` `nearmatch_renewal_reminders_hourly` (`15 * * * *`, `active: true`); **`32/32` public tables RLS-enabled (`tables_without_rls: 0`)**.<br>• **App Store Connect (`6840116941`) — 5 Items Submitted Together (`77092278-859e-4395-9aad-fcea4c219e30`):** Updated all 3 subscription prices across 175 regions to **₹299/wk (`6846990005`)**, **₹799/mo (`6846990725`)**, and **₹1,499/3mo (`6846991101`)**; uploaded crisp `1290×2796` Review Information screenshots to all 3; created iOS Version `1.2.0` with Build `#17`, clean `What's New`, and complete Sandbox testing Review Notes; cleared `app.review@nearmatch.in`'s 7 old swipes with owner approval (`0` swipes, `0` matches, `0` blocks, `6/6` Bengaluru demo profiles ready); submitted all 5 items (`1.2.0 (17)` + `NearMatch Premium` group + all 3 plans) to Apple App Review (`0` errors).<br>• **Supabase Auth Email Verification Enabled & Hardened (`4:30 AM IST`):** Flipped **Confirm email ON** (backed by verified Resend Custom SMTP `NearMatch <getsupport@nearmatch.in>`), fixed **Site URL** from `http://localhost:3000` → **`https://nearmatch.in`** (verified `HTTP/2 200`), and added Redirect URLs **`https://nearmatch.in/**`** & **`nearmatchrebuild://**`** (verified `app.review@nearmatch.in` and all 6 demo profiles are already `email_confirmed = true`). | 1. **Await Apple App Review on `1.2.0 (17)` + 3 `NearMatch Premium` subscriptions** (Submission `77092278-859e-4395-9aad-fcea4c219e30`, typically 24–48 hours; keep `app.review@nearmatch.in` & 6 Bengaluru demo profiles untouched during review).<br>2. **Future v1.3:** Didit / Persona ID verification + Sign in with Apple. |
| **2026-12-17** | `main` (`feature/storekit-subscriptions` merged) | **`v1.1.0 (14)` APPROVED & LIVE (`NearMatch`), Resend Custom SMTP Verified & Saved, `NearMatch-Admin` `100/100`, SDK 58 Patch Sync, and `v1.2.0` (`Build #15`) Merged to `main`:**<br>• **App Store Live Milestone:** Verified via Apple Lookup API & App Store Connect that **`NearMatch` `1.1.0 (14)`** went **`Ready for Distribution`** on Dec 16, 2026 at 3:05 PM IST.<br>• **Resend Custom SMTP (`nearmatch.in`) Live & Verified:** Added all 5 DNS records on Hostinger (verification TXT, DKIM, `rsend`/`send` SPF CNAMEs, DMARC), verified `nearmatch.in` as **`Verified`** in Resend (`yfor2890`), created least-privilege `Sending access` API key, verified live `SMTP_SSL` (`smtp.resend.com:465`) delivery (`Delivered` in Resend to `getsupport@nearmatch.in`), and confirmed saved in Supabase Auth (`Confirm email` kept OFF for `1.2.0` review).<br>• **`NearMatch-Admin` Live Metrics (`100/100`):** Verified live `https://nearmatch-admin.vercel.app/` showing **`Super Security Agent: 100/100`** (`10 pass · 0 warn · 0 critical`), live Apple Sales & Trends downloads (`ASC_*` `.p8` active), and live GitHub commit history (`YadavMatch/NearMatch.Rebuild`).<br>• **Pre-Build Audit & SDK 58 Parity:** Applied 6 SDK 58 patch bumps via `expo install --fix` (`expo@~58.1.4`, `@expo/ui@~58.2.0`, `expo-notifications@~58.1.12`, `expo-router@~58.1.1`, `expo-updates@~58.0.24`, `react-native-worklets@0.13.3`). Verified `tsc --noEmit` (`0` errors), ESLint (`0` errors/warnings), `expo-doctor` (`19/20`, local macOS CocoaPods check only), `eas-cli workflow:validate .eas/workflows/deploy.yml` (valid), EAS `production` env vars (`EXPO_PUBLIC_REVENUECAT_IOS_KEY` set), `npx expo export --platform ios` (`1,899` modules, `7MB` Hermes bundle, exit `0`), and Supabase (`31/31` tables with RLS, `6/6` Edge Functions `ACTIVE`, `nearmatch_push_4x_daily_ist` cron active).<br>• **Merged `feature/storekit-subscriptions` → `main` & started EAS iOS `1.2.0` (`Build #15`).** | Superseded by Dec 20 `Build #16` fix above. |
| **2026-12-16** | `feature/storekit-subscriptions` | **RevenueCat Webhook End-to-End `200 OK` Verified Live (`03:30 AM IST`), Multi-Photo Profiles (`0022`), Story Carousel, About & Founder Screen & `v1.2.0` Release Bump:**<br>• **RevenueCat → Supabase Webhook VERIFIED LIVE (`200 OK`):** Triggered **Send Test Event** on `Supabase_Webhook` (`Active`, Both Production & Sandbox) in RevenueCat → received **`HTTP 200`** with `{"ok":true,"ignored":"TEST"}` (Deno Execution ID `cfef13e9-431b-4d75-bb08-c2322d890c11`), and confirmed **`POST \| 200 \| https://gsogrvpstliezlurjsvf.supabase.co/functions/v1/revenuecat-webhook`** at `2026-12-15T22:00:27.392Z` in live Supabase `function_edge_logs` (while unauthenticated probes remain locked at `HTTP 401`).<br>• **Live Migration `0022` ([`0022_multi_photos.sql`](supabase/migrations/0022_multi_photos.sql) — APPLIED LIVE):** Added `profiles.photo_paths` (`max 6`, explicit column-level `UPDATE` grant to `authenticated`, backfilled existing cover photos while keeping `photo_path` synced for `1.0`/`1.1.0` compatibility).<br>• **6-Photo Gallery & Story UX:** Upgraded [`src/components/profile-form.tsx`](src/components/profile-form.tsx) to a 3×2 photo grid (`Main` badge, add up to 6 photos, promote to Main, or remove), added frosted top story bars + left/right tap photo cycling in [`src/components/swipe-card.tsx`](src/components/swipe-card.tsx), and added a horizontal paged photo gallery (`1 / N` counter) in [`src/app/profile/[id].tsx`](src/app/profile/[id].tsx).<br>• **About NearMatch & Founder:** Added [`src/app/about.tsx`](src/app/about.tsx) (mission, 18+ DPDP safety principles, Founder & Director card linking cleanly to live `https://nearmatch-admin.vercel.app/director`) linked from Settings.<br>• **`v1.2.0` Release Prep:** Bumped `app.json` `"version"` to `"1.2.0"` on `feature/storekit-subscriptions` (leaving `main` untouched at `1.1.0` while `1.1.0 (14)` clears Apple Review). Verified `tsc --noEmit` (`0` errors), ESLint (`0` errors/warnings), and clean iOS Hermes bundle export. | 1. **Await Apple approval on `1.1.0 (14)`** (public Lookup API still serves `1.0`; then merge `feature/storekit-subscriptions` → `main` and cut `v1.2.0` Build `#15` with the 3 `NearMatch Premium` subscriptions).<br>2. **Post-`1.1.0` hardening:** Connect **Resend Custom SMTP** & re-enable Confirm email; optional Apple `.p8` & `GITHUB_TOKEN` on Vercel; Didit KYC + Sign in with Apple (`v1.3`). |
| **2026-12-15** | `feature/storekit-subscriptions` | **Full Backend-to-Mobile Wiring + Editorial Luxury Swipe Upgrade + Live Migration `0019` Applied (`v1.2` Ready)!**<br>• **Live Supabase (`gsogrvpstliezlurjsvf` — APPLIED & VERIFIED):** Applied migrations `0019` ([`0019_v12_connected_features.sql`](supabase/migrations/0019_v12_connected_features.sql)), `0020` ([`0020_push_cron_schedule.sql`](supabase/migrations/0020_push_cron_schedule.sql)), and `0021` ([`0021_dynamic_like_cap.sql`](supabase/migrations/0021_dynamic_like_cap.sql) syncing `enforce_swipe_limit()` with `public.app_config.daily_like_cap`) live — `20/20` public tables with RLS, `5/5` Edge Functions `ACTIVE`, `pg_cron` `nearmatch_push_4x_daily_ist` `active: true`, `0` anon security definer warnings. Also fixed `paywall.tsx` dynamic cap copy & emoji-only card framing in `swipe-card.tsx`.<br>• **Live Admin Portal Controls & Telemetry:** Added [`src/store/app-config.tsx`](src/store/app-config.tsx) reading `public.app_config` live (Maintenance Mode gate in `_layout.tsx`, dynamic Welcome headline/tagline, dismissible Announcement Banner in Discover, dynamic `dailyLikeCap` in Decisions) + [`src/lib/telemetry.ts`](src/lib/telemetry.ts) forwarding uncaught JS crashes and Root `ErrorBoundary` errors to NearMatch-Admin.<br>• **Real "See Who Liked You" & Honest Premium:** Upgraded [`src/app/(tabs)/likes.tsx`](src/app/(tabs)/likes.tsx) with **`Liked You`** (blurred Free preview + unlocked instant Like Back for Premium) & **`You Liked`** tabs; aligned [`src/app/(tabs)/premium.tsx`](src/app/(tabs)/premium.tsx) to list only genuinely built, server-enforced perks (100% Apple Guideline 2.1 / 3.1.2 safe).<br>• **Settings Controls:** Added [`src/components/discovery-filters.tsx`](src/components/discovery-filters.tsx) (Gender / Show Me / Age Range steppers & presets) + Apple Guideline 4.5.4 **Fun nudges & offers** `Switch` (`push_marketing_opt_in`) in [`src/app/(tabs)/settings.tsx`](src/app/(tabs)/settings.tsx).<br>• **Classy Editorial Swipe Experience:** Redesigned [`src/components/swipe-card.tsx`](src/components/swipe-card.tsx) & [`src/components/swipe-deck.tsx`](src/components/swipe-deck.tsx) into full-bleed luxury portrait cards with espresso vignette scrim, serif editorial typography, frosted glass proximity/verified pills & directional stamps (`♥ LIKE` / `✕ PASS` / `✦ SUPER LIKE`), 120fps live depth-stack promotion (`dragProgress`), arc glide physics, and a 5-button floating dock (`↺ Rewind` · `✕ Pass` · `✦ Super Like` · `♥ Like` · `↗ Profile`).<br>• **SDK 58 Parity & Infra Sync:** Applied 4 SDK 58 patch updates (`expo@~58.1.3`, `@expo/ui@~58.1.2`, `expo-dev-client@~58.0.23`, `expo-router@~58.1.0`), configured `EXPO_PUBLIC_REVENUECAT_IOS_KEY` across EAS `production`/`preview`/`development` + local `.env.local`, locked `REVENUECAT_WEBHOOK_SECRET` live on Supabase (`revenuecat-webhook` verified `HTTP 401 Unauthorized` on unauthenticated probes), switched GitHub remote to permanent SSH (and pushed `NearMatch-Admin` to private GitHub repo), and synced `ADMIN_TOTP_SECRET`, `ADMIN_SESSION_SECRET`, and `SUPABASE_SERVICE_ROLE_KEY` to live Vercel Admin Portal (`https://nearmatch-admin.vercel.app`).<br>• **Verification:** `tsc --noEmit` (`0` errors), `./node_modules/.bin/eslint src/` (`0` errors, `0` warnings), `bunx expo install --check` (up to date), `npx expo export --platform ios` (clean Hermes bundle with `EXPO_PUBLIC_REVENUECAT_IOS_KEY` active), live webhook auth probe (`HTTP 401`). | 1. **Await Apple Review on `1.1.0 (14)`** (`Waiting for Review`, `0` issues), then merge `feature/storekit-subscriptions` → `main` and ship **`v1.2.0` (Build `#15`)** with the 3 `NearMatch Premium` subscriptions (`₹499/wk`, `₹999/mo`, `₹1,999/3mo`).<br>2. **Post-v1.1 hardening:** Connect Custom SMTP (Resend) + re-enable Confirm email; optional ASC `.p8` & `GITHUB_TOKEN` on Vercel + Didit KYC. |
| **2026-12-14** | `feature/storekit-subscriptions` | **NearMatch Premium Subscriptions Created in App Store Connect & Wired End-to-End (`v1.2` Ready)!**<br>• **App Store Connect (`NearMatch Premium` Group `22678445`):** Created, priced across 175 regions, and saved `English (U.S.)` localizations for all 3 Auto-Renewable Subscriptions — **`nearmatch.premium.weekly`** (`6846990005`, `₹499/wk`), **`nearmatch.premium.monthly`** (`6846990725`, `₹999/mo`), and **`nearmatch.premium.quarterly`** (`6846991101`, `₹1,999/3mo`), all in **`Prepare for Submission`** (active `1.1.0 (14)` review untouched).<br>• **Client StoreKit / RevenueCat (`react-native-purchases@12.1.0`):** Added [`src/lib/purchases.ts`](src/lib/purchases.ts) and Apple Guideline 3.1.1/3.1.2-compliant [`src/components/premium-plans.tsx`](src/components/premium-plans.tsx) (live StoreKit `priceString`, Weekly/Monthly/3-Month cards, Restore Purchases, Manage Subscription, auto-renewal disclosure, Terms/Privacy links); wired into `Premium` tab, `/paywall` sheet, raised crown center `TabBar`, `Settings`, `AuthProvider` (`logIn`/`logOut` bound to Supabase UUID), `DecisionsProvider` (`refreshEntitlement`), and updated Terms clause in [`src/app/legal/[doc].tsx`](src/app/legal/[doc].tsx).<br>• **Server Webhook:** Added [`supabase/functions/revenuecat-webhook/index.ts`](supabase/functions/revenuecat-webhook/index.ts) (+ `verify_jwt: false` in `supabase/config.jsonc`) with constant-time Bearer secret verification calling `grant_premium` / `revoke_premium` and inserting live INR revenue into `public.subscription_events` (feeding `NearMatch-Admin`).<br>• **Verification:** `npm run typecheck` (`0` errors), `./node_modules/.bin/eslint src/` (`0` errors, `0` warnings), `npx expo export --platform ios` (clean `6.9MB` Hermes bundle, `1,889` modules), `bunx expo-doctor` (`19/20` — only 4 newly published SDK 58 patch bumps remain to apply before cutting v1.2 Build `#15`). | 1. **Await Apple Review on `1.1.0 (14)`** (do not merge to `main` until approved).<br>2. **Connect RevenueCat (5 min):** Create RevenueCat project for App `6840116941`, link App Store Connect Shared Secret / API key, attach the 3 Product IDs under entitlement `premium`, add `EXPO_PUBLIC_REVENUECAT_IOS_KEY` to EAS env, deploy `revenuecat-webhook` to Supabase with `REVENUECAT_WEBHOOK_SECRET`, and point RevenueCat webhook URL to `https://gsogrvpstliezlurjsvf.supabase.co/functions/v1/revenuecat-webhook`.<br>3. **Refresh GitHub PAT in macOS Keychain** so local `main` (`1f5d84a`) and `feature/storekit-subscriptions` push to `origin`.<br>4. **Ship `v1.2.0` (Build `#15`):** Run `bunx expo install --fix` (`20/20` `expo-doctor`), merge to `main`, build/upload via Owner CLI, and submit `v1.2.0` together with the 3 `NearMatch Premium` subscriptions. |
| **2026-12-14** | `main` | **iOS `1.1.0` (Build `#14`) SUBMITTED TO APPLE APP REVIEW (`Waiting for Review`, 11:23 AM IST) & CLAIMED EXACT NAME `NearMatch`!**<br>• Non-destructively renamed unused placeholder app `6825091315` → `NearMatch Legacy Archive` (`HTTP 200`).<br>• Renamed live app `6840116941` from `NearMatch.Rebuild` → **`NearMatch`** (`HTTP 200`, `0` errors).<br>• Submitted **`NearMatch` `1.1.0 (14)`** to App Review (Submission `1382f5d1-ac82-4aa7-ab0c-f489c1b58261`, `0` validation errors).<br>• Verified App Store Connect **Business → Paid Apps Agreement (`Active`)**, **IndusInd Bank Ltd (`INR`/`USD`, `Active`)**, and **W-8BEN Tax Forms (`Active`)** — zero business blockers left for Premium IAP.<br>• Deployed **NearMatch Admin & Director Portfolio** live 24/7 on Vercel (`https://nearmatch-admin.vercel.app`, `/director`, `HTTP 200`). | 1. **Await Apple App Review for `1.1.0 (14)`** (keep `app.review@nearmatch.in` & `6` Bengaluru `demo.*` profiles untouched until approval).<br>2. **Turn on Premium Subscriptions (`v1.2`):** Confirm exact INR tiers (e.g., ₹299/mo · ₹699/3mo · ₹1,999/yr), create them in App Store Connect group `NearMatch Premium` (`22678445`), and wire RevenueCat on `feature/storekit-subscriptions`.<br>3. **Connect live server keys to Vercel (`NearMatch-Admin`):** Add `SUPABASE_SERVICE_ROLE_KEY`, optional App Store Connect `.p8` key, and `GITHUB_TOKEN`; enable `pg_cron` 4×/day trigger for `push-dispatcher`.<br>4. **Post-approval hardening:** Connect Custom SMTP (e.g., Resend) + re-enable **Confirm email**; Didit vs. Persona KYC; photo moderation + Settings opt-out toggle for fun push nudges. |
| **2026-12-11** | `main` + `NearMatch-Admin` | **Zomato-Style Automated Push Engine (`0018` + `push-dispatcher`), `NearMatch-Admin` Command Portal & Director Portfolio:**<br>• **Live Supabase (`gsogrvpstliezlurjsvf`):** Applied `0017` (5 portal tables + `admin_security_inventory()`, `17/17` tables with RLS, revoked `anon` execute on `is_blocked`) AND applied `0018_push_campaigns.sql` (`push_campaigns`, `24` witty/jokey `push_templates`, `push_deliveries`, `push_marketing_opt_in`) + deployed `push-dispatcher` Edge Function live (`ACTIVE`, `v1`, `verify_jwt: true`).<br>• **App Store Connect (`6840116941`):** Attached **Build `#14` (`1.1.0`)** (`Ready to Submit`, `0` validation errors, exact uploaded couple app icon preview verified) to Version `1.1.0`; identified unreleased placeholder `6825091315` holding name `NearMatch`.<br>• **`NearMatch-Admin` (`/Users/nearmattch/Desktop/NearMatch-Admin`):** Built standalone Next.js 15 Owner Command Portal with Gemalto-style 30s rotating TOTP authenticator + one-time QR lock, high-tech motion & live IST telemetry, Errors & Warnings Console, live Super Security Agent, Zomato-style 4×/day Push Campaigns Automation Studio, and an interactive constellation + 3D Holographic Director Portfolio (`/director`). | 1. **App Store Connect sign-in to submit v1.1.0 (Build `#14`):** Apple session timed out before renaming placeholder `6825091315` → claiming `NearMatch` → clicking Submit to App Review on `1.1.0 (14)`.<br>2. **Enable `pg_cron` 4×/day IST trigger + paste `SUPABASE_SERVICE_ROLE_KEY`** in `NearMatch-Admin/.env.local` for full live DB stats & automated cron firing.<br>3. **Post-v1.1 hardening & v1.2:** Custom SMTP + re-enable Confirm email; StoreKit/RevenueCat Premium tiers in group `22678445`; Didit vs. Persona KYC; Settings opt-out toggle for fun nudges. |
| **2026-12-11** | `main` | **End-to-End Audit, Supabase Hardening & Apple `90101` Fix (`Build #13`):**<br>• **Live Supabase (`gsogrvpstliezlurjsvf`):** Deployed `delete-account` Edge Function live (`HTTP 201`, `ACTIVE`, `v1`, `verify_jwt: true`); verified stray `public."SQL Editor"` table is gone (`42P01`), **12/12 `public` tables have RLS enabled**, Security & Performance Advisors show **`0` Errors**, and `app.review@nearmatch.in` + `6` Bengaluru `demo.*` profiles are pristine.<br>• **App Store Connect (`6840116941`):** Created Version `1.1.0` (`Prepare for Submission`) with saved release notes; caught Apple validation `90101` on Build `#12` (removing iPad support after v1.0 shipped Universal is prohibited by Apple QA1623) and restored `ios.supportsTablet: true` in `app.json` (`0` TS/ESLint errors, `20/20` `expo-doctor`) for **Build `#13`**.<br>• **Display Name Check:** Renaming App Store Connect listing to `NearMatch` returned `HTTP 409` because an older app in the same Apple Developer account already owns `NearMatch` (reverted cleanly without submitting). | 1. **Attach Build `#13` & resolve App Store name:** Once Build `#13` finishes uploading, decide whether to rename/remove the older `NearMatch` app in your Apple Developer account or choose an alternate App Store title (the iPhone home-screen name under the icon is already `NearMatch`), then submit `1.1.0 (13)`.<br>2. **Post-v1.1 Supabase & email hardening:** Configure Custom SMTP (e.g., Resend) and re-enable **Confirm email**; optionally tighten `REVOKE EXECUTE ON FUNCTION public.is_blocked(uuid, uuid) FROM anon, public;` and drop duplicate index on `public.matches`.<br>3. **v1.2 Monetization, KYC & Moderation:** Create subscription tiers/INR prices inside App Store Connect group `22678445` + wire RevenueCat (`feature/storekit-subscriptions`), choose Didit vs. Persona for ID verification, and add moderator UI + photo upload screening. |
| **2026-12-11** | `main` (`feat/v1.1-build11` merged) | **v1.1.0 (Build `#12`) BUILT & UPLOADED TO APP STORE CONNECT (5:59 AM IST)!** Fast-forward merged `feat/v1.1-build11` → `main` (`89cfa15`). Diagnosed why GitHub-triggered `deploy.yml` native builds failed (`b1937a04`: Expo account Credentials Protection blocks the GitHub App robot from reading iOS signing credentials), then ran authenticated Owner build `5720e9fe-f49b-4b1b-be62-4f45fb5217fd` (`1.1.0 (12)`, runtime `9bc6e319`) + auto-submit `2762fae5-c298-4123-b93b-9d5499b07e78` — both **`finished`** cleanly in 5m 39s. Includes `NearMatch` rename, owner's exact `1024×1024` opaque PNG icon, `#241611` splash/adaptive icon, embedded sunset Welcome screen, Forgot Password, `delete-account` Edge Function, `supportsTablet: false`, minimal back buttons, and all 6 SDK 58 updates. | Superseded by Build `#13` (`supportsTablet: true` fix for Apple `90101`). |
| **2026-12-11** | `main` | **v1.0 APPROVED BY APPLE (`Ready for Distribution`, 4:16 AM IST)!** Submission `06424d7c-7d61-4650-b32f-4a1eb7cfaa44` (`iOS App 1.0`, Build `10` / `1.0.0`) completed review with `Approved` status. Also restored `is_discoverable = true` on `app.review@nearmatch.in` and verified live RLS + `6/6` demo feed. | Superseded by `feat/v1.1-build11` next steps above. |
| **2026-12-11** | `chore/sdk-58-updates` | Applied all 6 Expo SDK 58 package updates via `expo install --fix` (`expo@~58.1.2`, `react-native@0.88.2`, `react-native-screens@~4.31.0`, `expo-router@~58.0.35`, `@expo/ui@~58.1.1`, `expo-status-bar@~58.0.6` + `expo-status-bar` plugin). Verified `20/20` on `expo-doctor`, `0` TS/ESLint errors, valid `deploy.yml`, and clean iOS Hermes bundle export. | Merged into `feat/v1.1-build11`. |
| **2026-12-10** | `main` | Fixed blank iOS `formSheet` modal on `/paywall` ([`src/app/paywall.tsx`](src/app/paywall.tsx), [`src/app/_layout.tsx`](src/app/_layout.tsx)) by rendering `ScrollView` directly without a collapsing `flex: 1` wrapper and using `sheetAllowedDetents: [0.55, 1]`. | Completed Dec 11 (OTA published & resubmitted). |
| **2026-12-09** | `main` | Replaced flat Welcome gradient with an optimized `205 KB` (`756 × 1344`) full-bleed sunset beach background ([`assets/images/welcome-bg.jpg`](assets/images/welcome-bg.jpg)) in [`src/app/welcome.tsx`](src/app/welcome.tsx) using `expo-image` (`cachePolicy="memory-disk"`, `priority="high"`), full-height contrast scrim, and removed ambient floating-orb GPU layers for smoother performance. | Same launch items below (Guideline 2.1 retake recording + Premium products in group `22678445` + Build `#11` items). |
| **2026-12-09** | `feat/age-consent-and-docs` → `main` | Upgraded `/age-gate` into first-screen **18+ Acknowledgement & Consent** mask (DOB + mandatory consent checkbox + Terms/Privacy links); wired **Withdraw consent** and **Delete account** to clear local consent (`reset({ clearConsent: true })`) and return to `/age-gate`; added server-entitlement-only `👑 NearMatch Premium active` membership row in Settings; replaced boilerplate `README.md` with full architecture/flow diagrams and changelog; embedded permanent repo/README sync rule in `AGENTS.md`; updated `docs/handoff.md`. | 1. Submit Build `#10` physical iPhone screen recording + 7-point reply to clear Apple Guideline 2.1 (`06424d7c`).<br>2. Create subscription products & prices inside App Store Connect group `22678445` (`NearMatch Premium`) and wire RevenueCat on `feature/storekit-subscriptions`.<br>3. v1.1 items: rename `NearMatch.Rebuild` → `NearMatch`, set `supportsTablet: false`, add Forgot Password flow, drop stray `public."SQL Editor"` table, re-enable Confirm email post-review, and add moderation UI + ID verification (Didit/Persona). |
| **2026-12-09** | `feature/storekit-subscriptions` | Committed `react-native-purchases` (`12.1.0`) in `package.json` and `bun.lock` (`b9e7838`), pushed to GitHub isolated from `main`. | Awaiting App Store Connect subscription product IDs/prices inside group `22678445` and RevenueCat webhook setup. |
| **2026-12-08** | `main` | Upgraded Expo SDK 58 packages & hardened auth/cache/swipe/chat/safety guardrails (`cd7e979`); fixed EAS Team ID & ASC App ID (`058d9fb`, `b27b54d`); shipped iOS Build `#10` (`e1c7fa1c`) & submitted to App Store Review (`06424d7c`); cleaned 140 test accounts in Supabase and verified migrations `0001`–`0016` live (`34a1237`). Apple responded at 9:24 PM IST with `Guideline 2.1 - Information Needed`. | Clear Guideline 2.1 Information Needed reply. |
| **2026-12-02** | `main` | Wired Withdraw Consent, hid unfinished v1.0 Premium/ID Verification surfaces (`2a3c653`), wired `delete_my_profile` (`0078915`), built iOS Build `#7` (`4ff09107`). | Superseded by Build `#10`. |
| **2026-11-28** | `main` | Fixed TypeScript/ESLint setup (`ef6c561`), committed full app screens, Supabase migrations `0001`–`0016`, Edge Functions, and docs (`86e269e`); built iOS Build `#4` (`af895bc1`). | Superseded by Build `#10`. |

---

## Documentation Index

- [`AGENTS.md`](AGENTS.md) — Expo SDK rules & mandatory Pre-Build / Pre-Submit Verification Protocol
- [`docs/handoff.md`](docs/handoff.md) — Detailed operational state, known traps, and verification log
- [`docs/going-live.md`](docs/going-live.md) — Pre-launch checklist (EAS, Premium billing, ID verification, email confirmation)
- [`docs/product-spec.md`](docs/product-spec.md) — Product positioning & feature completion matrix
- [`docs/data-model.md`](docs/data-model.md) — Schema, RLS policies, and privacy boundaries
- [`docs/supabase-setup.md`](docs/supabase-setup.md) — Live Supabase setup & secrets guide
- [`docs/verification-provider.md`](docs/verification-provider.md) — Identity verification provider evaluation & decision record
- [`docs/sql-editor/README.md`](docs/sql-editor/README.md) — Step-by-step live SQL Editor migration runbook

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
