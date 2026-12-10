import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  InputAccessoryView,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { APP_NAME } from '@/constants/app';
import { BRAND_GRADIENT, Fonts, Radius, Spacing } from '@/constants/theme';
import { ageOn } from '@/lib/age';
import { useDecisions } from '@/store/decisions';

/**
 * Minimum age. Not configurable on purpose — it is a legal floor, not a
 * setting, and the store listing states it.
 */
const MIN_AGE = 18;
const KEYBOARD_ACCESSORY_ID = 'age-gate-number-pad-done';

/**
 * Age declaration, shown once before anything else.
 *
 * A date of birth rather than a yes/no checkbox: a checkbox records that
 * someone tapped a button, a date records what they actually claimed, which
 * is the thing worth keeping. The confirmation is timestamped in the store.
 *
 * This is a declaration, not verification. It cannot stop a determined
 * person who lies, and it is not meant to — it is the baseline every app
 * store requires before an 18+ product, and the audit trail if a report is
 * ever made.
 */
export default function AgeGateScreen() {
  const router = useRouter();
  const { state, confirmAge, blockUnderage } = useDecisions();

  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [consented, setConsented] = useState(false);
  const [error, setError] = useState<string | null>(null);

  type InputRef = React.ComponentRef<typeof TextInput>;
  const monthRef = useRef<InputRef>(null);
  const yearRef = useRef<InputRef>(null);

  const parsed = useMemo(() => parseDate(day, month, year), [day, month, year]);
  const complete = day.length > 0 && month.length > 0 && year.length === 4;
  const canContinue = complete && consented;

  // Navigate only after DecisionsContext commits the updated state, so
  // WelcomeScreen never reads a stale null `ageConfirmedAt` and redirects back.
  useEffect(() => {
    if (!state.hydrated) {
      return;
    }
    if (state.underageBlockedAt) {
      router.replace('/underage');
    } else if (state.ageConfirmedAt) {
      router.replace('/welcome');
    }
  }, [state.hydrated, state.ageConfirmedAt, state.underageBlockedAt, router]);

  async function submit() {
    Keyboard.dismiss();
    if (!parsed) {
      setError('That date does not look right. Check the day, month and year.');
      return;
    }
    if (parsed > new Date()) {
      setError('That date is in the future.');
      return;
    }

    const age = ageOn(parsed, new Date());
    if (age < MIN_AGE) {
      await blockUnderage().catch(() => {});
      return;
    }

    if (!consented) {
      setError('Please acknowledge and consent that you are 18 or older to continue.');
      return;
    }

    await confirmAge(parsed).catch(() => {});
  }

  return (
    <View style={styles.container}>
      <LinearGradient
        colors={BRAND_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.6, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            automaticallyAdjustKeyboardInsets>
            <View style={styles.content}>
              <View style={styles.badge}>
                <ThemedText style={styles.badgeLabel}>
                  {MIN_AGE}+ ADULTS ONLY · CONSENT REQUIRED
                </ThemedText>
              </View>

              <ThemedText style={styles.title} accessibilityRole="header">
                Confirm your age &amp; consent
              </ThemedText>
              <ThemedText style={styles.body}>
                You must be {MIN_AGE} or older to join {APP_NAME}. Enter your date of birth and
                confirm consent before creating an account or signing in — your exact date of birth
                is never shown to anyone else.
              </ThemedText>

              <View style={styles.fields}>
                <Field
                  label="Day"
                  value={day}
                  onChange={(v) => {
                    setDay(v);
                    setError(null);
                    if (v.length === 2) {
                      monthRef.current?.focus();
                    }
                  }}
                  maxLength={2}
                  placeholder="DD"
                />
                <Field
                  ref={monthRef}
                  label="Month"
                  value={month}
                  onChange={(v) => {
                    setMonth(v);
                    setError(null);
                    if (v.length === 2) {
                      yearRef.current?.focus();
                    }
                  }}
                  maxLength={2}
                  placeholder="MM"
                />
                <Field
                  ref={yearRef}
                  label="Year"
                  value={year}
                  onChange={(v) => {
                    setYear(v);
                    setError(null);
                    if (v.length === 4) {
                      Keyboard.dismiss();
                    }
                  }}
                  maxLength={4}
                  placeholder="YYYY"
                  wide
                />
              </View>

              <View style={[styles.consentCard, consented && styles.consentCardChecked]}>
                <Pressable
                  onPress={() => {
                    Keyboard.dismiss();
                    setConsented((prev) => !prev);
                    setError(null);
                  }}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: consented }}
                  aria-checked={consented}
                  accessibilityLabel={`Acknowledge and consent that I am ${MIN_AGE} or older`}
                  style={styles.consentRow}>
                  <View style={[styles.checkbox, consented && styles.checkboxChecked]}>
                    {consented ? <ThemedText style={styles.checkmark}>✓</ThemedText> : null}
                  </View>
                  <ThemedText style={styles.consentText}>
                    I acknowledge and consent that I am at least {MIN_AGE} years old, agree to the
                    Terms &amp; Conditions and Privacy Policy, and consent to {APP_NAME} recording
                    my age confirmation.
                  </ThemedText>
                </Pressable>
                <View style={styles.consentLinksRow}>
                  <Pressable
                    onPress={() => router.push('/legal/terms')}
                    accessibilityRole="link"
                    hitSlop={8}>
                    <ThemedText style={styles.consentLink}>Terms &amp; Conditions</ThemedText>
                  </Pressable>
                  <ThemedText style={styles.consentLinkSep}>·</ThemedText>
                  <Pressable
                    onPress={() => router.push('/legal/privacy')}
                    accessibilityRole="link"
                    hitSlop={8}>
                    <ThemedText style={styles.consentLink}>Privacy Policy</ThemedText>
                  </Pressable>
                </View>
              </View>

              {error ? (
                <ThemedText style={styles.error} accessibilityLiveRegion="polite">
                  {error}
                </ThemedText>
              ) : null}

              <View style={styles.actions}>
                <PressableScale
                  onPress={submit}
                  disabled={!canContinue}
                  accessibilityRole="button"
                  accessibilityLabel={`Confirm ${MIN_AGE}+ consent and continue to sign in`}
                  accessibilityState={{ disabled: !canContinue }}
                  style={[styles.button, { opacity: canContinue ? 1 : 0.5 }]}>
                  <ThemedText style={styles.buttonLabel}>
                    Confirm {MIN_AGE}+ &amp; continue
                  </ThemedText>
                </PressableScale>

                <ThemedText style={styles.legal}>
                  Next: sign up or log in. Confirming records the date and time of your{' '}
                  {MIN_AGE}+ consent.
                </ThemedText>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>

      {Platform.OS === 'ios' ? (
        <InputAccessoryView nativeID={KEYBOARD_ACCESSORY_ID}>
          <View style={styles.accessoryBar}>
            <Pressable
              onPress={() => Keyboard.dismiss()}
              accessibilityRole="button"
              accessibilityLabel="Done"
              hitSlop={12}
              style={styles.accessoryButton}>
              <ThemedText style={styles.accessoryLabel}>Done</ThemedText>
            </Pressable>
          </View>
        </InputAccessoryView>
      ) : null}
    </View>
  );
}

