/**
 * Gender identity, "Show me" preference, and Age Range discovery filters.
 *
 * Synced directly with `profiles.gender` and `profiles_private` (`interested_in`,
 * `min_age`, `max_age`) via migration 0019 so `discover_feed()` filters
 * candidates server-side.
 */

import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { PressableScale } from '@/components/pressable-scale';
import { ThemedText } from '@/components/themed-text';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fetchDiscoveryPreferences, saveDiscoveryPreferences } from '@/services';
import type { Gender, InterestedIn } from '@/types';

const GENDER_OPTIONS: { value: Gender; label: string }[] = [
  { value: 'woman', label: 'Woman' },
  { value: 'man', label: 'Man' },
  { value: 'nonbinary', label: 'Non-binary' },
];

const INTERESTED_OPTIONS: { value: InterestedIn; label: string }[] = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'women', label: 'Women' },
  { value: 'men', label: 'Men' },
  { value: 'nonbinary', label: 'Non-binary' },
];

const AGE_PRESETS: { label: string; min: number; max: number }[] = [
  { label: '18–25', min: 18, max: 25 },
  { label: '22–32', min: 22, max: 32 },
  { label: '25–40', min: 25, max: 40 },
  { label: '18–60', min: 18, max: 60 },
];

export function DiscoveryFiltersSection({ onChanged }: { onChanged?: () => void }) {
  const theme = useTheme();
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [gender, setGender] = useState<Gender | null>(null);
  const [interestedIn, setInterestedIn] = useState<InterestedIn>('everyone');
  const [minAge, setMinAge] = useState(18);
  const [maxAge, setMaxAge] = useState(60);

  useEffect(() => {
    let cancelled = false;
    fetchDiscoveryPreferences()
      .then((prefs) => {
        if (!cancelled) {
          setGender(prefs.gender);
          setInterestedIn(prefs.interestedIn);
          setMinAge(prefs.minAge);
          setMaxAge(prefs.maxAge);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function persist(patch: {
    gender?: Gender | null;
    interestedIn?: InterestedIn;
    minAge?: number;
    maxAge?: number;
  }) {
    setSaving(true);
    saveDiscoveryPreferences(patch)
      .then(() => {
        onChanged?.();
      })
      .catch(() => {})
      .finally(() => setSaving(false));
  }

  function selectGender(next: Gender) {
    if (saving || next === gender) {
      return;
    }
    setGender(next);
    persist({ gender: next });
  }

  function selectInterested(next: InterestedIn) {
    if (saving || next === interestedIn) {
      return;
    }
    setInterestedIn(next);
    persist({ interestedIn: next });
  }

  function updateAges(nextMin: number, nextMax: number) {
    const clampedMin = Math.max(18, Math.min(99, nextMin));
    const clampedMax = Math.max(clampedMin, Math.min(99, nextMax));
    setMinAge(clampedMin);
    setMaxAge(clampedMax);
    persist({ minAge: clampedMin, maxAge: clampedMax });
  }

  if (!loaded) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <View style={[styles.wrap, { borderTopColor: theme.border }]}>
      <View style={styles.group}>
        <ThemedText style={[styles.label, { color: theme.textSecondary }]}>I AM</ThemedText>
        <View style={styles.chips}>
          {GENDER_OPTIONS.map((opt) => {
            const selected = gender === opt.value;
            return (
              <PressableScale
                key={opt.value}
                onPress={() => selectGender(opt.value)}
                accessibilityRole="button"
                accessibilityLabel={`I am ${opt.label}`}
                accessibilityState={{ selected, disabled: saving }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: selected ? theme.accent : theme.background,
                    borderColor: selected ? theme.accent : theme.border,
                  },
                ]}>
                <ThemedText
                  type="smallBold"
                  style={[styles.chipText, { color: selected ? theme.onAccent : theme.text }]}>
                  {opt.label}
                </ThemedText>
              </PressableScale>
            );
          })}
        </View>
      </View>

      <View style={styles.group}>
        <ThemedText style={[styles.label, { color: theme.textSecondary }]}>SHOW ME</ThemedText>
        <View style={styles.chips}>
          {INTERESTED_OPTIONS.map((opt) => {
            const selected = interestedIn === opt.value;
            return (
              <PressableScale
                key={opt.value}
                onPress={() => selectInterested(opt.value)}
                accessibilityRole="button"
                accessibilityLabel={`Show me ${opt.label}`}
                accessibilityState={{ selected, disabled: saving }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: selected ? theme.accent : theme.background,
                    borderColor: selected ? theme.accent : theme.border,
                  },
                ]}>
                <ThemedText
                  type="smallBold"
                  style={[styles.chipText, { color: selected ? theme.onAccent : theme.text }]}>
                  {opt.label}
                </ThemedText>
              </PressableScale>
            );
          })}
        </View>
      </View>

      <View style={styles.group}>
        <View style={styles.ageHeader}>
          <ThemedText style={[styles.label, { color: theme.textSecondary }]}>AGE RANGE</ThemedText>
          <ThemedText style={[styles.ageReadout, { color: theme.accent }]}>
            {minAge} – {maxAge} years
          </ThemedText>
        </View>

        <View style={styles.stepperRow}>
          <View style={[styles.stepperCard, { borderColor: theme.border, backgroundColor: theme.background }]}>
            <ThemedText style={[styles.stepperCaption, { color: theme.textSecondary }]}>Min</ThemedText>
            <View style={styles.stepperControls}>
              <PressableScale
                onPress={() => updateAges(minAge - 1, maxAge)}
                disabled={saving || minAge <= 18}
                accessibilityRole="button"
                accessibilityLabel="Decrease minimum age"
                style={[styles.stepBtn, { borderColor: theme.border, opacity: minAge <= 18 ? 0.35 : 1 }]}>
                <ThemedText style={styles.stepGlyph}>−</ThemedText>
              </PressableScale>
              <ThemedText style={styles.stepVal}>{minAge}</ThemedText>
              <PressableScale
                onPress={() => updateAges(minAge + 1, maxAge)}
                disabled={saving || minAge >= maxAge}
                accessibilityRole="button"
                accessibilityLabel="Increase minimum age"
                style={[styles.stepBtn, { borderColor: theme.border, opacity: minAge >= maxAge ? 0.35 : 1 }]}>
                <ThemedText style={styles.stepGlyph}>+</ThemedText>
              </PressableScale>
            </View>
          </View>

          <View style={[styles.stepperCard, { borderColor: theme.border, backgroundColor: theme.background }]}>
            <ThemedText style={[styles.stepperCaption, { color: theme.textSecondary }]}>Max</ThemedText>
            <View style={styles.stepperControls}>
              <PressableScale
                onPress={() => updateAges(minAge, maxAge - 1)}
                disabled={saving || maxAge <= minAge}
                accessibilityRole="button"
                accessibilityLabel="Decrease maximum age"
                style={[styles.stepBtn, { borderColor: theme.border, opacity: maxAge <= minAge ? 0.35 : 1 }]}>
                <ThemedText style={styles.stepGlyph}>−</ThemedText>
              </PressableScale>
              <ThemedText style={styles.stepVal}>{maxAge}</ThemedText>
              <PressableScale
                onPress={() => updateAges(minAge, maxAge + 1)}
                disabled={saving || maxAge >= 99}
                accessibilityRole="button"
                accessibilityLabel="Increase maximum age"
                style={[styles.stepBtn, { borderColor: theme.border, opacity: maxAge >= 99 ? 0.35 : 1 }]}>
                <ThemedText style={styles.stepGlyph}>+</ThemedText>
              </PressableScale>
            </View>
          </View>
        </View>

        <View style={styles.chips}>
          {AGE_PRESETS.map((preset) => {
            const active = minAge === preset.min && maxAge === preset.max;
            return (
              <PressableScale
                key={preset.label}
                onPress={() => updateAges(preset.min, preset.max)}
                accessibilityRole="button"
                accessibilityLabel={`Age range ${preset.label}`}
                accessibilityState={{ selected: active, disabled: saving }}
                style={[
                  styles.presetChip,
                  {
                    backgroundColor: active ? theme.accentPale : 'transparent',
                    borderColor: active ? theme.accent : theme.border,
                  },
                ]}>
                <ThemedText
                  style={[
                    styles.presetText,
                    { color: active ? theme.accent : theme.textSecondary },
                  ]}>
                  {preset.label}
                </ThemedText>
              </PressableScale>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    gap: Spacing.three,
  },
  loading: { padding: Spacing.three, alignItems: 'center' },
  group: { gap: Spacing.two },
  label: {
    fontFamily: Fonts.rounded,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  chip: {
    minHeight: 40,
    paddingHorizontal: Spacing.three,
    borderRadius: Radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipText: {
    fontFamily: Fonts.rounded,
    fontSize: 14,
  },
  ageHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  ageReadout: {
    fontFamily: Fonts.rounded,
    fontSize: 15,
    fontWeight: '700',
  },
  stepperRow: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  stepperCard: {
    flex: 1,
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.two,
    alignItems: 'center',
    gap: Spacing.one,
  },
  stepperCaption: {
    fontFamily: Fonts.rounded,
    fontSize: 12,
    fontWeight: '600',
  },
  stepperControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: Radius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepGlyph: {
    fontFamily: Fonts.rounded,
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 20,
  },
  stepVal: {
    fontFamily: Fonts.rounded,
    fontSize: 17,
    fontWeight: '700',
    minWidth: 26,
    textAlign: 'center',
  },
  presetChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    borderWidth: 1,
  },
  presetText: {
    fontFamily: Fonts.rounded,
    fontSize: 12,
    fontWeight: '700',
  },
});
