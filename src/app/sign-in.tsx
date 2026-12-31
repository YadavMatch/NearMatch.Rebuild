/**
 * Sign in or create an account.
 *
 * One screen for both, because the fields are identical and a toggle beats
 * two near-identical files. The mode arrives as a route param so the welcome
 * screen's two buttons land on the right one.
 */

import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppleSignInButton } from '@/components/apple-sign-in-button';
import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { fetchCurrentUser, needsProfileSetup, recordAgeConfirmation } from '@/services';
import { useAuth } from '@/store/auth';
import { useDecisions } from '@/store/decisions';

type Mode = 'signup' | 'signin' | 'reset';

export default function SignInScreen() {
  const theme = useTheme();
  const colorScheme = useColorScheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ mode?: string }>();
  const { signIn, signUp, signInWithApple, resetPassword, enabled } = useAuth();
  const { completeWelcome, state } = useDecisions();

  const [mode, setMode] = useState<Mode>(params.mode === 'signup' ? 'signup' : 'signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationSentTo, setConfirmationSentTo] = useState<string | null>(null);
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);
  const [pendingDest, setPendingDest] = useState<'/profile-setup' | '/(tabs)' | null>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  const isSignUp = mode === 'signup';
  const isReset = mode === 'reset';

  // Wait until `seenWelcome` commits before navigating to `/(tabs)` so
  // TabLayout never sees stale `seenWelcome: false` and bounces back to /welcome.
  useEffect(() => {
    if (!pendingDest) {
      return;
    }
    if (pendingDest === '/profile-setup' || state.seenWelcome) {
      router.replace(pendingDest);
    }
  }, [pendingDest, state.seenWelcome, router]);

  async function submit() {
    Keyboard.dismiss();
    const trimmed = email.trim();
    if (isReset) {
      if (!trimmed || !trimmed.includes('@')) {
        setError('Enter the email address for your account.');
        return;
      }
      setBusy(true);
      setError(null);
      const result = await resetPassword(trimmed);
      setBusy(false);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setResetSentTo(trimmed);
      return;
    }

    if (!trimmed || !password) {
      setError('Enter your email and a password.');
      return;
    }
    if (isSignUp && password.length < 8) {
      setError('Passwords need at least 8 characters.');
      return;
    }

    setBusy(true);
    setError(null);
    const result = isSignUp ? await signUp(trimmed, password) : await signIn(trimmed, password);

    if (!result.ok) {
      setBusy(false);
      setError(result.message);
      return;
    }
    if (result.needsEmailConfirmation) {
      setBusy(false);
      setConfirmationSentTo(trimmed);
      return;
    }

    // Record the age declaration before profile setup runs — migration 0010
    // clamps `is_discoverable` to false unless `profiles_private.date_of_birth`
    // is already saved.
    if (state.dateOfBirth && state.ageConfirmedAt) {
      await recordAgeConfirmation(state.dateOfBirth, state.ageConfirmedAt).catch(() => {});
    }

    // Even after confirming an email and returning in sign-in mode, a new
    // account still has the placeholder name and must complete setup first.
    let goToSetup = isSignUp;
    if (!goToSetup) {
      const me = await fetchCurrentUser().catch(() => null);
      if (me && needsProfileSetup(me.name)) {
        goToSetup = true;
      }
    }

    setBusy(false);
    await completeWelcome().catch(() => {});
    setPendingDest(goToSetup ? '/profile-setup' : '/(tabs)');
  }

  async function submitApple() {
    if (busy || !enabled) {
      return;
    }
    Keyboard.dismiss();
    setBusy(true);
    setError(null);
    const result = await signInWithApple();
    if (!result.ok) {
      setBusy(false);
      if (!result.cancelled && result.message) {
        setError(result.message);
      }
      return;
    }

    if (state.dateOfBirth && state.ageConfirmedAt) {
      await recordAgeConfirmation(state.dateOfBirth, state.ageConfirmedAt).catch(() => {});
    }

    const me = await fetchCurrentUser().catch(() => null);
    const goToSetup = !me || needsProfileSetup(me.name);
    setBusy(false);
    await completeWelcome().catch(() => {});
    setPendingDest(goToSetup ? '/profile-setup' : '/(tabs)');
  }

  function switchMode() {
    setMode(isSignUp ? 'signin' : 'signup');
    setError(null);
  }

  // Deep-linking directly to /sign-in must not bypass the 18+ age gate.
  if (state.hydrated && state.underageBlockedAt) {
    return <Redirect href="/underage" />;
  }
  if (state.hydrated && !state.ageConfirmedAt) {
    return <Redirect href="/age-gate" />;
  }

  if (resetSentTo) {
    return (
      <SafeAreaView
        edges={['bottom']}
        style={[styles.container, styles.centered, { backgroundColor: theme.background }]}>
        <ThemedText type="title" style={styles.heading}>
          Reset link sent
        </ThemedText>
        <ThemedText style={[styles.body, { color: theme.textSecondary }]}>
          If an account exists for {resetSentTo}, we sent a password reset link. Check your inbox,
          then come back and sign in.
        </ThemedText>
        <PressableScale
          onPress={() => {
            setResetSentTo(null);
            setMode('signin');
            setPassword('');
            setError(null);
          }}
          accessibilityRole="button"
          accessibilityLabel="Back to sign in"
          style={[styles.button, { backgroundColor: theme.accent }]}>
          <ThemedText type="smallBold" style={[styles.buttonLabel, { color: theme.onAccent }]}>
            Back to sign in
          </ThemedText>
        </PressableScale>
      </SafeAreaView>
    );
  }

  // Sign-up succeeded but the account is not usable until the link is
  // clicked. Showing the deck now would be a lie, so the screen stops here.
  if (confirmationSentTo) {
    return (
      <SafeAreaView
        edges={['bottom']}
        style={[styles.container, styles.centered, { backgroundColor: theme.background }]}>
        <ThemedText type="title" style={styles.heading}>
          Check your email
        </ThemedText>
        <ThemedText style={[styles.body, { color: theme.textSecondary }]}>
          We sent a confirmation link to {confirmationSentTo}. Open it, then come back and sign in.
        </ThemedText>
        <PressableScale
          onPress={() => {
            setConfirmationSentTo(null);
            setMode('signin');
            setPassword('');
          }}
          accessibilityRole="button"
          accessibilityLabel="Back to sign in"
          style={[styles.button, { backgroundColor: theme.accent }]}>
          <ThemedText type="smallBold" style={[styles.buttonLabel, { color: theme.onAccent }]}>
            Back to sign in
          </ThemedText>
        </PressableScale>
      </SafeAreaView>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + 44 : 0}>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + Spacing.six }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag">
        <ThemedText type="title" style={styles.heading} accessibilityRole="header">
          {isReset ? 'Reset your password' : isSignUp ? 'Create your account' : 'Welcome back'}
        </ThemedText>

        {isReset ? (
          <ThemedText style={[styles.body, { color: theme.textSecondary }]}>
            Enter your account email and we&apos;ll send you a link to choose a new password.
          </ThemedText>
        ) : null}

        {!enabled ? (
          <View style={[styles.notice, { backgroundColor: theme.accentPale }]}>
            <ThemedText type="small" style={{ color: theme.text }}>
              No backend is configured in this build, so accounts cannot be created. Go back and
              choose “Skip for now” to look around with sample data.
            </ThemedText>
          </View>
        ) : null}

        {enabled && !isReset && Platform.OS === 'ios' ? (
          <View style={styles.appleSection}>
            <AppleSignInButton
              variant={colorScheme === 'dark' ? 'white' : 'black'}
              intent={isSignUp ? 'signup' : 'signin'}
              disabled={busy}
              onPress={() => {
                submitApple().catch(() => {});
              }}
            />
            <View style={styles.dividerRow}>
              <View style={[styles.dividerLine, { backgroundColor: theme.border }]} />
              <ThemedText type="small" style={{ color: theme.textSecondary }}>
                or continue with email
              </ThemedText>
              <View style={[styles.dividerLine, { backgroundColor: theme.border }]} />
            </View>
          </View>
        ) : null}

        <View style={styles.field}>
          <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
            Email
          </ThemedText>
          <TextInput
            value={email}
            onChangeText={setEmail}
            editable={enabled && !busy}
            placeholder="you@example.com"
            placeholderTextColor={theme.textSecondary}
            keyboardType="email-address"
            autoCapitalize="none"
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType={isReset ? 'go' : 'next'}
            submitBehavior={isReset ? 'blurAndSubmit' : 'submit'}
            onSubmitEditing={() => {
              if (isReset) {
                if (enabled && !busy) {
                  submit().catch(() => {});
                }
              } else {
                passwordRef.current?.focus();
              }
            }}
            accessibilityLabel="Email"
            style={[
              styles.input,
              { backgroundColor: theme.backgroundElement, borderColor: theme.border, color: theme.text },
            ]}
          />
        </View>

        {!isReset ? (
          <View style={styles.field}>
            <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
              Password
            </ThemedText>
            <TextInput
              ref={passwordRef}
              value={password}
              onChangeText={setPassword}
              editable={enabled && !busy}
              placeholder={isSignUp ? 'At least 8 characters' : 'Your password'}
              placeholderTextColor={theme.textSecondary}
              secureTextEntry
              autoCapitalize="none"
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              textContentType={isSignUp ? 'newPassword' : 'password'}
              accessibilityLabel="Password"
              onSubmitEditing={() => {
                if (enabled && !busy) {
                  submit().catch(() => {});
                }
              }}
              returnKeyType="go"
              style={[
                styles.input,
                { backgroundColor: theme.backgroundElement, borderColor: theme.border, color: theme.text },
              ]}
            />
          </View>
        ) : null}

        {!isSignUp && !isReset ? (
          <PressableScale
            onPress={() => {
              setMode('reset');
              setError(null);
            }}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Forgot password"
            style={styles.forgotLink}>
            <ThemedText type="small" style={{ color: theme.accent }}>
              Forgot password?
            </ThemedText>
          </PressableScale>
        ) : null}

        {error ? (
          <ThemedText type="small" style={{ color: theme.danger }} accessibilityLiveRegion="polite">
            {error}
          </ThemedText>
        ) : null}

        <PressableScale
          onPress={() => {
            submit().catch(() => {});
          }}
          disabled={!enabled || busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: !enabled || busy }}
          accessibilityLabel={
            isReset ? 'Send reset link' : isSignUp ? 'Create account' : 'Sign in'
          }
          style={[styles.button, { backgroundColor: theme.accent, opacity: !enabled || busy ? 0.5 : 1 }]}>
          {busy ? (
            <ActivityIndicator color={theme.onAccent} />
          ) : (
            <ThemedText type="smallBold" style={[styles.buttonLabel, { color: theme.onAccent }]}>
              {isReset ? 'Send reset link' : isSignUp ? 'Create account' : 'Sign in'}
            </ThemedText>
          )}
        </PressableScale>

        <PressableScale
          onPress={
            isReset
              ? () => {
                  setMode('signin');
                  setError(null);
                }
              : switchMode
          }
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={
            isReset
              ? 'Back to sign in'
              : isSignUp
                ? 'I already have an account'
                : 'Create an account instead'
          }
          style={styles.switch}>
          <ThemedText type="small" style={{ color: theme.accent }}>
            {isReset
              ? 'Back to sign in'
              : isSignUp
                ? 'I already have an account'
                : 'Create an account instead'}
          </ThemedText>
        </PressableScale>

        <View style={styles.legalRow}>
          <ThemedText type="small" style={{ color: theme.textSecondary, textAlign: 'center' }}>
            By continuing, you agree to our{' '}
            <ThemedText
              type="smallBold"
              style={{ color: theme.accent, textDecorationLine: 'underline' }}
              accessibilityRole="link"
              onPress={() => router.push('/legal/terms')}>
              Terms &amp; Conditions
            </ThemedText>{' '}
            and{' '}
            <ThemedText
              type="smallBold"
              style={{ color: theme.accent, textDecorationLine: 'underline' }}
              accessibilityRole="link"
              onPress={() => router.push('/legal/privacy')}>
              Privacy Policy
            </ThemedText>
            .
          </ThemedText>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  centered: { justifyContent: 'center', padding: Spacing.four, gap: Spacing.three },
  scroll: { padding: Spacing.four, gap: Spacing.three, paddingBottom: Spacing.six },
  heading: { marginBottom: Spacing.one },
  body: { lineHeight: 22 },
  notice: { padding: Spacing.three, borderRadius: Radius.md },
  appleSection: { gap: Spacing.three },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  dividerLine: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
  },
  field: { gap: Spacing.one },
  input: {
    minHeight: 50,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    fontFamily: Fonts.rounded,
    fontSize: 16,
  },
  button: {
    minHeight: 54,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.two,
  },
  buttonLabel: { fontFamily: Fonts.rounded, fontSize: 16 },
  forgotLink: { alignSelf: 'flex-end', minHeight: 36, justifyContent: 'center' },
  switch: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  legalRow: { paddingTop: Spacing.two, paddingHorizontal: Spacing.two },
});
