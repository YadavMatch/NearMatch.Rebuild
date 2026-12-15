/**
 * StoreKit / RevenueCat subscription wrapper for NearMatch Premium.
 *
 * Safe on all platforms:
 * - On web or when `EXPO_PUBLIC_REVENUECAT_IOS_KEY` is unset, `isPurchasesConfigured`
 *   is false and every call gracefully no-ops so unconfigured builds never display
 *   broken purchase buttons (Apple Guideline 3.1.1).
 * - On iOS/Android native builds with a RevenueCat API key set, this binds the
 *   StoreKit customer to the member's Supabase `auth.users.id` UUID so the
 *   `revenuecat-webhook` Edge Function can call `grant_premium` / `revoke_premium`
 *   and log live INR revenue into `public.subscription_events`.
 */

import { Linking, Platform } from 'react-native';
import Purchases, {
  PURCHASES_ERROR_CODE,
  type CustomerInfo,
  type PurchasesError,
  type PurchasesPackage,
} from 'react-native-purchases';

export const REVENUECAT_ENTITLEMENT_ID = 'premium';

export const PREMIUM_PRODUCT_IDS = {
  weekly: 'nearmatch.premium.weekly',
  monthly: 'nearmatch.premium.monthly',
  twoMonth: 'nearmatch.premium.twomonth',
} as const;

export type PremiumProductId = (typeof PREMIUM_PRODUCT_IDS)[keyof typeof PREMIUM_PRODUCT_IDS];

export type PremiumPlanOption = {
  productId: string;
  label: string;
  periodLabel: string;
  sublabel: string;
  badge?: string;
  priceString: string;
  pkg: PurchasesPackage;
};

export type PurchaseOutcome =
  | { ok: true; active: boolean }
  | { ok: false; cancelled?: boolean; message: string };

const PLAN_METADATA: Record<
  string,
  { order: number; label: string; periodLabel: string; sublabel: string; badge?: string }
> = {
  [PREMIUM_PRODUCT_IDS.weekly]: {
    order: 1,
    label: '1 Week',
    periodLabel: 'per week',
    sublabel: 'Flexible weekly pass',
  },
  [PREMIUM_PRODUCT_IDS.monthly]: {
    order: 2,
    label: '1 Month',
    periodLabel: 'per month',
    sublabel: 'Full access, billed monthly',
    badge: 'Popular',
  },
  [PREMIUM_PRODUCT_IDS.twoMonth]: {
    order: 3,
    label: '2 Months',
    periodLabel: 'per 2 months',
    sublabel: 'Full access, billed every two months',
    badge: 'Best Value',
  },
};

function getApiKey(): string | null {
  if (Platform.OS === 'ios') {
    const key = process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY?.trim();
    return key || null;
  }
  if (Platform.OS === 'android') {
    const key = process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY?.trim();
    return key || null;
  }
  return null;
}

/** True only on native iOS/Android when the platform's RevenueCat key is present. */
export const isPurchasesConfigured: boolean = Platform.OS !== 'web' && getApiKey() !== null;

let configuredPromise: Promise<boolean> | null = null;

function isNativePurchasesAvailable(): boolean {
  return (
    isPurchasesConfigured &&
    typeof Purchases?.configure === 'function' &&
    typeof Purchases?.isConfigured === 'function'
  );
}

/** Checks whether the RevenueCat CustomerInfo carries an active Premium entitlement. */
export function hasActivePremium(info: CustomerInfo | null | undefined): boolean {
  return Boolean(info?.entitlements?.active?.[REVENUECAT_ENTITLEMENT_ID]);
}

/**
 * Configures the RevenueCat SDK once and identifies the signed-in Supabase user.
 * Safe to call repeatedly across auth state changes.
 */
export async function configurePurchases(appUserId?: string | null): Promise<boolean> {
  if (!isNativePurchasesAvailable()) {
    return false;
  }
  const apiKey = getApiKey();
  if (!apiKey) {
    return false;
  }

  try {
    if (!configuredPromise) {
      configuredPromise = (async () => {
        const already = await Purchases.isConfigured();
        if (!already) {
          Purchases.configure({
            apiKey,
            appUserID: appUserId ?? undefined,
          });
        }
        return true;
      })().catch(() => {
        configuredPromise = null;
        return false;
      });
    }

    const ready = await configuredPromise;
    if (!ready) {
      return false;
    }

    if (appUserId) {
      await Purchases.logIn(appUserId);
    }
    return true;
  } catch {
    return false;
  }
}

