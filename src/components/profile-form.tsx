/**
 * The editable half of a profile, for both setting one up and changing it.
 *
 * One component rather than two screens, because a setup form and an edit
 * form that drift apart is how an app ends up with fields you can set once
 * and never correct.
 *
 * Age is not a field. It comes from the date of birth the age gate already
 * collected: asking twice invites two answers, and the one that gates access
 * should be the one shown on the card.
 */

import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressableScale } from '@/components/pressable-scale';
import { ProfilePhoto } from '@/components/profile-photo';
import { EmptyState } from '@/components/screen-state';
import { ThemedText } from '@/components/themed-text';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { ageFromStoredDate } from '@/lib/age';
import { choosePhoto } from '@/lib/photo';
import {
  PLACEHOLDER_NAME,
  addProfilePhoto,
  removeProfilePhotoAt,
  setPrimaryProfilePhoto,
  fetchCurrentUser,
  fetchPromptCatalogue,
  saveMyPrompts,
  updateMyProfile,
} from '@/services';
import { useAuth } from '@/store/auth';
import { useDecisions } from '@/store/decisions';

const EMOJI_CHOICES = ['🌸', '🍜', '🐕', '📚', '🎨', '🏃', '🎧', '🌙', '🌉', '🌿', '📷', '🎸'];

const INTEREST_CHOICES = [
  'Art', 'Astronomy', 'Baking', 'Birds', 'Books', 'Chess', 'Cinema', 'Climbing',
  'Coffee', 'Comedy', 'Cooking', 'Crosswords', 'Cycling', 'Dogs', 'Food',
  'Football', 'Gardening', 'History', 'Illustration', 'Music', 'Photography',
  'Plants', 'Quizzes', 'Records', 'Running', 'Swimming', 'Tea', 'Travel',
];

const MAX_INTERESTS = 5;
const MAX_PHOTOS = 6;
const PROMPT_SLOTS = 3;

