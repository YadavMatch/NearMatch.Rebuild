import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PremiumPlans } from '@/components/premium-plans';
import { ThemedText } from '@/components/themed-text';
import { APP_NAME } from '@/constants/app';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useDecisions } from '@/store/decisions';
import { FREE_DAILY_LIKES } from '@/types';

const BENEFITS = [
  { emoji: '💛', label: `Unlimited likes — free accounts get ${FREE_DAILY_LIKES} a day` },
  { emoji: '🚀', label: 'Priority likes — you appear first for people you like' },
  { emoji: '👀', label: 'See everyone who liked you' },
  { emoji: '⚡', label: 'Daily 30-minute Profile Boost' },
  { emoji: '✓', label: 'Browse verified profiles only' },
] as const;

export default function PremiumScreen() {
  const theme = useTheme();
  const { state, likesRemaining } = useDecisions();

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
              {state.premium
                ? 'You have Premium — unlimited likes.'
                : likesRemaining === 0
                  ? 'You have used all your likes today.'
                  : `You have ${likesRemaining} of ${FREE_DAILY_LIKES} likes left today.`}
            </ThemedText>
          </View>

          <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
            {BENEFITS.map((benefit) => (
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
    fontSize: 18,
    lineHeight: 26,
    fontWeight: '700',
    flex: 1,
  },
});
