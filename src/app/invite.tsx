import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Alert, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { APP_NAME } from '@/constants/app';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

const APP_STORE_URL = 'https://apps.apple.com/in/app/nearmatch/id6840116941';

export default function InviteScreen() {
  const theme = useTheme();
  const [copied, setCopied] = useState(false);

  async function handleShare() {
    try {
      await Share.share({
        message: `Meet people nearby with ${APP_NAME} — privacy-first proximity dating on an approximate ~1 km grid: ${APP_STORE_URL}`,
        url: APP_STORE_URL,
      });
    } catch (e: unknown) {
      Alert.alert(
        'Could not open share sheet',
        e instanceof Error ? e.message : 'Please try again.',
      );
    }
  }

  async function handleCopy() {
    try {
      await Clipboard.setStringAsync(APP_STORE_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      Alert.alert('Could not copy link', APP_STORE_URL);
    }
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={styles.content}>
      <View style={styles.hero}>
        <Text style={styles.emoji} allowFontScaling={false}>
          💌
        </Text>
        <ThemedText style={styles.title} accessibilityRole="header">
          Invite friends to {APP_NAME}
        </ThemedText>
        <ThemedText style={[styles.body, { color: theme.textSecondary }]}>
          {APP_NAME} gets even better as more great people join nearby. Share the App Store link
          with friends you&apos;d love to see in your city.
        </ThemedText>
      </View>

      <View style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
        <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
          App Store Link
        </ThemedText>
        <ThemedText style={styles.url} selectable>
          {APP_STORE_URL}
        </ThemedText>
      </View>

      <PressableScale
        onPress={() => {
          handleShare().catch(() => {});
        }}
        accessibilityRole="button"
        accessibilityLabel={`Share ${APP_NAME} link`}
        style={[styles.primaryButton, { backgroundColor: theme.accent }]}>
        <ThemedText style={[styles.primaryLabel, { color: theme.onAccent }]}>
          Share invite link
        </ThemedText>
      </PressableScale>

      <PressableScale
        onPress={() => {
          handleCopy().catch(() => {});
        }}
        accessibilityRole="button"
        accessibilityLabel="Copy App Store link"
        style={[styles.secondaryButton, { borderColor: theme.border }]}>
        <ThemedText style={styles.secondaryLabel}>
          {copied ? '✓ Link copied' : 'Copy link'}
        </ThemedText>
      </PressableScale>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.four,
    gap: Spacing.three,
  },
  hero: {
    alignItems: 'center',
    gap: Spacing.two,
    paddingTop: Spacing.two,
  },
  emoji: {
    fontSize: 52,
    lineHeight: 62,
  },
  title: {
    fontFamily: Fonts.rounded,
    fontSize: 28,
    lineHeight: 36,
    fontWeight: '700',
    textAlign: 'center',
  },
  body: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    lineHeight: 23,
    fontWeight: '500',
    textAlign: 'center',
  },
  card: {
    borderRadius: Radius.xl,
    padding: Spacing.three,
    gap: 6,
  },
  url: {
    fontFamily: Fonts.rounded,
    fontSize: 14,
    fontWeight: '600',
  },
  primaryButton: {
    minHeight: 54,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    marginTop: Spacing.one,
  },
  primaryLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 17,
    fontWeight: '700',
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
});
