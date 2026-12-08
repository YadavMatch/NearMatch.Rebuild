import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppHeader } from '@/components/app-header';
import { PressableScale } from '@/components/pressable-scale';
import { LocationPrompt } from '@/components/location-prompt';
import { ScreenLoading, EmptyState } from '@/components/screen-state';
import { SwipeDeck } from '@/components/swipe-deck';
import { ThemedText } from '@/components/themed-text';
import { Fonts, Spacing } from '@/constants/theme';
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
  fetchDiscoveryStatus,
  saveDiscoveryRadius,
} from '@/services';
import { useAuth } from '@/store/auth';
import { useDecisions } from '@/store/decisions';
import { type Decision, type Profile } from '@/types';

export default function DiscoverScreen() {
  const router = useRouter();
  const theme = useTheme();
  const { user } = useAuth();
  const currentOwnerId = user?.id ?? null;
  const { excludedIds, state, like, pass, canLike, likesRemaining } = useDecisions();
  const [deckState, setDeckState] = useState<
    { ownerId: string | null; profiles: Profile[] } | undefined
  >(undefined);
  const deck = deckState && deckState.ownerId === currentOwnerId ? deckState.profiles : undefined;
  // The range the member chose, and whether they have anywhere to look from.
  // `null` is "never chosen", which is not the same as a default — rows that
  // predate 0011 are left unset so nobody is handed a range they did not pick.
  const [radiusM, setRadiusM] = useState<number | null>(null);
  const [hasLocation, setHasLocation] = useState(true);
  const [widening, setWidening] = useState(false);
  // Bumped to refetch deliberately — after a location is set, the feed can
  // finally order by distance and every card gains a real label.
  const [reloadKey, setReloadKey] = useState(0);
  const statusRef = useRef<{ radiusM: number | null; hasLocation: boolean } | null>(null);

  // If the member updated their discovery radius or location in Settings and
  // navigated back to Discover, refresh the status and reload the deck.
  useFocusEffect(
    useCallback(() => {
      if (!state.hydrated) {
        return;
      }
      let cancelled = false;
      fetchDiscoveryStatus()
        .then((status) => {
          if (cancelled) {
            return;
          }
          const prev = statusRef.current;
          statusRef.current = status;
          setRadiusM(status.radiusM);
          setHasLocation(status.hasLocation);
          if (prev && (prev.radiusM !== status.radiusM || prev.hasLocation !== status.hasLocation)) {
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

  // Widening is never automatic. The offer appears, and the range changes
  // only once the member taps it — then the deck is thrown away and refetched,
  // because the server decides eligibility and the old deck was built under
  // the old range.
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

  // Load once storage has been read, so the deck is not built from an empty
  // exclusion list and then immediately rebuilt.
  useEffect(() => {
    if (!state.hydrated) {
      return;
    }
    let cancelled = false;
    const ownerId = currentOwnerId;

    fetchDiscoveryStatus()
      .then((status) => {
        if (!cancelled) {
          statusRef.current = status;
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
    // Keyed on hydration, auth user change, and an explicit reload: re-running
    // on every change to `excludedIds` would refetch and reshuffle the deck
    // after each swipe. Cards are removed locally in `handleDecision` instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.hydrated, currentOwnerId, reloadKey]);

  const handleDecision = useCallback(
    (profile: Profile, decision: Decision) => {
      // Passes are never capped — the limit exists to slow down likes, and
      // blocking passes would trap people on a card they do not want.
      if (decision !== 'pass' && !canLike) {
        router.push('/paywall');
        return;
      }

      // Drop the card first so the deck advances with the animation rather
      // than waiting on the network round trip.
      setDeckState((current) =>
        current && current.ownerId === currentOwnerId
          ? { ...current, profiles: current.profiles.filter((p) => p.id !== profile.id) }
          : current,
      );

      if (decision === 'pass') {
        pass(profile.id).catch(() => {});
        return;
      }

      like(profile.id)
        .then((conversationId) => {
          if (!conversationId) {
            return;
          }
          // A real screen rather than a system alert: this is the best
          // moment in the app, and `Alert` is also a no-op on web.
          router.push({
            pathname: '/match/[id]',
            params: { id: profile.id, conversationId },
          });
        })
        .catch((e: unknown) => {
          // The daily cap is enforced by a database trigger, so the server
          // can refuse a like the client thought was allowed. Swallowing it
          // made the card vanish and the like disappear with it.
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
    [like, pass, router, canLike, currentOwnerId],
  );

  const handleOpenProfile = useCallback(
    (profileId: string) => {
      router.push(`/profile/${profileId}`);
    },
    [router],
  );

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <AppHeader />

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
          // Never chosen a range. Not defaulted on their behalf: see 0011.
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
              body={`You have seen everyone within ${radiusLabel(radiusM ?? DISCOVERY_RADII_M[0])}. Looking further finds more people.`}
              action={{
                label: widening
                  ? 'Expanding…'
                  : `Expand to ${radiusLabel(nextRadiusUp(radiusM) as number)}`,
                onPress: () => widenTo(nextRadiusUp(radiusM) as number),
              }}
            />
          ) : (
            // Already at the widest preset: there is nothing left to offer.
            <EmptyState
              emoji="🌿"
              title="That is everyone for now"
              body={`You have seen everyone within ${radiusLabel(WIDEST_DISCOVERY_RADIUS_M)}, which is as far as ${'NearMatch'} looks. New people appear as they join.`}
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
    gap: Spacing.three,
  },
  quota: {
    fontFamily: Fonts.rounded,
    fontSize: 14,
    fontWeight: '600',
    marginTop: -Spacing.two,
  },
});
