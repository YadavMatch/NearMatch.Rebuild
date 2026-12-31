import { PauseControls } from '@/components/pause-controls';
/**
 * Apple Guideline 3.1.1 & 3.1.2-compliant subscription selector.
 *
 * Shared by the full Premium tab (`/(tabs)/premium`) and the daily-like-cap
 * sheet (`/paywall`) so StoreKit pricing, purchase, restore, auto-renewal
 * disclosure, and legal links stay identical everywhere in the app.
 */

import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { APP_NAME } from '@/constants/app';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  APPLE_STANDARD_EULA_URL,
  PREMIUM_PRODUCT_IDS,
  PRIVACY_POLICY_URL,
  fetchPremiumPlans,
  isPurchasesConfigured,
  openLegalUrl,
  openManageSubscriptions,
  purchasePremiumPlan,
  restorePremiumPurchases,
  type PremiumPlanOption,
} from '@/lib/purchases';
import { useAuth } from '@/store/auth';
import { useDecisions } from '@/store/decisions';

type PremiumPlansProps = {
  /** Called right after a purchase or restore unlocks Premium (e.g., dismiss paywall sheet). */
  onUnlocked?: () => void;
  /** Compact spacing for the modal paywall sheet. */
  compact?: boolean;
};

export function PremiumPlans({ onUnlocked, compact = false }: PremiumPlansProps) {
  const theme = useTheme();
  const router = useRouter();
  const { user, enabled: authEnabled } = useAuth();
  const { state, membership, refreshEntitlement } = useDecisions();

  const [plans, setPlans] = useState<PremiumPlanOption[]>([]);
  const [selectedId, setSelectedId] = useState<string>(PREMIUM_PRODUCT_IDS.monthly);
  const [loading, setLoading] = useState<boolean>(isPurchasesConfigured);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'purchase' | 'restore' | null>(null);
  const [showPlanSwitcher, setShowPlanSwitcher] = useState<boolean>(false);

  const memberId = user?.id;
  const loadPlans = useCallback(async () => {
    if (!isPurchasesConfigured) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const next = await fetchPremiumPlans(memberId);
      setPlans(next);
      if (next.length > 0) {
        const preferred =
          next.find((p) => p.productId === PREMIUM_PRODUCT_IDS.monthly) ?? next[0];
        setSelectedId((prev) =>
          next.some((p) => p.productId === prev) ? prev : preferred.productId,
        );
      } else {
        setLoadError('Plans are currently unavailable from the App Store. Please try again.');
      }
    } catch {
      setLoadError('Could not load subscription plans. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  }, [memberId]);

  useEffect(() => {
    const task = setTimeout(() => void loadPlans(), 0);
    return () => clearTimeout(task);
  }, [loadPlans]);

  const selectedPlan = plans.find((p) => p.productId === selectedId) ?? plans[0] ?? null;

  async function handleSubscribe() {
    if (!selectedPlan || busy) {
      return;
    }
    if (authEnabled && !user) {
      Alert.alert(
        'Sign in to subscribe',
        `Please sign in or create your ${APP_NAME} account first so your Premium membership stays linked to your profile.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign in', onPress: () => router.push('/sign-in') },
        ],
      );
      return;
    }

    setBusy('purchase');
    try {
      const outcome = await purchasePremiumPlan(selectedPlan.pkg);
      if (!outcome.ok) {
        if (!outcome.cancelled) {
          Alert.alert('Purchase unsuccessful', outcome.message);
        }
        return;
      }

      if (outcome.active) {
        if (!(await refreshEntitlement())) {
          Alert.alert('Check membership', 'Open Settings to check saved time or refresh your access.');
          return;
        }
        setShowPlanSwitcher(false);

        Alert.alert(
          `Welcome to ${APP_NAME} Premium`,
          'Your membership is active — enjoy unlimited likes and priority visibility.',
        );
        onUnlocked?.();
      } else {
        await refreshEntitlement();
      }
    } finally {
      setBusy(null);
    }
  }

  async function handleRestore() {
    if (busy) {
      return;
    }
    if (authEnabled && !user) {
      Alert.alert(
        'Sign in to restore',
        `Sign in to your ${APP_NAME} account first to restore your membership.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Sign in', onPress: () => router.push('/sign-in') },
        ],
      );
      return;
    }

    setBusy('restore');
    try {
      const outcome = await restorePremiumPurchases(user?.id);
      if (!outcome.ok) {
        Alert.alert('Restore failed', outcome.message);
        return;
      }

      if (outcome.active) {
        if (!(await refreshEntitlement())) {
          Alert.alert('Check membership', 'Open Settings to check saved time or refresh your access.');
          return;
        }
        setShowPlanSwitcher(false);

        Alert.alert('Purchases restored', `Your ${APP_NAME} Premium membership is active.`);
        onUnlocked?.();
      } else {
        Alert.alert(
          'No active subscription found',
          'We did not find an active Premium subscription for this Apple ID.',
        );
      }
    } finally {
      setBusy(null);
    }
  }

  if (membership?.paused) return <PauseControls premiumOnly />;

  // Already Premium — offer direct Apple/Google subscription management, plus
  // an optional plan switcher on the full Premium tab so members (and App
  // Review) can always view or crossgrade between Weekly, Monthly, and 3-Month plans.
  if (state.premium && !showPlanSwitcher) {
    return (
      <View style={styles.section}>
        <View style={[styles.activeCard, { backgroundColor: theme.verifiedPale }]}>
          <ThemedText style={[styles.activeTitle, { color: theme.verified }]}>
            {APP_NAME} Premium is active
          </ThemedText>
          <ThemedText style={[styles.activeBody, { color: theme.verified }]}>
            You have unlimited daily likes and full Premium benefits.
          </ThemedText>
        </View>

        {membership?.active && membership.until && <PauseControls premiumOnly />}
        {isPurchasesConfigured ? (
          <>
            {!(membership?.active && membership.until) && <PressableScale
              onPress={() => {
                openManageSubscriptions().catch(() => {});
              }}
              accessibilityRole="button"
              accessibilityLabel="Manage subscription"
              style={[styles.secondaryButton, { borderColor: theme.border }]}>
              <ThemedText style={styles.secondaryLabel}>Manage subscription</ThemedText>
            </PressableScale>}

            {!compact ? (
              <Pressable
                onPress={() => setShowPlanSwitcher(true)}
                accessibilityRole="button"
                accessibilityLabel="View or switch subscription plans"
                style={styles.restoreButton}>
                <ThemedText style={[styles.restoreLabel, { color: theme.accent }]}>
                  View or switch plans
                </ThemedText>
              </Pressable>
            ) : null}
          </>
        ) : null}
      </View>
    );
  }

  // Unconfigured builds stay 100% honest with zero dead purchase controls.
  if (!isPurchasesConfigured) {
    return (
      <View style={[styles.notice, { backgroundColor: theme.accentPale }]}>
        <ThemedText style={[styles.noticeTitle, { color: theme.accent }]}>
          Launching soon
        </ThemedText>
        <ThemedText style={[styles.noticeBody, { color: theme.accent }]}>
          Premium memberships are coming to {APP_NAME} very soon. We&apos;ll let you know in the
          app the moment they are ready.
        </ThemedText>
      </View>
    );
  }

  return (
    <View style={[styles.section, compact && styles.sectionCompact]}>
      {compact ? (
        <ThemedText style={[styles.subscriptionTitle, { color: theme.accent }]}>
          {APP_NAME} Premium
        </ThemedText>
      ) : null}
      {state.premium && showPlanSwitcher ? (
        <Pressable
          onPress={() => setShowPlanSwitcher(false)}
          accessibilityRole="button"
          accessibilityLabel="Back to active membership status"
          style={styles.restoreButton}>
          <ThemedText style={[styles.restoreLabel, { color: theme.textSecondary }]}>
            ← Back to active membership
          </ThemedText>
        </Pressable>
      ) : null}
      {loading ? (
        <View style={[styles.loadingBox, { backgroundColor: theme.backgroundElement }]}>
          <ActivityIndicator color={theme.accent} />
          <ThemedText style={[styles.loadingText, { color: theme.textSecondary }]}>
            Loading App Store plans…
          </ThemedText>
        </View>
      ) : loadError ? (
        <View style={[styles.loadingBox, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText style={[styles.errorText, { color: theme.textSecondary }]}>
            {loadError}
          </ThemedText>
          <PressableScale
            onPress={() => {
              loadPlans().catch(() => {});
            }}
            accessibilityRole="button"
            accessibilityLabel="Retry loading plans"
            style={[styles.retryButton, { borderColor: theme.border }]}>
            <ThemedText style={styles.retryLabel}>Try again</ThemedText>
          </PressableScale>
        </View>
      ) : (
        <>
          <View style={styles.planList} accessibilityRole="radiogroup">
            {plans.map((plan) => {
              const selected = plan.productId === selectedPlan?.productId;
              return (
                <PressableScale
                  key={plan.productId}
                  onPress={() => setSelectedId(plan.productId)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${plan.label}, ${plan.priceString} ${plan.periodLabel}`}
                  style={[
                    styles.planCard,
                    {
                      backgroundColor: selected ? theme.accentPale : theme.backgroundElement,
                      borderColor: selected ? theme.accent : theme.border,
                    },
                  ]}>
                  <View style={styles.planLeft}>
                    <View style={styles.planTitleRow}>
                      <ThemedText style={styles.planLabel}>{plan.label}</ThemedText>
                      {plan.badge ? (
                        <View style={[styles.badge, { backgroundColor: theme.accent }]}>
                          <ThemedText style={[styles.badgeText, { color: theme.onAccent }]}>
                            {plan.badge}
                          </ThemedText>
                        </View>
                      ) : null}
                    </View>
                    {plan.sublabel ? (
                      <ThemedText style={[styles.planSublabel, { color: theme.textSecondary }]}>
                        {plan.sublabel}
                      </ThemedText>
                    ) : null}
                  </View>

                  <View style={styles.planRight}>
                    <ThemedText
                      style={[
                        styles.planPrice,
                        selected && { color: theme.accent },
                      ]}>
                      {plan.priceString}
                    </ThemedText>
                    {plan.periodLabel ? (
                      <ThemedText style={[styles.planPeriod, { color: theme.textSecondary }]}>
                        {plan.periodLabel}
                      </ThemedText>
                    ) : null}
                  </View>
                </PressableScale>
              );
            })}
          </View>

          <PressableScale
            onPress={handleSubscribe}
            disabled={!selectedPlan || busy !== null}
            accessibilityRole="button"
            accessibilityLabel={
              selectedPlan
                ? `Continue with ${selectedPlan.label} for ${selectedPlan.priceString}`
                : 'Continue'
            }
            style={[
              styles.primaryButton,
              { backgroundColor: theme.accent },
              (!selectedPlan || busy !== null) && styles.disabledButton,
            ]}>
            {busy === 'purchase' ? (
              <ActivityIndicator color={theme.onAccent} />
            ) : (
              <ThemedText style={[styles.primaryLabel, { color: theme.onAccent }]}>
                {selectedPlan
                  ? `Continue — ${selectedPlan.priceString} (${selectedPlan.label})`
                  : 'Continue'}
              </ThemedText>
            )}
          </PressableScale>

          <Pressable
            onPress={handleRestore}
            disabled={busy !== null}
            accessibilityRole="button"
            accessibilityLabel="Restore purchases"
            style={styles.restoreButton}>
            {busy === 'restore' ? (
              <ActivityIndicator size="small" color={theme.accent} />
            ) : (
              <ThemedText style={[styles.restoreLabel, { color: theme.accent }]}>
                Restore Purchases
              </ThemedText>
            )}
          </Pressable>

          <ThemedText style={[styles.disclosure, { color: theme.textSecondary }]}>
            Payment is charged to your Apple ID account at confirmation of purchase. Subscriptions
            automatically renew unless auto-renew is turned off at least 24 hours before the end of
            the current period. Manage or cancel anytime in your App Store Account Settings.
          </ThemedText>

          <View style={styles.legalRow}>
            <Pressable
              onPress={() => {
                openLegalUrl(APPLE_STANDARD_EULA_URL).catch(() => {});
              }}
              accessibilityRole="link"
              accessibilityLabel="Terms of Use (EULA)"
              style={styles.legalLink}>
              <ThemedText style={[styles.legalText, { color: theme.textSecondary }]}>
                Terms of Use (EULA)
              </ThemedText>
            </Pressable>
            <ThemedText style={[styles.legalDot, { color: theme.textSecondary }]}>·</ThemedText>
            <Pressable
              onPress={() => {
                openLegalUrl(PRIVACY_POLICY_URL).catch(() => {});
              }}
              accessibilityRole="link"
              accessibilityLabel="Privacy Policy"
              style={styles.legalLink}>
              <ThemedText style={[styles.legalText, { color: theme.textSecondary }]}>
                Privacy Policy
              </ThemedText>
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    alignSelf: 'stretch',
    gap: Spacing.three,
  },
  sectionCompact: {
    gap: Spacing.two,
  },
  subscriptionTitle: {
    fontFamily: Fonts.rounded,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: 0.3,
  },
  planList: {
    gap: Spacing.two,
  },
  planCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: Radius.xl,
    borderWidth: 2,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    gap: Spacing.two,
  },
  planLeft: {
    flex: 1,
    gap: 2,
  },
  planTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    flexWrap: 'wrap',
  },
  planLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 18,
    fontWeight: '700',
  },
  badge: {
    borderRadius: Radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: {
    fontFamily: Fonts.rounded,
    fontSize: 11,
    fontWeight: '700',
  },
  planSublabel: {
    fontFamily: Fonts.rounded,
    fontSize: 13,
    fontWeight: '500',
  },
  planRight: {
    alignItems: 'flex-end',
  },
  planPrice: {
    fontFamily: Fonts.rounded,
    fontSize: 20,
    fontWeight: '700',
  },
  planPeriod: {
    fontFamily: Fonts.rounded,
    fontSize: 12,
    fontWeight: '500',
  },
  primaryButton: {
    minHeight: 54,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  disabledButton: {
    opacity: 0.65,
  },
  primaryLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
  },
  secondaryButton: {
    minHeight: 48,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  secondaryLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    fontWeight: '700',
  },
  restoreButton: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  restoreLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 15,
    fontWeight: '700',
  },
  disclosure: {
    fontFamily: Fonts.rounded,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
    textAlign: 'center',
  },
  legalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
  },
  legalLink: {
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  legalText: {
    fontFamily: Fonts.rounded,
    fontSize: 13,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  legalDot: {
    fontSize: 14,
  },
  loadingBox: {
    borderRadius: Radius.xl,
    padding: Spacing.four,
    alignItems: 'center',
    gap: Spacing.two,
  },
  loadingText: {
    fontFamily: Fonts.rounded,
    fontSize: 15,
    fontWeight: '600',
  },
  errorText: {
    fontFamily: Fonts.rounded,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    textAlign: 'center',
  },
  retryButton: {
    minHeight: 40,
    borderRadius: Radius.pill,
    borderWidth: 1.5,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 14,
    fontWeight: '700',
  },
  activeCard: {
    borderRadius: Radius.xl,
    padding: Spacing.four,
    gap: Spacing.one,
    alignItems: 'center',
  },
  activeTitle: {
    fontFamily: Fonts.rounded,
    fontSize: 18,
    fontWeight: '700',
  },
  activeBody: {
    fontFamily: Fonts.rounded,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    textAlign: 'center',
  },
  notice: {
    borderRadius: Radius.xl,
    padding: Spacing.four,
    gap: Spacing.two,
    alignItems: 'center',
  },
  noticeTitle: {
    fontFamily: Fonts.rounded,
    fontSize: 20,
    fontWeight: '700',
  },
  noticeBody: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    lineHeight: 23,
    fontWeight: '500',
    textAlign: 'center',
  },
});
