import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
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

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fetchCurrentUser, needsProfileSetup } from '@/services';
import { useAuth } from '@/store/auth';
import { useDecisions } from '@/store/decisions';

export default function ResetPasswordScreen() {
  const theme = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, updatePassword } = useAuth();
  const { completeWelcome } = useDecisions();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const confirmRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  async function handleSave() {
    Keyboard.dismiss();
    if (!user) {
      setError('Your recovery session expired. Please request a new password reset link.');
      return;
    }
    if (password.length < 8) {
      setError('Passwords need at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    setError(null);
    const result = await updatePassword(password);
    setBusy(false);

    if (!result.ok) {
      setError(result.message);
      return;
    }

    setDone(true);
  }

  async function handleContinue() {
    await completeWelcome().catch(() => {});
    const me = await fetchCurrentUser().catch(() => null);
    if (!me || needsProfileSetup(me.name)) {
      router.replace('/profile-setup');
    } else {
      router.replace('/(tabs)');
    }
  }

  if (done) {
    return (
      <SafeAreaView
        edges={['bottom']}
        style={[styles.container, styles.centered, { backgroundColor: theme.background }]}>
        <ThemedText type="title" style={styles.heading}>
          Password updated
        </ThemedText>
        <ThemedText style={[styles.body, { color: theme.textSecondary }]}>
          Your new password is saved and you are signed in.
        </ThemedText>
        <PressableScale
          onPress={() => {
            handleContinue().catch(() => {});
          }}
          accessibilityRole="button"
          accessibilityLabel="Continue to NearMatch"
          style={[styles.button, { backgroundColor: theme.accent }]}>
          <ThemedText type="smallBold" style={[styles.buttonLabel, { color: theme.onAccent }]}>
            Continue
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
          Choose a new password
        </ThemedText>
        <ThemedText style={[styles.body, { color: theme.textSecondary }]}>
          Enter a new password of at least 8 characters for your account.
        </ThemedText>

        <View style={styles.field}>
          <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
            New password
          </ThemedText>
          <TextInput
            value={password}
            onChangeText={setPassword}
            editable={!busy}
            placeholder="At least 8 characters"
            placeholderTextColor={theme.textSecondary}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => confirmRef.current?.focus()}
            accessibilityLabel="New password"
            style={[
              styles.input,
              {
                backgroundColor: theme.backgroundElement,
                borderColor: theme.border,
                color: theme.text,
              },
            ]}
          />
        </View>

        <View style={styles.field}>
          <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
            Confirm new password
          </ThemedText>
          <TextInput
            ref={confirmRef}
            value={confirm}
            onChangeText={setConfirm}
            editable={!busy}
            placeholder="Repeat your new password"
            placeholderTextColor={theme.textSecondary}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="go"
            onSubmitEditing={() => {
              if (!busy) {
                handleSave().catch(() => {});
              }
            }}
            accessibilityLabel="Confirm new password"
            style={[
              styles.input,
              {
                backgroundColor: theme.backgroundElement,
                borderColor: theme.border,
                color: theme.text,
              },
            ]}
          />
        </View>

        {error ? (
          <ThemedText type="small" style={{ color: theme.danger }} accessibilityLiveRegion="polite">
            {error}
          </ThemedText>
        ) : null}

        <PressableScale
          onPress={() => {
            handleSave().catch(() => {});
          }}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Save new password"
          style={[styles.button, { backgroundColor: theme.accent, opacity: busy ? 0.5 : 1 }]}>
          {busy ? (
            <ActivityIndicator color={theme.onAccent} />
          ) : (
            <ThemedText type="smallBold" style={[styles.buttonLabel, { color: theme.onAccent }]}>
              Save new password
            </ThemedText>
          )}
        </PressableScale>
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
});
