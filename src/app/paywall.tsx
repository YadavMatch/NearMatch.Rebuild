import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { PremiumPlans } from '@/components/premium-plans';
import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { APP_NAME } from '@/constants/app';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { isPurchasesConfigured } from '@/lib/purchases';
import { useAppConfig } from '@/store/app-config';

/**
 * Shown when a member reaches the daily like cap.
 */
export default function PaywallScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { config } = useAppConfig();
  const dailyLikeCap = config.dailyLikeCap;
  const [resetsIn, setResetsIn] = useState(() => timeUntilMidnight());

  // The countdown is the honest part of the message: the likes come back at
  // midnight, and saying when is more helpful than a silent refusal.
  useEffect(() => {
    const timer = setInterval(() => setResetsIn(timeUntilMidnight()), 60_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic">
      <Text style={styles.emoji} allowFontScaling={false}>
        {isPurchasesConfigured ? '👑' : '💛'}
      </Text>

      <ThemedText style={styles.title} accessibilityRole="header">
        You&apos;re out of likes for today
      </ThemedText>

      <ThemedText style={[styles.body, { color: theme.textSecondary }]}>
        {isPurchasesConfigured
          ? `Free accounts get ${dailyLikeCap} likes a day (resets in ${resetsIn}). Upgrade to ${APP_NAME} Premium for unlimited likes.`
          : `You get ${dailyLikeCap} likes a day so every match stays intentional. Yours come back in ${resetsIn}.`}
      </ThemedText>

      {isPurchasesConfigured ? (
        <PremiumPlans compact onUnlocked={() => router.back()} />
      ) : null}

      <View style={styles.actions}>
        <PressableScale
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel={isPurchasesConfigured ? 'Not now' : 'Got it'}
          style={[
            styles.button,
            isPurchasesConfigured
              ? { borderColor: theme.border, borderWidth: 1.5 }
              : { backgroundColor: theme.accent },
          ]}>
          <ThemedText
            style={[
              styles.primaryLabel,
              { color: isPurchasesConfigured ? theme.textSecondary : theme.onAccent },
            ]}>
            {isPurchasesConfigured ? 'Not now' : 'Got it'}
          </ThemedText>
        </PressableScale>
      </View>
    </ScrollView>
  );
}

/** Time until UTC midnight, which is when the server daily like quota resets. */
function timeUntilMidnight(): string {
  const now = new Date();
  const midnight = new Date(now);
  midnight.setUTCHours(24, 0, 0, 0);

  const minutes = Math.max(0, Math.round((midnight.getTime() - now.getTime()) / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;

  if (hours === 0) {
    return `${rest} ${rest === 1 ? 'minute' : 'minutes'}`;
  }
  if (rest === 0) {
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  }
  return `${hours}h ${rest}m`;
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.four,
    paddingTop: Spacing.five,
    paddingBottom: Spacing.six,
    gap: Spacing.three,
    alignItems: 'center',
  },
  emoji: { fontSize: 46, lineHeight: 56 },
  title: {
    fontFamily: Fonts.rounded,
    fontSize: 24,
    lineHeight: 31,
    fontWeight: '700',
    textAlign: 'center',
  },
  body: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    lineHeight: 23,
    fontWeight: '500',
    textAlign: 'center',
    maxWidth: 320,
  },
  actions: {
    alignSelf: 'stretch',
    gap: Spacing.two,
    marginTop: Spacing.one,
  },
  button: {
    minHeight: 52,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  primaryLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 17,
    fontWeight: '700',
  },
});
