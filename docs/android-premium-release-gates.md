# Android Premium release gates

India retail catalog: INR 499/P1W, 999/P1M, 1499/P2M. Product identifiers in config/premium-india.json are proposed until verified in both consoles.

- Verify tax-inclusive regular renewal price and duration in both stores; no introductory offer unless separately approved.
- Preserve existing iOS subscribers and legacy quarterly products; do not relabel a quarterly product as two months.
- Configure both apps in the same RevenueCat project and map approved products to premium.
- Use the authenticated Supabase UUID as RevenueCat app user ID; prevent anonymous purchases and account-switch races.
- Before enabling billing, reconcile current authoritative RevenueCat entitlement across stores on webhook events. Never revoke based solely on one store's expiration. Reject sandbox events in production and deduplicate events; test retries, transfer and out-of-order delivery.
- Test purchase, cancellation, pending payments, restore, refund, renewal, account switching and cross-platform access on store-installed test builds.
- Keep production deployment and public release gated on verified results.

Build commands (authenticated EAS environment):
```sh
bun install --frozen-lockfile
npx expo-doctor
npm run typecheck
npx expo export --platform android
npx eas-cli build --platform android --profile android-preview
```
These commands are not evidence of passing tests until executed successfully.
