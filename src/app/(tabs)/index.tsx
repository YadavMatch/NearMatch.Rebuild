import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { LocationPrompt } from '@/components/location-prompt';
import { PressableScale } from '@/components/pressable-scale';
import { EmptyState, ScreenLoading } from '@/components/screen-state';
import { SwipeDeck } from '@/components/swipe-deck';
import { ThemedText } from '@/components/themed-text';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  DISCOVERY_RADII_M,
  RUNNING_LOW_THRESHOLD,
  WIDEST_DISCOVERY_RADIUS_M,
  nextRadiusUp,
  radiusLabel,
} from '@/lib/discovery';
import {
  fetchDeck,
  fetchDiscoveryPreferences,
  fetchDiscoveryStatus,
  fetchProfile,
  getProfileSync,
  saveDiscoveryRadius,
} from '@/services';
import { useAppConfig } from '@/store/app-config';
import { useAuth } from '@/store/auth';
import { useDecisions } from '@/store/decisions';
import { type Decision, type Profile } from '@/types';

export default function DiscoverScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { config } = useAppConfig();
  const { user } = useAuth();
  const currentOwnerId = user?.id ?? null;
  const { excludedIds, state, like, superLike, pass, undo, canUndo, canLike, likesRemaining } =
    useDecisions();
  const [deckState, setDeckState] = useState<
    { ownerId: string | null; profiles: Profile[] } | undefined
  >(undefined);
  const deck = deckState && deckState.ownerId === currentOwnerId ? deckState.profiles : undefined;
  const [radiusM, setRadiusM] = useState<number | null>(null);
  const [hasLocation, setHasLocation] = useState(true);
  const [widening, setWidening] = useState(false);
  const [dismissedBanner, setDismissedBanner] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const statusRef = useRef<{
    radiusM: number | null;
    hasLocation: boolean;
    prefKey: string;
  } | null>(null);

  // If the member updated their discovery radius, location, gender preference,
  // or age range in Settings and returned to Discover, refresh the deck.
  useFocusEffect(
    useCallback(() => {
      if (!state.hydrated) {
        return;
      }
      let cancelled = false;
      Promise.all([
        fetchDiscoveryStatus(),
        fetchDiscoveryPreferences().catch(() => null),
      ])
        .then(([status, prefs]) => {
          if (cancelled) {
            return;
          }
          const prefKey = prefs
            ? `${prefs.interestedIn}:${prefs.minAge}-${prefs.maxAge}`
            : 'default';
          const prev = statusRef.current;
          statusRef.current = { ...status, prefKey };
          setRadiusM(status.radiusM);
          setHasLocation(status.hasLocation);
          if (
            prev &&
            (prev.radiusM !== status.radiusM ||
              prev.hasLocation !== status.hasLocation ||
              prev.prefKey !== prefKey)
          ) {
            setDeckState(undefined);
            setReloadKey((n) => n + 1);
          }
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }, [state.hydrated]),
  );

  const widenTo = useCallback((next: number) => {
    setWidening(true);
    saveDiscoveryRadius(next)
      .then(() => {
        setRadiusM(next);
        setDeckState(undefined);
        setReloadKey((n) => n + 1);
      })
      .catch(() => {})
      .finally(() => setWidening(false));
  }, []);

  useEffect(() => {
    if (!state.hydrated) {
      return;
    }
    let cancelled = false;
    const ownerId = currentOwnerId;

    Promise.all([
      fetchDiscoveryStatus(),
      fetchDiscoveryPreferences().catch(() => null),
    ])
      .then(([status, prefs]) => {
        if (!cancelled) {
          const prefKey = prefs
            ? `${prefs.interestedIn}:${prefs.minAge}-${prefs.maxAge}`
            : 'default';
          statusRef.current = { ...status, prefKey };
          setRadiusM(status.radiusM);
          setHasLocation(status.hasLocation);
        }
      })
      .catch(() => {});

    fetchDeck(excludedIds)
      .then((profiles) => {
        if (!cancelled) {
          setDeckState({ ownerId, profiles });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDeckState({ ownerId, profiles: [] });
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.hydrated, currentOwnerId, reloadKey]);

  const handleDecision = useCallback(
    (profile: Profile, decision: Decision) => {
      if (decision !== 'pass' && !canLike) {
        router.push('/paywall');
        return;
      }

      setDeckState((current) =>
        current && current.ownerId === currentOwnerId
          ? { ...current, profiles: current.profiles.filter((p) => p.id !== profile.id) }
          : current,
      );

      if (decision === 'pass') {
        pass(profile.id).catch(() => {});
        return;
      }

      const action = decision === 'superlike' ? superLike(profile.id) : like(profile.id);
      action
        .then((conversationId) => {
          if (!conversationId) {
            return;
          }
          router.push({
            pathname: '/match/[id]',
            params: { id: profile.id, conversationId },
          });
        })
        .catch((e: unknown) => {
          setDeckState((current) =>
            current && current.ownerId === currentOwnerId
              ? { ...current, profiles: [profile, ...current.profiles] }
              : { ownerId: currentOwnerId, profiles: [profile] },
          );
          if (e instanceof Error && e.message === 'daily_like_limit_reached') {
            router.push('/paywall');
          }
        });
    },
    [like, superLike, pass, router, canLike, currentOwnerId],
  );

  const handleUndo = useCallback(() => {
    const restoredId = undo();
    if (!restoredId) {
      return;
    }
    const cached = getProfileSync(restoredId);
    if (cached) {
      setDeckState((current) =>
        current && current.ownerId === currentOwnerId
          ? {
              ...current,
              profiles: [cached, ...current.profiles.filter((p) => p.id !== cached.id)],
            }
          : { ownerId: currentOwnerId, profiles: [cached] },
      );
      return;
    }
    fetchProfile(restoredId)
      .then((profile) => {
        if (!profile) {
          return;
        }
        setDeckState((current) =>
          current && current.ownerId === currentOwnerId
            ? {
                ...current,
                profiles: [profile, ...current.profiles.filter((p) => p.id !== profile.id)],
              }
            : { ownerId: currentOwnerId, profiles: [profile] },
        );
      })
      .catch(() => {});
  }, [undo, currentOwnerId]);

  const handleOpenProfile = useCallback(
    (profileId: string) => {
      router.push(`/profile/${profileId}`);
    },
    [router],
  );

  const showBanner =
    config.announcementActive &&
    config.announcementBanner.length > 0 &&
    dismissedBanner !== config.announcementBanner;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <AppHeader />

        {showBanner ? (
          <View style={[styles.announcement, { backgroundColor: theme.accentPale }]}>
            <ThemedText style={[styles.announcementText, { color: theme.accent }]}>
              ✨ {config.announcementBanner}
            </ThemedText>
            <Pressable
              onPress={() => setDismissedBanner(config.announcementBanner)}
              accessibilityRole="button"
              accessibilityLabel="Dismiss announcement"
              hitSlop={8}>
              <ThemedText style={[styles.dismissText, { color: theme.accent }]}>✕</ThemedText>
            </Pressable>
          </View>
        ) : null}

        {likesRemaining !== null ? (
          <ThemedText style={[styles.quota, { color: theme.textSecondary }]}>
            {likesRemaining === 0
              ? 'No likes left today — they come back tomorrow'
              : `${likesRemaining} ${likesRemaining === 1 ? 'like' : 'likes'} left today`}
          </ThemedText>
        ) : null}

        <LocationPrompt
          onCaptured={() => {
            setDeckState(undefined);
            setReloadKey((n) => n + 1);
          }}
        />

        {!deck ? (
          <ScreenLoading label="Finding people near you" />
        ) : radiusM === null && hasLocation ? (
          <EmptyState
            emoji="🧭"
            title="Choose how far to look"
            body="Pick a range in Settings and we will start showing you people within it."
            action={{ label: 'Open Discovery settings', onPress: () => router.push('/settings') }}
          />
        ) : deck.length === 0 ? (
          !hasLocation ? (
            <EmptyState
              emoji="📍"
              title="Location needed for nearby discovery"
              body="Turn on location above or in Settings to see people within your chosen range."
              action={{ label: 'Open Settings', onPress: () => router.push('/settings') }}
            />
          ) : nextRadiusUp(radiusM) ? (
            <EmptyState
              emoji="🧭"
              title="That is everyone within your range"
              body={`You have seen everyone within ${radiusLabel(radiusM ?? DISCOVERY_RADII_M[0])}. Looking further or widening your age filter finds more people.`}
              action={{
                label: widening
                  ? 'Expanding…'
                  : `Expand to ${radiusLabel(nextRadiusUp(radiusM) as number)}`,
                onPress: () => widenTo(nextRadiusUp(radiusM) as number),
              }}
            />
          ) : (
            <EmptyState
              emoji="🌿"
              title="That is everyone for now"
              body={`You have seen everyone within ${radiusLabel(WIDEST_DISCOVERY_RADIUS_M)} matching your filters. Adjust filters in Settings or check back soon.`}
              action={{ label: 'Discovery filters', onPress: () => router.push('/settings') }}
            />
          )
        ) : (
          <>
            {deck.length <= RUNNING_LOW_THRESHOLD && nextRadiusUp(radiusM) ? (
              <PressableScale
                onPress={() => widenTo(nextRadiusUp(radiusM) as number)}
                disabled={widening}
                accessibilityRole="button"
                accessibilityLabel={`Expand your range to ${radiusLabel(nextRadiusUp(radiusM) as number)}`}
                style={[styles.widen, { backgroundColor: theme.backgroundElement }]}>
                <ThemedText type="smallBold" style={{ color: theme.accent }}>
                  {widening
                    ? 'Expanding…'
                    : `Running low — expand to ${radiusLabel(nextRadiusUp(radiusM) as number)}`}
                </ThemedText>
              </PressableScale>
            ) : null}
            <SwipeDeck
              profiles={deck}
              onDecision={handleDecision}
              onOpenProfile={handleOpenProfile}
              canLike={canLike}
              onLikeBlocked={() => router.push('/paywall')}
              canUndo={canUndo}
              onUndo={handleUndo}
            />
          </>
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  announcement: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + 2,
  },
  announcementText: {
    fontFamily: Fonts.rounded,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    flex: 1,
  },
  dismissText: {
    fontFamily: Fonts.rounded,
    fontSize: 14,
    fontWeight: '700',
  },
  widen: {
    minHeight: 44,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },
  safeArea: {
    flex: 1,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
    gap: Spacing.two + 2,
  },
  quota: {
    fontFamily: Fonts.rounded,
    fontSize: 13,
    fontWeight: '600',
    marginTop: -Spacing.one,
  },
});
