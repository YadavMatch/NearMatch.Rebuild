import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';

import { InterestChip, VerifiedBadge } from '@/components/badges';
import { PressableScale } from '@/components/pressable-scale';
import { ProfilePhoto } from '@/components/profile-photo';
import { PromptCard } from '@/components/prompt-card';
import { EmptyState, ScreenLoading } from '@/components/screen-state';
import { ThemedText } from '@/components/themed-text';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fetchProfile } from '@/services';
import { useDecisions } from '@/store/decisions';
import type { Profile } from '@/types';

export default function ProfileDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <ProfileDetail key={id} id={id} />;
}

function ProfileDetail({ id }: { id: string }) {
  const router = useRouter();
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const { block, isBlocked } = useDecisions();
  const [profile, setProfile] = useState<Profile | undefined | null>(undefined);
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchProfile(id)
      .then((result) => {
        if (!cancelled) {
          setProfile(result ?? null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setProfile(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  if (profile === undefined) {
    return <ScreenLoading label="Loading profile" />;
  }

  if (profile === null) {
    return <EmptyState title="Profile unavailable" body="This person is no longer on the app." />;
  }

  const blocked = isBlocked(profile.id);
  const gallery =
    profile.photoUrls && profile.photoUrls.length > 0
      ? profile.photoUrls
      : profile.photoUrl
        ? [profile.photoUrl]
        : [];
  const heroWidth = Math.max(260, width - Spacing.three * 2);

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {gallery.length > 1 ? (
        <View style={styles.galleryWrap}>
          <FlatList
            data={gallery}
            keyExtractor={(url, idx) => `${url}-${idx}`}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => {
              const idx = Math.round(e.nativeEvent.contentOffset.x / heroWidth);
              setActivePhotoIndex(Math.max(0, Math.min(gallery.length - 1, idx)));
            }}
            renderItem={({ item }) => (
              <ProfilePhoto
                emoji={profile.emoji}
                photoUrl={item}
                name={profile.name}
                size={120}
                style={[styles.hero, { width: heroWidth }]}
              />
            )}
          />
          <View style={styles.galleryCounter} pointerEvents="none">
            <ThemedText style={styles.galleryCounterText}>
              {activePhotoIndex + 1} / {gallery.length}
            </ThemedText>
          </View>
        </View>
      ) : (
        <ProfilePhoto
          emoji={profile.emoji}
          photoUrl={profile.photoUrl}
          name={profile.name}
          size={120}
          style={styles.hero}
        />
      )}

      <View style={styles.header}>
        <View style={styles.nameRow}>
          <ThemedText type="subtitle" accessibilityRole="header">
            {profile.name}, {profile.age}
          </ThemedText>
          {profile.verified ? <VerifiedBadge /> : null}
        </View>
        <ThemedText type="small" themeColor="textSecondary">
          {[profile.jobTitle, profile.location, profile.proximity].filter(Boolean).join(' · ')}
        </ThemedText>
      </View>

      <ThemedText>{profile.bio}</ThemedText>

      <View style={styles.chips}>
        {profile.interests.map((interest) => (
          <InterestChip key={interest} label={interest} />
        ))}
      </View>

      {profile.prompts.map((prompt) => (
        <PromptCard key={prompt.id} prompt={prompt} />
      ))}

      <View style={styles.safety}>
        <PressableScale
          onPress={() =>
            router.push({
              pathname: '/report/[id]',
              params: { id: profile.id, context: 'profile' },
            })
          }
          accessibilityRole="button"
          accessibilityLabel={`Report ${profile.name}`}
          style={[styles.safetyButton, { borderColor: theme.border }]}>
          <ThemedText type="small" themeColor="textSecondary">
            Report this profile
          </ThemedText>
        </PressableScale>

        <PressableScale
          onPress={() => {
            block(profile.id)
              .then(() => router.back())
              .catch((e: unknown) => {
                Alert.alert(
                  'Could not block',
                  e instanceof Error ? e.message : 'Please check your connection and try again.',
                );
              });
          }}
          disabled={blocked}
          accessibilityRole="button"
          accessibilityLabel={blocked ? `${profile.name} is blocked` : `Block ${profile.name}`}
          style={[styles.safetyButton, { borderColor: theme.border }]}>
          <ThemedText type="small" style={{ color: blocked ? theme.textSecondary : theme.pass }}>
            {blocked ? 'Blocked' : 'Block'}
          </ThemedText>
        </PressableScale>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    paddingBottom: Spacing.six,
  },
  galleryWrap: {
    position: 'relative',
    borderRadius: Radius.card,
    overflow: 'hidden',
  },
  hero: {
    height: 360,
    borderRadius: Radius.card,
  },
  galleryCounter: {
    position: 'absolute',
    top: Spacing.two + 4,
    right: Spacing.two + 4,
    backgroundColor: 'rgba(20, 13, 10, 0.62)',
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  galleryCounterText: {
    fontFamily: Fonts.rounded,
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  header: {
    gap: Spacing.one,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.two,
  },
  safety: {
    gap: Spacing.two,
    marginTop: Spacing.four,
  },
  safetyButton: {
    minHeight: 48,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },
});
