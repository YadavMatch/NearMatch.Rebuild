import Constants from 'expo-constants';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { ScrollView, StyleSheet, View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { APP_NAME } from '@/constants/app';
import { Fonts, LOGO_FONT, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const DIRECTOR_PORTFOLIO_URL = 'https://nearmatch-admin.vercel.app/director';

const PRINCIPLES = [
  {
    emoji: '💛',
    title: 'Warm connections, real intentions',
    body: 'Designed in India for meaningful nearby conversations — capped daily free likes keep every match thoughtful rather than endless noise.',
  },
  {
    emoji: '🛡️',
    title: 'Privacy & 18+ DPDP-first safety',
    body: 'Exact GPS coordinates stay private in owner-only storage rounded to ~1 km grids, photos use short-lived private links, and blocking or hard account deletion works in one tap.',
  },
  {
    emoji: '🧭',
    title: 'Mutual proximity & full control',
    body: 'You choose your distance range, age range, who you see, and whether you receive playful nudges.',
  },
] as const;

export default function AboutScreen() {
  const theme = useTheme();
  const appVersion = Constants.expoConfig?.version ?? '1.2.0';

  function openDirectorPortfolio() {
    WebBrowser.openBrowserAsync(DIRECTOR_PORTFOLIO_URL).catch(() => {});
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={styles.content}>
      <View style={styles.hero}>
        <Image
          source={require('@/assets/images/heart-mark.png')}
          style={styles.logo}
          contentFit="contain"
          accessibilityLabel={`${APP_NAME} emblem`}
        />
        <ThemedText style={[styles.wordmark, { color: theme.accent }]}>{APP_NAME}</ThemedText>
        <ThemedText style={[styles.version, { color: theme.textSecondary }]}>
          Version {appVersion} · Built for India
        </ThemedText>
      </View>

      <View style={[styles.founderCard, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
        <View style={[styles.founderPill, { backgroundColor: theme.accentPale }]}>
          <ThemedText style={[styles.founderPillText, { color: theme.accent }]}>
            FOUNDER &amp; DIRECTOR
          </ThemedText>
        </View>
        <ThemedText style={styles.founderName}>Avnish Yadav</ThemedText>
        <ThemedText style={[styles.founderBio, { color: theme.textSecondary }]}>
          Creator and Director of {APP_NAME} — building a warm, trustworthy, privacy-first way for
          people nearby across India to spark genuine connections.
        </ThemedText>
        <PressableScale
          onPress={openDirectorPortfolio}
          accessibilityRole="link"
          accessibilityLabel="Open Founder & Director Portfolio"
          style={[styles.portfolioButton, { backgroundColor: theme.accent }]}>
          <ThemedText style={[styles.portfolioButtonLabel, { color: theme.onAccent }]}>
            Visit Director Portfolio ↗
          </ThemedText>
        </PressableScale>
      </View>

      <View style={styles.principles}>
        {PRINCIPLES.map((item) => (
          <View
            key={item.title}
            style={[styles.principleCard, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
            <ThemedText style={styles.principleTitle}>
              {item.emoji} {item.title}
            </ThemedText>
            <ThemedText style={[styles.principleBody, { color: theme.textSecondary }]}>
              {item.body}
            </ThemedText>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.four,
    paddingBottom: Spacing.six,
  },
  hero: {
    alignItems: 'center',
    gap: Spacing.one,
    paddingTop: Spacing.two,
  },
  logo: {
    width: 78,
    height: 78,
  },
  wordmark: {
    fontFamily: LOGO_FONT,
    fontSize: 38,
    lineHeight: 54,
  },
  version: {
    fontFamily: Fonts.rounded,
    fontSize: 14,
    fontWeight: '600',
  },
  founderCard: {
    borderRadius: Radius.card,
    borderWidth: 1,
    padding: Spacing.four,
    gap: Spacing.two,
    alignItems: 'flex-start',
  },
  founderPill: {
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  founderPillText: {
    fontFamily: Fonts.rounded,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
  },
  founderName: {
    fontFamily: Fonts.serif,
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700',
  },
  founderBio: {
    fontFamily: Fonts.rounded,
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500',
  },
  portfolioButton: {
    marginTop: Spacing.one,
    minHeight: 46,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.four,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
  },
  portfolioButtonLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 15,
    fontWeight: '700',
  },
  principles: {
    gap: Spacing.two,
  },
  principleCard: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.three,
    gap: Spacing.one,
  },
  principleTitle: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    fontWeight: '700',
  },
  principleBody: {
    fontFamily: Fonts.rounded,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
  },
});
