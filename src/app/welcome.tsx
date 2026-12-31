import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppleSignInButton } from '@/components/apple-sign-in-button';
import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Fonts, LOGO_FONT, Radius, Spacing } from '@/constants/theme';
import { fetchCurrentUser, needsProfileSetup, recordAgeConfirmation } from '@/services';
import { useAppConfig } from '@/store/app-config';
import { useAuth } from '@/store/auth';
import { useDecisions } from '@/store/decisions';

export default function WelcomeScreen() {
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const { config } = useAppConfig();
  const { signInWithApple, enabled: authEnabled } = useAuth();
  const { state, completeWelcome } = useDecisions();
  const [skipping, setSkipping] = useState(false);
  const [appleBusy, setAppleBusy] = useState(false);
  const [appleError, setAppleError] = useState<string | null>(null);
  const [pendingDest, setPendingDest] = useState<'/profile-setup' | '/(tabs)' | null>(null);

  // Reduced motion keeps the fade — it explains that content arrived — and
  // drops the upward travel.
  const entrance = (delay: number) =>
    reducedMotion ? FadeIn.delay(delay).duration(240) : FadeInDown.delay(delay).duration(420);

  // Navigate only after `seenWelcome` commits, so TabLayout never reads stale
  // `seenWelcome: false` and redirects right back to /welcome.
  useEffect(() => {
    if (skipping && state.seenWelcome) {
      router.replace('/(tabs)');
    }
  }, [skipping, state.seenWelcome, router]);

  useEffect(() => {
    if (!pendingDest) {
      return;
    }
    if (pendingDest === '/profile-setup' || state.seenWelcome) {
      router.replace(pendingDest);
    }
  }, [pendingDest, state.seenWelcome, router]);

  async function handleAppleSignIn() {
    if (appleBusy || !authEnabled) {
      return;
    }
    setAppleBusy(true);
    setAppleError(null);
    const result = await signInWithApple();
    if (!result.ok) {
      setAppleBusy(false);
      if (!result.cancelled && result.message) {
        setAppleError(result.message);
      }
      return;
    }

    if (state.dateOfBirth && state.ageConfirmedAt) {
      await recordAgeConfirmation(state.dateOfBirth, state.ageConfirmedAt).catch(() => {});
    }

    const me = await fetchCurrentUser().catch(() => null);
    const goToSetup = !me || needsProfileSetup(me.name);
    setAppleBusy(false);
    await completeWelcome().catch(() => {});
    setPendingDest(goToSetup ? '/profile-setup' : '/(tabs)');
  }

  // "Skip for now" browses on sample data without an account. The two
  // account buttons go to the real thing.
  function skip() {
    setSkipping(true);
    completeWelcome().catch(() => {});
  }

  // Deep-linking straight to /welcome must not skip the age gate.
  if (state.hydrated && state.underageBlockedAt) {
    return <Redirect href="/underage" />;
  }
  if (state.hydrated && !state.ageConfirmedAt) {
    return <Redirect href="/age-gate" />;
  }

  return (
    <View style={styles.container}>
      <Image
        source={require('@/assets/images/welcome-bg.jpg')}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        contentPosition="center"
        cachePolicy="memory-disk"
        priority="high"
        transition={150}
        accessibilityIgnoresInvertColors
      />

      {/*
        Full-height soft scrim keeps the status bar, wordmark, tagline, and
        bottom action pills high-contrast across every screen ratio while
        letting the sunset photograph breathe in the middle.
      */}
      <LinearGradient
        colors={[
          'rgba(20, 10, 7, 0.34)',
          'rgba(20, 10, 7, 0.16)',
          'rgba(20, 10, 7, 0.38)',
          'rgba(20, 10, 7, 0.78)',
        ]}
        locations={[0, 0.35, 0.65, 1]}
        style={StyleSheet.absoluteFill}
        pointerEvents="none"
      />

      <SafeAreaView style={styles.safeArea}>
        <View style={styles.hero}>
          <Animated.View entering={entrance(80)}>
            <Image
              source={require('@/assets/images/heart-mark.png')}
              style={styles.logoMark}
              contentFit="contain"
              accessibilityLabel={`${config.welcomeHeadline} logo`}
            />
          </Animated.View>

          <Animated.View entering={entrance(200)}>
            <ThemedText style={styles.title} accessibilityRole="header">
              {config.welcomeHeadline}
            </ThemedText>
          </Animated.View>

          <Animated.View entering={entrance(320)}>
            <ThemedText style={styles.tagline}>{config.welcomeTagline}</ThemedText>
          </Animated.View>
        </View>

        <Animated.View entering={entrance(460)} style={styles.actions}>
          {authEnabled ? (
            <AppleSignInButton
              variant="white"
              intent="continue"
              disabled={appleBusy}
              onPress={() => {
                handleAppleSignIn().catch(() => {});
              }}
            />
          ) : null}

          {appleError ? (
            <ThemedText type="small" style={styles.appleError} accessibilityLiveRegion="polite">
              {appleError}
            </ThemedText>
          ) : null}

          <PressableScale
            onPress={() => router.push('/sign-in?mode=signup')}
            disabled={appleBusy}
            accessibilityRole="button"
            accessibilityLabel="Create an account"
            style={[styles.button, styles.primaryButton]}>
            <ThemedText type="smallBold" style={styles.primaryLabel}>
              Create an account
            </ThemedText>
          </PressableScale>

          <PressableScale
            onPress={() => router.push('/sign-in?mode=signin')}
            accessibilityRole="button"
            // Matches the visible text; an accessible name that differs from
            // the label on screen fails WCAG 2.5.3.
            accessibilityLabel="I already have an account"
            style={[styles.button, styles.secondaryButton]}>
            <ThemedText type="smallBold" style={styles.secondaryLabel}>
              I already have an account
            </ThemedText>
          </PressableScale>

          <PressableScale
            onPress={skip}
            accessibilityRole="button"
            accessibilityLabel="Skip for now and look around"
            style={styles.skip}>
            <ThemedText type="small" style={styles.skipLabel}>
              Skip for now
            </ThemedText>
          </PressableScale>

          <ThemedText type="small" style={styles.legal}>
            Skipping lets you look around with sample profiles. Matches and messages need an
            account.
          </ThemedText>
        </Animated.View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#241611',
  },
  safeArea: {
    flex: 1,
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.four,
    justifyContent: 'space-between',
  },
  hero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
  },
  logoMark: {
    width: 132,
    height: 132,
  },
  title: {
    fontFamily: LOGO_FONT,
    fontSize: 46,
    lineHeight: 68,
    color: '#FFFFFF',
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.45)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  tagline: {
    fontFamily: Fonts.rounded,
    fontWeight: '600',
    fontSize: 17,
    lineHeight: 24,
    color: 'rgba(255, 255, 255, 0.94)',
    textAlign: 'center',
    maxWidth: 300,
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  actions: {
    gap: Spacing.two,
  },
  button: {
    minHeight: 54,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  primaryButton: {
    backgroundColor: '#ffffff',
  },
  primaryLabel: {
    fontFamily: Fonts.rounded,
    color: '#D1674A',
    fontSize: 16,
  },
  secondaryButton: {
    backgroundColor: 'rgba(20, 10, 7, 0.38)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.72)',
  },
  secondaryLabel: {
    fontFamily: Fonts.rounded,
    color: '#FFFFFF',
    fontSize: 16,
  },
  skip: {
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipLabel: {
    color: 'rgba(255, 255, 255, 0.8)',
    textDecorationLine: 'underline',
  },
  legal: {
    color: 'rgba(255, 255, 255, 0.75)',
    textAlign: 'center',
    paddingHorizontal: Spacing.three,
  },
  appleError: {
    color: '#FFD2C6',
    textAlign: 'center',
    paddingHorizontal: Spacing.two,
  },
});