/** Resets RevenueCat to an anonymous customer when the member signs out. */
export async function logoutPurchases(): Promise<void> {
  if (!isNativePurchasesAvailable()) {
    return;
  }
  try {
    const already = await Purchases.isConfigured();
    if (!already) {
      return;
    }
    await Purchases.logOut();
  } catch {
    // Logging out an already-anonymous customer throws in RevenueCat; ignore safely.
  }
}

/** Fetches live StoreKit / Play Store subscription packages from RevenueCat. */
export async function fetchPremiumPlans(appUserId?: string | null): Promise<PremiumPlanOption[]> {
  const ready = await configurePurchases(appUserId);
  if (!ready) {
    return [];
  }

  const offerings = await Purchases.getOfferings();
  const packages = offerings.current?.availablePackages ?? [];

  const approved = [
    { id: PREMIUM_PRODUCT_IDS.weekly, android: 'nearmatch.premium.weekly:weekly', period: 'P1W', price: 499 },
    { id: PREMIUM_PRODUCT_IDS.monthly, android: 'nearmatch.premium.monthly:monthly', period: 'P1M', price: 999 },
    { id: PREMIUM_PRODUCT_IDS.twoMonth, android: 'nearmatch.premium.twomonth:two-month', period: 'P2M', price: 1499 },
  ];
  const mapped = packages.flatMap((pkg) => {
    const match = approved.find((plan) =>
      pkg.product.identifier === (Platform.OS === 'android' ? plan.android : plan.id) &&
      pkg.product.currencyCode === 'INR' &&
      Math.abs(pkg.product.price - plan.price) < 0.005 &&
      pkg.product.subscriptionPeriod === plan.period
    );
    if (!match) return [];
    const productId = match.id;
    const meta = PLAN_METADATA[productId];
    return [{
      order: meta?.order ?? 99,
      option: {
        productId,
        label: meta?.label ?? pkg.product.title,
        periodLabel: meta?.periodLabel ?? '',
        sublabel: meta?.sublabel ?? pkg.product.description,
        badge: meta?.badge,
        priceString: pkg.product.priceString,
        pkg,
      } satisfies PremiumPlanOption,
    }];
  });

  if (mapped.length !== approved.length || new Set(mapped.map((entry) => entry.option.productId)).size !== approved.length) return [];
  mapped.sort((a, b) => a.order - b.order);
  return mapped.map((entry) => entry.option);
}

/** Launches the native App Store / Play Store purchase sheet for the selected package. */
export async function purchasePremiumPlan(pkg: PurchasesPackage): Promise<PurchaseOutcome> {
  if (!isNativePurchasesAvailable()) {
    return { ok: false, message: 'Subscriptions are not available on this device.' };
  }

  try {
    const { customerInfo } = await Purchases.purchasePackage(pkg);
    return { ok: true, active: hasActivePremium(customerInfo) };
  } catch (err: unknown) {
    const rcErr = err as PurchasesError | undefined;
    if (
      rcErr?.userCancelled ||
      rcErr?.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR
    ) {
      return { ok: false, cancelled: true, message: 'Purchase cancelled.' };
    }
    return {
      ok: false,
      message:
        rcErr?.message || 'Could not complete your purchase right now. Please try again.',
    };
  }
}

/** Restores prior App Store / Play Store purchases for the current Apple ID / Google account. */
export async function restorePremiumPurchases(appUserId?: string | null): Promise<PurchaseOutcome> {
  const ready = await configurePurchases(appUserId);
  if (!ready) {
    return { ok: false, message: 'Subscriptions are not available on this device.' };
  }

  try {
    const customerInfo = await Purchases.restorePurchases();
    return { ok: true, active: hasActivePremium(customerInfo) };
  } catch (err: unknown) {
    const rcErr = err as PurchasesError | undefined;
    return {
      ok: false,
      message: rcErr?.message || 'Could not restore purchases right now. Please try again.',
    };
  }
}

/** Checks live StoreKit customer entitlement status on-device. */
export async function getLivePremiumStatus(appUserId?: string | null): Promise<boolean | null> {
  const ready = await configurePurchases(appUserId);
  if (!ready) {
    return null;
  }
  try {
    const customerInfo = await Purchases.getCustomerInfo();
    return hasActivePremium(customerInfo);
  } catch {
    return null;
  }
}

/** Opens Apple's / Google's native subscription management screen. */
export async function openManageSubscriptions(): Promise<void> {
  const url =
    Platform.OS === 'android'
      ? 'https://play.google.com/store/account/subscriptions'
      : 'https://apps.apple.com/account/subscriptions';
  await Linking.openURL(url);
}