function Field({
  ref,
  label,
  value,
  onChange,
  maxLength,
  placeholder,
  wide,
}: {
  ref?: React.Ref<React.ComponentRef<typeof TextInput>>;
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  placeholder: string;
  wide?: boolean;
}) {
  return (
    <View style={[styles.field, wide && styles.fieldWide]}>
      <ThemedText style={styles.fieldLabel}>{label}</ThemedText>
      <TextInput
        ref={ref}
        value={value}
        // Strips anything that is not a digit, so paste and some keyboards
        // cannot get a letter into a date field.
        onChangeText={(v) => onChange(v.replace(/[^0-9]/g, ''))}
        keyboardType="number-pad"
        inputMode="numeric"
        inputAccessoryViewID={Platform.OS === 'ios' ? KEYBOARD_ACCESSORY_ID : undefined}
        maxLength={maxLength}
        placeholder={placeholder}
        placeholderTextColor="rgba(255,255,255,0.45)"
        accessibilityLabel={label}
        style={styles.input}
      />
    </View>
  );
}

/** Parses a day/month/year entry, rejecting dates that do not exist. */
function parseDate(day: string, month: string, year: string): Date | null {
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  if (!d || !m || !y || year.length !== 4 || y <= 1900) {
    return null;
  }
  if (m < 1 || m > 12 || d < 1 || d > 31) {
    return null;
  }
  const date = new Date(y, m - 1, d);
  // Rejects 31 February and friends: JS rolls those over to the next month.
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    return null;
  }
  return date;
}

/** Whole years between two dates, counting the birthday correctly. */
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#241611' },
  flex: { flex: 1 },
  safeArea: {
    flex: 1,
    paddingHorizontal: Spacing.four,
    paddingBottom: Spacing.four,
  },
  scroll: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: Spacing.four,
  },
  content: {
    gap: Spacing.three,
  },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: Spacing.two,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  badgeLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: '#FFFFFF',
  },
  consentCard: {
    gap: Spacing.two,
    padding: Spacing.three,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.3)',
    backgroundColor: 'rgba(0,0,0,0.22)',
  },
  consentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
  },
  consentCardChecked: {
    borderColor: '#FFFFFF',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  checkboxChecked: {
    backgroundColor: '#FFFFFF',
    borderColor: '#FFFFFF',
  },
  checkmark: {
    fontFamily: Fonts.rounded,
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 18,
    color: '#D1674A',
  },
  consentText: {
    flex: 1,
    fontFamily: Fonts.rounded,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.92)',
  },
  consentLinksRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingLeft: 32,
  },
  consentLinkSep: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 14,
  },
  consentLink: {
    fontFamily: Fonts.rounded,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    color: '#FFFFFF',
    textDecorationLine: 'underline',
  },
  title: {
    fontFamily: Fonts.rounded,
    fontSize: 30,
    lineHeight: 38,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  body: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    lineHeight: 23,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.85)',
  },
  fields: {
    flexDirection: 'row',
    gap: Spacing.two,
    marginTop: Spacing.two,
  },
  field: { flex: 1, gap: Spacing.one },
  fieldWide: { flex: 1.6 },
  fieldLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 13,
    fontWeight: '700',
    color: 'rgba(255,255,255,0.7)',
  },
  input: {
    minHeight: 56,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.35)',
    backgroundColor: 'rgba(0,0,0,0.2)',
    paddingHorizontal: Spacing.three,
    fontFamily: Fonts.rounded,
    fontSize: 20,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  error: {
    fontFamily: Fonts.rounded,
    fontSize: 15,
    fontWeight: '600',
    color: '#FFD9D0',
  },
  actions: { gap: Spacing.two, marginTop: Spacing.three },
  accessoryBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    backgroundColor: '#2B1B15',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  accessoryButton: {
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
  },
  accessoryLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  button: {
    minHeight: 54,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  buttonLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 17,
    fontWeight: '700',
    color: '#D1674A',
  },
  legal: {
    fontFamily: Fonts.rounded,
    fontSize: 14,
    fontWeight: '500',
    color: 'rgba(255,255,255,0.7)',
    textAlign: 'center',
  },
});
