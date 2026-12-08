This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declar ing any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

### Pre-Build & Pre-Submit Verification Protocol (Mandatory)

Before running any new `eas build` or `eas submit`:

1. **Audit prior failures first**: Run `bunx eas-cli build:list --limit 5 --non-interactive` and `bunx eas-cli workflow:runs --limit 5`, then inspect any `errored` / `FAILURE` run with `build:view` / `submit:view` / `workflow:view`. Fix the exact root cause before starting another build or submission (never re-submit a build number already on App Store Connect).
2. **Run all local verification gates**:
   - `npm run typecheck` (`0` errors)
   - `npm run lint` (`0` errors, `0` warnings)
   - `bunx expo install --check` (up to date)
   - `bunx expo-doctor` (`20/20` checks pass)
   - `bunx eas-cli workflow:validate .eas/workflows/deploy.yml` (valid YAML)
   - `npx expo export --platform ios` (clean Hermes bundle)
3. **Confirm non-interactive signing & env config**: Ensure `eas.json` has `autoIncrement: true`, `appleTeamId`, `ascAppId`, and `EXPO_APPLE_TEAM_ID` configured, and public `EXPO_PUBLIC_*` env vars are not scoped exclusively to `production` if GitHub workflows read them.

## Repository & Documentation Sync Rule (Permanent — Mandatory)

Whenever ANY change is made to this repository (adding, modifying, removing, or refactoring code, config, schemas, or release state):

1. **Always commit locally and push to GitHub (`origin`)** on the active branch by default so local and GitHub stay mirrored with zero data loss.
2. **Always update `README.md` (and `docs/handoff.md` when state changes) in the same commit** with:
   - The **exact date** and **branch name**
   - What changed (added, updated, or removed)
   - Updated architecture / flow / logic diagrams when navigation or backend logic changes
   - What is **done** vs. what is **still pending or blocked**
3. **Never declare a release-critical flow "clean" without running real verification** (typecheck, lint, bundle export, and end-to-end smoke checks) and quoting observed pass/fail outputs honestly.

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