export function ProfileForm({
  submitLabel,
  onSaved,
  header,
  footer,
  hasNavigationHeader = false,
}: {
  submitLabel: string;
  onSaved: () => void;
  /** Rendered inside the scroll view, so it scrolls away instead of clipping it. */
  header?: ReactNode;
  /** Rendered below the save button inside the same scroll view (avoids nested ScrollViews). */
  footer?: ReactNode;
  /** Set true when mounted inside a Stack screen with a visible navigation header. */
  hasNavigationHeader?: boolean;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { state } = useDecisions();

  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [serverAge, setServerAge] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [location, setLocation] = useState('');
  const [bio, setBio] = useState('');
  const [emoji, setEmoji] = useState(EMOJI_CHOICES[0]);
  const [interests, setInterests] = useState<string[]>([]);
  const [catalogue, setCatalogue] = useState<{ id: number; question: string }[]>([]);
  const [slots, setSlots] = useState<{ promptId: number | null; answer: string }[]>(
    Array.from({ length: PROMPT_SLOTS }, () => ({ promptId: null, answer: '' })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoUrl = photoUrls[0] ?? null;
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const age = useMemo(
    () => ageFromStoredDate(state.dateOfBirth) ?? serverAge,
    [state.dateOfBirth, serverAge],
  );

  useEffect(() => {
    let cancelled = false;

    Promise.all([fetchCurrentUser(), fetchPromptCatalogue().catch(() => [])])
      .then(([me, prompts]) => {
        if (cancelled) {
          return;
        }
        setLoadFailed(false);
        setServerAge(me.age);
        // The placeholder is not a name anyone chose, so start empty — unless
        // Sign in with Apple provided a first name on initial authorization.
        const metaGiven =
          typeof user?.user_metadata?.given_name === 'string'
            ? user.user_metadata.given_name.trim()
            : '';
        const metaFull =
          typeof user?.user_metadata?.full_name === 'string'
            ? user.user_metadata.full_name.trim().split(/\s+/)[0] ?? ''
            : '';
        const suggestedName = metaGiven || metaFull;
        setName(me.name === PLACEHOLDER_NAME ? suggestedName : me.name);
        setJobTitle(me.jobTitle);
        setLocation(me.location);
        setBio(me.bio);
        setInterests(me.interests.slice(0, MAX_INTERESTS));
        if (me.emoji) {
          setEmoji(me.emoji);
        }
        setPhotoUrls(
          me.photoUrls && me.photoUrls.length > 0
            ? me.photoUrls
            : me.photoUrl
              ? [me.photoUrl]
              : [],
        );
        setCatalogue(prompts);
        if (prompts.length > 0) {
          const existing = me.prompts ?? [];
          setSlots(
            Array.from({ length: PROMPT_SLOTS }, (_, i) => {
              const answered = existing[i];
              const matched = answered
                ? prompts.find((p) => p.question === answered.question)
                : undefined;
              return {
                promptId: matched?.id ?? prompts[i % prompts.length]?.id ?? null,
                answer: answered?.answer ?? '',
              };
            }),
          );
        }
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) {
          // Never render blank inputs when the existing profile failed to load,
          // otherwise saving would overwrite real data with empty strings.
          setLoadFailed(true);
          setLoaded(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey, user?.user_metadata?.full_name, user?.user_metadata?.given_name]);

  /** Uploads immediately into the member's 6-slot private gallery. */
  async function pickPhoto() {
    if (photoBusy || photoUrls.length >= MAX_PHOTOS) {
      return;
    }
    setPhotoBusy(true);
    setError(null);
    const choice = await choosePhoto();
    if (!mountedRef.current) {
      return;
    }
    if (!choice.ok) {
      setPhotoBusy(false);
      if (choice.reason !== 'cancelled') {
        setError(choice.message);
      }
      return;
    }
    try {
      const nextUrls = await addProfilePhoto(choice.base64, choice.mimeType);
      if (mountedRef.current) {
        setPhotoUrls(nextUrls);
      }
    } catch (e) {
      if (mountedRef.current) {
        setError(e instanceof Error ? e.message : 'The photo could not be uploaded.');
      }
    } finally {
      if (mountedRef.current) {
        setPhotoBusy(false);
      }
    }
  }

  async function dropPhotoAt(index: number) {
    setPhotoBusy(true);
    try {
      const nextUrls = await removeProfilePhotoAt(index);
      if (mountedRef.current) {
        setPhotoUrls(nextUrls);
      }
    } catch (e) {
      if (mountedRef.current) {
        setError(e instanceof Error ? e.message : 'The photo could not be removed.');
      }
    } finally {
      if (mountedRef.current) {
        setPhotoBusy(false);
      }
    }
  }

  async function promotePhotoAt(index: number) {
    setPhotoBusy(true);
    try {
      const nextUrls = await setPrimaryProfilePhoto(index);
      if (mountedRef.current) {
        setPhotoUrls(nextUrls);
      }
    } catch (e) {
      if (mountedRef.current) {
        setError(e instanceof Error ? e.message : 'Could not update main photo.');
      }
    } finally {
      if (mountedRef.current) {
        setPhotoBusy(false);
      }
    }
  }

  function managePhotoSlot(index: number) {
    if (photoBusy) {
      return;
    }
    const buttons: { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void }[] = [];
    if (index > 0) {
      buttons.push({
        text: 'Make main photo',
        onPress: () => {
          promotePhotoAt(index).catch(() => {});
        },
      });
    }
    buttons.push({
      text: 'Remove photo',
      style: 'destructive',
      onPress: () => {
        dropPhotoAt(index).catch(() => {});
      },
    });
    buttons.push({ text: 'Cancel', style: 'cancel' });

    Alert.alert(
      index === 0 ? 'Main photo' : `Photo ${index + 1}`,
      index === 0
        ? 'This is the first photo people see on your card.'
        : 'Promote this photo to your cover or remove it.',
      buttons,
    );
  }

  function toggleInterest(label: string) {
    setInterests((current) =>
      current.includes(label)
        ? current.filter((i) => i !== label)
        : current.length >= MAX_INTERESTS
          ? current
          : [...current, label],
    );
  }

  /** Moves a slot to the next question nobody else is using. */
  function cycleQuestion(index: number) {
    setSlots((current) => {
      const taken = new Set(current.map((s, i) => (i === index ? null : s.promptId)));
      const start = catalogue.findIndex((p) => p.id === current[index].promptId);
      for (let step = 1; step <= catalogue.length; step++) {
        const candidate = catalogue[(start + step + catalogue.length) % catalogue.length];
        if (candidate && !taken.has(candidate.id)) {
          return current.map((s, i) => (i === index ? { ...s, promptId: candidate.id } : s));
        }
      }
      return current;
    });
  }

  async function save() {
    Keyboard.dismiss();
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError('Your name is the one thing people see first.');
      return;
    }
    if (trimmed === PLACEHOLDER_NAME) {
      setError('That is the placeholder the app starts you with. Use your own name.');
      return;
    }
    if (age === null) {
      setError('Your date of birth is missing, so your age cannot be shown.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await updateMyProfile({
        name: trimmed,
        age,
        jobTitle: jobTitle.trim(),
        location: location.trim(),
        bio: bio.trim(),
        interests,
        emoji,
      });
      if (catalogue.length > 0) {
        await saveMyPrompts(
          slots
            .filter((s) => s.promptId !== null)
            .map((s) => ({ promptId: s.promptId as number, answer: s.answer })),
        );
      }
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save your profile.');
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={theme.accent} />
      </View>
    );
  }

  if (loadFailed) {
    return (
      <EmptyState
        emoji="⚠️"
        title="Could not load your profile"
        body="Check your connection and try again before editing."
        action={{
          label: 'Try again',
          onPress: () => {
            setLoaded(false);
            setLoadFailed(false);
            setReloadKey((k) => k + 1);
          },
        }}
      />
    );
  }

  const field = {
    backgroundColor: theme.backgroundElement,
    borderColor: theme.border,
    color: theme.text,
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: theme.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' && hasNavigationHeader ? insets.top + 44 : 0}>
      <ScrollView
        style={{ backgroundColor: theme.background }}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + Spacing.six }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag">
        {header}

      <Section title={`YOUR PHOTOS (${photoUrls.length}/${MAX_PHOTOS})`}>
        <View style={styles.photoGrid}>
          {Array.from({ length: MAX_PHOTOS }, (_, idx) => {
            const url = photoUrls[idx];
            if (url) {
              return (
                <PressableScale
                  key={`photo-${idx}`}
                  onPress={() => managePhotoSlot(idx)}
                  disabled={photoBusy}
                  accessibilityRole="button"
                  accessibilityLabel={idx === 0 ? 'Manage main photo' : `Manage photo ${idx + 1}`}
                  style={[styles.photoTile, { borderColor: idx === 0 ? theme.accent : theme.border }]}>
                  <ProfilePhoto emoji={emoji} photoUrl={url} name={name || '?'} size={44} style={styles.photoTileImage} />
                  {idx === 0 ? (
                    <View style={[styles.mainBadge, { backgroundColor: theme.accent }]}>
                      <ThemedText style={[styles.mainBadgeText, { color: theme.onAccent }]}>
                        Main
                      </ThemedText>
                    </View>
                  ) : null}
                </PressableScale>
              );
            }
            const isNextSlot = idx === photoUrls.length;
            return (
              <PressableScale
                key={`empty-${idx}`}
                onPress={() => {
                  pickPhoto().catch(() => {});
                }}
                disabled={photoBusy}
                accessibilityRole="button"
                accessibilityLabel={`Add photo ${idx + 1}`}
                style={[
                  styles.photoTile,
                  styles.photoTileEmpty,
                  {
                    backgroundColor: theme.backgroundElement,
                    borderColor: isNextSlot ? theme.accent : theme.border,
                    opacity: photoBusy ? 0.55 : 1,
                  },
                ]}>
                {photoBusy && isNextSlot ? (
                  <ActivityIndicator color={theme.accent} />
                ) : (
                  <>
                    <ThemedText style={[styles.addPlus, { color: isNextSlot ? theme.accent : theme.textSecondary }]}>
                      +
                    </ThemedText>
                    <ThemedText style={[styles.addCaption, { color: theme.textSecondary }]}>
                      {idx === 0 ? 'Main' : 'Add'}
                    </ThemedText>
                  </>
                )}
              </PressableScale>
            );
          })}
        </View>
        <ThemedText type="small" style={{ color: theme.textSecondary }}>
          Add up to {MAX_PHOTOS} photos. Tap any photo to set it as Main or remove it.
        </ThemedText>

        <View style={styles.emojiRow}>
          {EMOJI_CHOICES.map((choice) => (
            <PressableScale
              key={choice}
              onPress={() => setEmoji(choice)}
              accessibilityRole="button"
              accessibilityLabel={`Use ${choice} as your picture`}
              accessibilityState={{ selected: emoji === choice }}
              style={[
                styles.emoji,
                {
                  backgroundColor: emoji === choice ? theme.accentPale : theme.backgroundElement,
                  borderColor: emoji === choice ? theme.accent : theme.border,
                },
              ]}>
              <ThemedText style={styles.emojiGlyph}>{choice}</ThemedText>
            </PressableScale>
          ))}
        </View>
        <ThemedText type="small" style={{ color: theme.textSecondary }}>
          {photoUrl
            ? 'Your emoji shows anywhere the photo has not loaded.'
            : 'Without a photo, this emoji is what people see.'}
        </ThemedText>
      </Section>

      <Section title="ABOUT YOU">
        <Labelled label="Name">
          <TextInput
            value={name}
            onChangeText={(text) => {
              setName(text);
              setError(null);
            }}
            placeholder="Your first name"
            placeholderTextColor={theme.textSecondary}
            accessibilityLabel="Your name"
            maxLength={40}
            style={[styles.input, field]}
          />
        </Labelled>

        <Labelled label="Age">
          <View style={[styles.input, styles.readonly, { borderColor: theme.border }]}>
            <ThemedText style={{ color: theme.textSecondary }}>
              {age === null ? 'Not set' : `${age} — from the date of birth you gave`}
            </ThemedText>
          </View>
        </Labelled>

        <Labelled label="What you do">
          <TextInput
            value={jobTitle}
            onChangeText={setJobTitle}
            placeholder="Graphic designer"
            placeholderTextColor={theme.textSecondary}
            accessibilityLabel="What you do"
            style={[styles.input, field]}
          />
        </Labelled>

        <Labelled label="Neighbourhood">
          <TextInput
            value={location}
            onChangeText={setLocation}
            placeholder="Indiranagar"
            placeholderTextColor={theme.textSecondary}
            accessibilityLabel="Your neighbourhood"
            style={[styles.input, field]}
          />
          <ThemedText type="small" style={{ color: theme.textSecondary }}>
            Shown as written. Distance is worked out separately and only ever shown roughly.
          </ThemedText>
        </Labelled>

        <Labelled label="Bio">
          <TextInput
            value={bio}
            onChangeText={setBio}
            placeholder="What should someone know before they swipe?"
            placeholderTextColor={theme.textSecondary}
            multiline
            maxLength={500}
            accessibilityLabel="Your bio"
            style={[styles.input, styles.bio, field]}
          />
        </Labelled>
      </Section>

      <Section title={`INTERESTS — PICK UP TO ${MAX_INTERESTS}`}>
        <View style={styles.chips}>
          {INTEREST_CHOICES.map((choice) => {
            const on = interests.includes(choice);
            return (
              <PressableScale
                key={choice}
                onPress={() => toggleInterest(choice)}
                accessibilityRole="button"
                accessibilityLabel={choice}
                accessibilityState={{ selected: on }}
                style={[
                  styles.chip,
                  {
                    backgroundColor: on ? theme.accent : 'transparent',
                    borderColor: on ? theme.accent : theme.border,
                  },
                ]}>
                <ThemedText
                  type="small"
                  style={{ color: on ? theme.onAccent : theme.textSecondary }}>
                  {choice}
                </ThemedText>
              </PressableScale>
            );
          })}
        </View>
      </Section>

      {catalogue.length > 0 ? (
        <Section title="PROMPTS">
          {slots.map((slot, index) => {
            const question = catalogue.find((p) => p.id === slot.promptId)?.question ?? '';
            return (
              <View
                key={index}
                style={[styles.prompt, { backgroundColor: theme.backgroundElement, borderColor: theme.border }]}>
                <View style={styles.promptHead}>
                  <ThemedText type="smallBold" style={{ color: theme.accent, flex: 1 }}>
                    {question}
                  </ThemedText>
                  <PressableScale
                    onPress={() => cycleQuestion(index)}
                    accessibilityRole="button"
                    accessibilityLabel={`Change question ${index + 1}`}
                    style={styles.change}>
                    <ThemedText type="small" style={{ color: theme.textSecondary }}>
                      Change
                    </ThemedText>
                  </PressableScale>
                </View>
                <TextInput
                  value={slot.answer}
                  onChangeText={(text) =>
                    setSlots((c) => c.map((s, i) => (i === index ? { ...s, answer: text } : s)))
                  }
                  placeholder="Your answer"
                  placeholderTextColor={theme.textSecondary}
                  multiline
                  maxLength={240}
                  accessibilityLabel={`Answer for ${question}`}
                  style={[styles.input, styles.promptInput, field]}
                />
              </View>
            );
          })}
        </Section>
      ) : null}

      {error ? (
        <ThemedText type="small" style={{ color: theme.danger }} accessibilityLiveRegion="polite">
          {error}
        </ThemedText>
      ) : null}

      <PressableScale
        onPress={() => {
          save().catch(() => {});
        }}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={submitLabel}
        accessibilityState={{ disabled: busy }}
        style={[styles.save, { backgroundColor: theme.accent, opacity: busy ? 0.6 : 1 }]}>
        {busy ? (
          <ActivityIndicator color={theme.onAccent} />
        ) : (
          <ThemedText type="smallBold" style={{ color: theme.onAccent, fontFamily: Fonts.rounded, fontSize: 16 }}>
            {submitLabel}
          </ThemedText>
        )}
      </PressableScale>

      {footer}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.section}>
      <ThemedText style={[styles.sectionTitle, { color: theme.textSecondary }]}>{title}</ThemedText>
      {children}
    </View>
  );
}

function Labelled({ label, children }: { label: string; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={styles.labelled}>
      <ThemedText type="smallBold" style={{ color: theme.textSecondary }}>
        {label}
      </ThemedText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: Spacing.three, gap: Spacing.four, paddingBottom: Spacing.six },
  section: { gap: Spacing.two },
  sectionTitle: { fontFamily: Fonts.rounded, fontSize: 12, letterSpacing: 1, fontWeight: '700' },
  labelled: { gap: Spacing.one },
  input: {
    minHeight: 48,
    borderRadius: Radius.md,
    borderWidth: 1,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    fontFamily: Fonts.rounded,
    fontSize: 16,
  },
  readonly: { justifyContent: 'center' },
  bio: { minHeight: 110, textAlignVertical: 'top' },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  photoTile: {
    width: '31%',
    aspectRatio: 0.78,
    borderRadius: Radius.lg,
    borderWidth: 1.5,
    overflow: 'hidden',
    position: 'relative',
  },
  photoTileImage: {
    width: '100%',
    height: '100%',
  },
  photoTileEmpty: {
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  addPlus: {
    fontFamily: Fonts.rounded,
    fontSize: 28,
    lineHeight: 30,
    fontWeight: '600',
  },
  addCaption: {
    fontFamily: Fonts.rounded,
    fontSize: 12,
    fontWeight: '600',
  },
  mainBadge: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    borderRadius: Radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  mainBadgeText: {
    fontFamily: Fonts.rounded,
    fontSize: 10,
    fontWeight: '700',
  },
  emojiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  emoji: {
    width: 52,
    height: 52,
    borderRadius: Radius.md,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiGlyph: { fontSize: 26, lineHeight: 32 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chip: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.pill,
    borderWidth: 1,
    minHeight: 36,
    justifyContent: 'center',
  },
  prompt: { borderRadius: Radius.md, borderWidth: 1, padding: Spacing.two, gap: Spacing.one },
  promptHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  change: { minHeight: 36, paddingHorizontal: Spacing.two, justifyContent: 'center' },
  promptInput: { minHeight: 70, textAlignVertical: 'top' },
  save: {
    minHeight: 54,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
