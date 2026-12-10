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
6. [Database Schema & Migrations (`0001`–`0016`)](#database-schema--migrations-00010016)
7. [Local Development & Verification Gates](#local-development--verification-gates)
8. [EAS Build, Release Ledger & App Store Status](#eas-build-release-ledger--app-store-status)
9. [Documentation Index](#documentation-index)

---

## System Architecture

```mermaid
flowchart LR
  subgraph Client["Mobile App (Expo SDK 58 / React Native / TypeScript)"]
    Router["Expo Router (src/app/)"]
    AuthCtx["AuthProvider (src/store/auth.tsx)"]
    DecCtx["DecisionsProvider (src/store/decisions.tsx)"]
    Svc["DataService Contract (src/services/)"]
    Router --> AuthCtx
    Router --> DecCtx
    Router --> Svc
  end

  subgraph Supabase["Supabase (ap-south-1 · gsogrvpstliezlurjsvf)"]
    Auth["Supabase Auth"]
    DB["PostgreSQL + PostGIS + RLS"]
    RT["Realtime (messages)"]
    Storage["Private Photos Bucket (Signed URLs)"]
    Edge["Edge Functions (delete-account, verification-start, verification-webhook)"]
  end

  subgraph External["External Platforms"]
    APNs["Expo Push / Apple APNs"]
    ASC["App Store Connect / StoreKit (in progress)"]
    KYC["ID Verification Provider (v1.1: Persona / Didit)"]
  end

  AuthCtx <--> Auth
  Svc <--> DB
  Svc <--> RT
  Svc <--> Storage
  Svc <--> Edge
  DB -->|Message Trigger| APNs
  Client -.->|v1.1 RevenueCat / StoreKit| ASC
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
  WelcomeCheck -- No --> Welcome["/welcome\n(Create Account · Sign In · Skip for Now)"]
  WelcomeCheck -- Yes --> Tabs

  Welcome --> SignIn["/sign-in\n(Create Account · Welcome Back · Forgot Password)"]
  Welcome -->|"Skip for now"| Tabs

  SignIn --> NeedsSetup{"Placeholder Name / New Account?"}
  NeedsSetup -- Yes --> Setup["/profile-setup\n(Name, Bio, Interests, Photo, Location)"] --> Tabs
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
| **Swipe & Match Engine** | `swipes_create_match` + `swipes_rate_limit` (migrations `0001`, `0013`) | **Live** — Server-side mutual match creation; free tier capped at `6` likes/day with advisory lock; Premium lifts cap via `entitlements`. |
| **Realtime Chat & Push** | `supabase_realtime` (`messages`), `0006` trigger, `0014` rate limit | **Live** — 20 msg/min global and 60 msg/hr per-match server limits; push suppressed for blocked users; token cleared on sign-out/deletion. |
| **Blocking & Reporting** | `src/app/profile/[id].tsx`, `src/app/report/[id].tsx`, migration `0015` | **Live in-app + DB** — Blocking enforced across 9 server call sites; reporting also blocks immediately. Moderator UI / photo upload screening planned for v1.1. |
| **Password Recovery** | `src/app/sign-in.tsx`, `src/store/auth.tsx` | **Ready on `feat/v1.1-build11`** — Inline **Forgot password?** link calls `supabase.auth.resetPasswordForEmail()` with validation and confirmation UI. |
| **Withdraw Consent & Deletion** | `src/app/(tabs)/settings.tsx`, `delete_my_profile()` (`0009`), `supabase/functions/delete-account` | **Live (RPC) + Hard Delete Ready on `feat/v1.1-build11`** — Withdraw Consent hides profile & signs out; Delete Account calls `delete-account` Edge Function (soft-deletes profile, purges `profile-photos/<uid>/*`, hard-deletes `auth.users` row) with graceful fallback to `delete_my_profile()`. Both clear local consent and return to `/age-gate`. |
| **Premium Subscriptions** | `entitlements`, `grant_premium` / `revoke_premium` (`0007`), `src/app/(tabs)/premium.tsx`, `src/app/(tabs)/settings.tsx` | **Backend Ready · Recognized for Active Entitlements** — Server `entitlements` automatically unlock unlimited likes, priority ranking, and a `👑 NearMatch Premium active` membership entry in Settings when `state.premium` is true. Purchase UI stays gated until products are added to App Store Connect group `NearMatch Premium` (`22678445`, currently `0` products) and wired to RevenueCat (Guideline 3.1.1). |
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
│   │   ├── profile-setup.tsx       # Initial profile onboarding
│   │   ├── edit-profile.tsx        # Profile editing
│   │   ├── profile/[id].tsx        # Full profile view + Report / Block controls
│   │   ├── chat/[id].tsx           # Realtime match conversation
│   │   ├── match/[id].tsx          # Full-screen match modal
│   │   ├── report/[id].tsx         # Native formSheet report flow
│   │   ├── legal/[doc].tsx         # Privacy Policy, Terms & Conditions, Data Request / Support
│   │   ├── paywall.tsx             # Daily like cap sheet
│   │   └── invite.tsx              # Invite screen
│   ├── components/                 # Reusable UI components (swipe-deck, tab-bar, profile-form, etc.)
│   ├── constants/                  # App name/tagline, theme tokens, typography
│   ├── hooks/                      # Color scheme, theme, push notification routing
│   ├── lib/                        # Age math, location capture, photo signing, push registration
│   ├── services/                   # DataService interface + Supabase / local seed implementations
│   ├── store/                      # AuthProvider & DecisionsProvider (AsyncStorage + server sync)
│   └── types/                      # Shared TypeScript models & constants
├── supabase/
│   ├── migrations/                 # Ordered SQL migrations 0001 through 0016
│   ├── functions/                  # Edge Functions: delete-account, verification-start, verification-webhook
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
| `feature/storekit-subscriptions` | StoreKit / RevenueCat (`react-native-purchases` `12.1.0`) IAP integration for Premium | Keep isolated from `main` until subscription products & prices are created in App Store Connect group `22678445` and receipt webhooks are live. |

---

## Database Schema & Migrations (`0001`–`0016`)

All 16 migrations are verified **applied** on live Supabase project `gsogrvpstliezlurjsvf` (`ap-south-1`):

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

> **Review Test Accounts (Keep Untouched Until v1.0 Approval):** `app.review@nearmatch.in` (`Aaranya`) and the `10` active Bengaluru `demo.*` profiles on `gsogrvpstliezlurjsvf`.

---

## Dated Change, Branch & Remaining Work Log

Every change made to NearMatch is recorded here by date and branch so local and GitHub remain a complete source of truth.

| Date (IST) | Branch | Changes Made | Still Pending / Blocked |
| --- | --- | --- | --- |
| **2026-12-11** | `feat/v1.1-build11` | Built and verified the complete `v1.1.0` release candidate on top of `chore/sdk-58-updates` + `main`: renamed app `"NearMatch.Rebuild"` → `"NearMatch"`, bumped version `1.0.0` → `1.1.0`, installed owner's exact custom `1024×1024` opaque PNG app icon (`assets/images/icon.png`, `android-icon-foreground.png`, `48×48` `favicon.png`, `hasAlpha: no`), updated Android adaptive background & splash screen to `#241611` + `heart-mark.png`, set `ios.supportsTablet: false`, added `headerBackButtonDisplayMode: 'minimal'`, added inline **Forgot password?** reset flow (`src/app/sign-in.tsx`, `src/store/auth.tsx`), added `aria-checked` on `/age-gate` consent checkbox, and created `supabase/functions/delete-account/index.ts` (wired with graceful fallback in `src/services/supabase-service.ts`). Verified live `u.expo.dev` production OTA manifest includes `welcome-bg.jpg` (`ea0698eef109b16efe1ffcb4ec597cb7`); passed all 6 local verification gates (`0` TS errors, `0` ESLint errors/warnings, `expo install --check` up to date, `20/20` `expo-doctor`, valid `deploy.yml`, clean iOS Hermes export with `welcome-bg.jpg` embedded) and live UI smoke test on `http://localhost:8081` (`0` console/network errors across `/welcome`, `/sign-in` Forgot Password, Discover, `/profile/p1`, `/likes`, `/messages`, `/settings`, `/paywall`). | 1. **Awaiting owner approval to ship v1.1:** Merge `feat/v1.1-build11` → `main`, rename App Store Connect listing to `NearMatch` (if available), and trigger EAS Build `#11` (`1.1.0`) so the new icon, name, and embedded sunset Welcome screen ship on Launch #1.<br>2. **Live Supabase actions (awaiting approval):** Deploy `supabase/functions/delete-account`, configure Custom SMTP (e.g., Resend) + re-enable **Confirm email**, and drop empty `public."SQL Editor"` table.<br>3. **Monetization & KYC (awaiting owner specs):** Create subscription tiers/INR prices inside App Store Connect group `22678445` + wire RevenueCat (`feature/storekit-subscriptions`), choose Didit vs. Persona for ID verification, and build moderator queue UI. |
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
