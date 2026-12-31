import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PremiumPlans } from '@/components/premium-plans';
import { ThemedText } from '@/components/themed-text';
import { APP_NAME } from '@/constants/app';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAppConfig } from '@/store/app-config';
import { useDecisions } from '@/store/decisions';

export default function PremiumScreen() {
  const theme = useTheme();
  const { config } = useAppConfig();
  const { state, membership, likesRemaining } = useDecisions();
  const dailyLikeCap = config.dailyLikeCap;

  // Every benefit listed here is genuinely implemented and server-enforced
  // (Apple App Store Review Guidelines 2.1 & 3.1.2).
  const benefits = [
    { emoji: '💛', label: `Unlimited daily likes — free accounts get ${dailyLikeCap} a day` },
    { emoji: '👀', label: 'See everyone who liked you & match back instantly' },
    { emoji: '🚀', label: 'Priority placement — appear higher in Discover near you' },
    { emoji: '🎛️', label: 'Full discovery preferences for distance, age & who you see' },
  ] as const;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ScrollView contentContainerStyle={styles.content}>
          <ThemedText style={styles.navTitle} accessibilityRole="header">
            {APP_NAME} Premium
          </ThemedText>

          <View style={styles.hero}>
            <Text style={styles.crown} allowFontScaling={false}>
              👑
            </Text>
            <ThemedText style={styles.headline}>Get more matches</ThemedText>
          </View>

          <View style={[styles.status, { backgroundColor: theme.verifiedPale }]}>
            <ThemedText style={[styles.statusText, { color: theme.verified }]}>
              {membership?.paused ? "Premium paused — your remaining time is saved." : state.premium
                ? 'You have Premium — unlimited likes & full admirer access.'
                : likesRemaining === 0
                  ? 'You have used all your likes today.'
                  : `You have ${likesRemaining} of ${dailyLikeCap} likes left today.`}
            </ThemedText>
          </View>

          <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
            {benefits.map((benefit) => (
              <View key={benefit.label} style={styles.benefit}>
                <Text style={styles.benefitEmoji} allowFontScaling={false}>
                  {benefit.emoji}
                </Text>
                <ThemedText style={styles.benefitLabel}>{benefit.label}</ThemedText>
              </View>
            ))}
          </View>

          <PremiumPlans />
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1 },
  content: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.six,
    gap: Spacing.four,
  },
  navTitle: {
    fontFamily: Fonts.rounded,
    fontSize: 20,
    lineHeight: 28,
    fontWeight: '700',
    textAlign: 'center',
    paddingTop: Spacing.two,
  },
  hero: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingTop: Spacing.three,
  },
  crown: {
    fontSize: 64,
    lineHeight: 74,
  },
  headline: {
    fontFamily: Fonts.rounded,
    fontSize: 30,
    lineHeight: 38,
    fontWeight: '700',
  },
  status: {
    borderRadius: Radius.xl,
    padding: Spacing.three,
    alignItems: 'center',
  },
  statusText: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  card: {
    borderRadius: Radius.card,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  benefit: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  benefitEmoji: {
    fontSize: 20,
    lineHeight: 27,
  },
  benefitLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 17,
    lineHeight: 25,
    fontWeight: '700',
    flex: 1,
  },
});
