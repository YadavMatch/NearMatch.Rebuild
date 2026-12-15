import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { VerifiedBadge } from '@/components/badges';
import { PressableScale } from '@/components/pressable-scale';
import { ProfilePhoto } from '@/components/profile-photo';
import { EmptyState } from '@/components/screen-state';
import { ThemedText } from '@/components/themed-text';
import { APP_NAME } from '@/constants/app';
import { Fonts, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { fetchIncomingLikes, fetchProfile, getProfileSync } from '@/services';
import { useDecisions } from '@/store/decisions';
import type { IncomingLike } from '@/types';

type LikesSegment = 'incoming' | 'sent';

export default function LikesScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { state, like } = useDecisions();
  const [segment, setSegment] = useState<LikesSegment>('incoming');
  const [incoming, setIncoming] = useState<IncomingLike[]>([]);
  const [loadingIncoming, setLoadingIncoming] = useState(true);
  const [matchingId, setMatchingId] = useState<string | null>(null);
  const [, setHydratedVersion] = useState(0);

  // Hydrate incoming likes ("See Who Liked You") + any missing profiles you liked.
  useFocusEffect(
    useCallback(() => {
      if (!state.hydrated) {
        return;
      }
      let cancelled = false;

      setLoadingIncoming(true);
      fetchIncomingLikes()
        .then((rows) => {
          if (!cancelled) {
            setIncoming(rows.filter((r) => !state.blocked.includes(r.id)));
          }
        })
        .catch(() => {
          if (!cancelled) {
            setIncoming([]);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setLoadingIncoming(false);
          }
        });

      const missing = state.liked.filter(
        (id) => !state.blocked.includes(id) && !getProfileSync(id),
      );
      if (missing.length > 0) {
        Promise.all(missing.map((id) => fetchProfile(id).catch(() => undefined)))
          .then(() => {
            if (!cancelled) {
              setHydratedVersion((v) => v + 1);
            }
          })
          .catch(() => {});
      }

      return () => {
        cancelled = true;
      };
    }, [state.hydrated, state.liked, state.blocked]),
  );

  const sentLikes = state.liked
    .map((id) => getProfileSync(id))
    .filter((p) => p !== undefined)
    .filter((p) => !state.blocked.includes(p.id))
    .reverse();

  async function handleLikeBack(person: IncomingLike) {
    if (matchingId) {
      return;
    }
    setMatchingId(person.id);
    try {
      const conversationId = await like(person.id);
      setIncoming((prev) => prev.filter((item) => item.id !== person.id));
      if (conversationId) {
        router.push({
          pathname: '/match/[id]',
          params: { id: person.id, conversationId },
        });
      }
    } catch (e: unknown) {
      if (e instanceof Error && e.message === 'daily_like_limit_reached') {
        router.push('/paywall');
      }
    } finally {
      setMatchingId(null);
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ThemedText style={styles.title} accessibilityRole="header">
          Likes
        </ThemedText>

        <View
          style={[styles.segmentBar, { backgroundColor: theme.backgroundSelected }]}
          accessibilityRole="tablist">
          <Pressable
            onPress={() => setSegment('incoming')}
            accessibilityRole="tab"
            accessibilityState={{ selected: segment === 'incoming' }}
            style={[
              styles.segmentTab,
              segment === 'incoming' && { backgroundColor: theme.backgroundElement },
            ]}>
            <ThemedText
              style={[
                styles.segmentLabel,
                { color: segment === 'incoming' ? theme.accent : theme.textSecondary },
              ]}>
              Liked You{incoming.length > 0 ? ` (${incoming.length})` : ''}
            </ThemedText>
          </Pressable>

          <Pressable
            onPress={() => setSegment('sent')}
            accessibilityRole="tab"
            accessibilityState={{ selected: segment === 'sent' }}
            style={[
              styles.segmentTab,
              segment === 'sent' && { backgroundColor: theme.backgroundElement },
            ]}>
            <ThemedText
              style={[
                styles.segmentLabel,
                { color: segment === 'sent' ? theme.accent : theme.textSecondary },
              ]}>
              You Liked{sentLikes.length > 0 ? ` (${sentLikes.length})` : ''}
            </ThemedText>
          </Pressable>
        </View>

        {segment === 'incoming' ? (
          loadingIncoming ? (
            <View style={styles.loadingWrap}>
              <ActivityIndicator color={theme.accent} />
            </View>
          ) : incoming.length === 0 ? (
            <EmptyState
              emoji="✨"
              title="No new likes yet"
              body="When someone likes your profile in Discover, they will appear right here."
            />
          ) : (
            <>
              {!state.premium ? (
                <PressableScale
                  onPress={() => router.push('/(tabs)/premium')}
                  accessibilityRole="button"
                  accessibilityLabel={`Upgrade to ${APP_NAME} Premium to see who liked you`}
                  style={[styles.upsellBanner, { backgroundColor: theme.accentPale }]}>
                  <Text style={styles.upsellCrown} allowFontScaling={false}>
                    👑
                  </Text>
                  <View style={styles.upsellCopy}>
                    <ThemedText style={[styles.upsellTitle, { color: theme.accent }]}>
                      {incoming.length}{' '}
                      {incoming.length === 1 ? 'person likes' : 'people like'} you
                    </ThemedText>
                    <ThemedText style={[styles.upsellSub, { color: theme.text }]}>
                      Unlock {APP_NAME} Premium to reveal profiles &amp; match instantly.
                    </ThemedText>
                  </View>
                </PressableScale>
              ) : (
                <ThemedText style={[styles.subtitle, { color: theme.textSecondary }]}>
                  Tap a profile to view or like back for an instant match.
                </ThemedText>
              )}

              <FlatList
                data={incoming}
                keyExtractor={(item) => item.id}
                numColumns={2}
                columnWrapperStyle={styles.column}
                contentContainerStyle={styles.list}
                renderItem={({ item }) => {
                  const unlocked = state.premium || item.isUnlocked;
                  return (
                    <PressableScale
                      onPress={() =>
                        unlocked
                          ? router.push(`/profile/${item.id}`)
                          : router.push('/(tabs)/premium')
                      }
                      accessibilityRole="button"
                      accessibilityLabel={
                        unlocked
                          ? `${item.name}, ${item.age}. Open profile.`
                          : 'Locked admirer. Upgrade to Premium to reveal.'
                      }
                      style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
                      <View style={styles.cardPhotoWrap}>
                        <ProfilePhoto
                          emoji={item.emoji}
                          photoUrl={item.photoUrl}
                          name={item.name}
                          size={56}
                          style={styles.cardPhoto}
                        />
                        {!unlocked ? (
                          <View style={[StyleSheet.absoluteFill, styles.lockedScrim]}>
                            <View style={[styles.lockPill, { backgroundColor: theme.accent }]}>
                              <Text style={styles.lockGlyph} allowFontScaling={false}>
                                🔒
                              </Text>
                            </View>
                          </View>
                        ) : null}
                        {item.isSuperLike ? (
                          <View style={[styles.superBadge, { backgroundColor: theme.accent }]}>
                            <ThemedText style={[styles.superText, { color: theme.onAccent }]}>
                              ✦ Super
                            </ThemedText>
                          </View>
                        ) : null}
                      </View>

                      <View style={styles.cardText}>
                        <View style={styles.nameRow}>
                          <ThemedText style={styles.name} numberOfLines={1}>
                            {unlocked ? `${item.name}, ${item.age}` : `Admirer, ${item.age}`}
                          </ThemedText>
                          {unlocked && item.verified ? <VerifiedBadge size={16} /> : null}
                        </View>
                        <ThemedText style={[styles.proximity, { color: theme.textSecondary }]}>
                          {unlocked ? item.location : 'Tap to reveal'}
                        </ThemedText>

                        {unlocked ? (
                          <PressableScale
                            onPress={() => {
                              handleLikeBack(item).catch(() => {});
                            }}
                            disabled={matchingId === item.id}
                            accessibilityRole="button"
                            accessibilityLabel={`Like ${item.name} back`}
                            style={[styles.likeBackBtn, { backgroundColor: theme.accent }]}>
                            <ThemedText style={[styles.likeBackLabel, { color: theme.onAccent }]}>
                              {matchingId === item.id ? 'Matching…' : '♥ Like back'}
                            </ThemedText>
                          </PressableScale>
                        ) : null}
                      </View>
                    </PressableScale>
                  );
                }}
              />
            </>
          )
        ) : sentLikes.length === 0 ? (
          <EmptyState
            emoji="❤️"
            title="No likes sent yet"
            body="Profiles you like from Discover collect here."
          />
        ) : (
          <FlatList
            data={sentLikes}
            keyExtractor={(item) => item.id}
            numColumns={2}
            columnWrapperStyle={styles.column}
            contentContainerStyle={styles.list}
            renderItem={({ item }) => (
              <PressableScale
                onPress={() => router.push(`/profile/${item.id}`)}
                accessibilityRole="button"
                accessibilityLabel={`${item.name}, ${item.age}. Open profile.`}
                style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
                <ProfilePhoto
                  emoji={item.emoji}
                  photoUrl={item.photoUrl}
                  name={item.name}
                  size={56}
                  style={styles.cardPhoto}
                />
                <View style={styles.cardText}>
                  <View style={styles.nameRow}>
                    <ThemedText style={styles.name} numberOfLines={1}>
                      {item.name}, {item.age}
                    </ThemedText>
                    {item.verified ? <VerifiedBadge size={16} /> : null}
                  </View>
                  <ThemedText style={[styles.proximity, { color: theme.textSecondary }]}>
                    {item.proximity}
                  </ThemedText>
                </View>
              </PressableScale>
            )}
          />
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: {
    flex: 1,
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.two,
    gap: Spacing.two,
  },
  title: {
    fontFamily: Fonts.rounded,
    fontSize: 34,
    lineHeight: 42,
    fontWeight: '700',
    paddingTop: Spacing.two,
  },
  segmentBar: {
    flexDirection: 'row',
    borderRadius: Radius.pill,
    padding: 4,
    gap: 4,
  },
  segmentTab: {
    flex: 1,
    minHeight: 38,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.two,
  },
  segmentLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 14,
    fontWeight: '700',
  },
  subtitle: {
    fontFamily: Fonts.rounded,
    fontSize: 14,
    fontWeight: '600',
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  upsellBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radius.xl,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    gap: Spacing.two,
  },
  upsellCrown: {
    fontSize: 28,
    lineHeight: 34,
  },
  upsellCopy: {
    flex: 1,
    gap: 2,
  },
  upsellTitle: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    fontWeight: '700',
  },
  upsellSub: {
    fontFamily: Fonts.rounded,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  list: {
    gap: Spacing.two,
    paddingBottom: Spacing.four,
  },
  column: {
    gap: Spacing.two,
  },
  card: {
    flex: 1,
    borderRadius: Radius.xl,
    overflow: 'hidden',
    paddingBottom: Spacing.three,
  },
  cardPhotoWrap: {
    position: 'relative',
    height: 132,
    width: '100%',
    overflow: 'hidden',
  },
  cardPhoto: {
    height: 132,
    width: '100%',
  },
  lockedScrim: {
    backgroundColor: 'rgba(28, 22, 18, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockPill: {
    width: 42,
    height: 42,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockGlyph: {
    fontSize: 18,
  },
  superBadge: {
    position: 'absolute',
    top: Spacing.two,
    left: Spacing.two,
    borderRadius: Radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  superText: {
    fontFamily: Fonts.rounded,
    fontSize: 11,
    fontWeight: '700',
  },
  cardText: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    gap: 3,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.one + 2,
  },
  name: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    fontWeight: '700',
    flexShrink: 1,
  },
  proximity: {
    fontFamily: Fonts.rounded,
    fontSize: 13,
    fontWeight: '600',
  },
  likeBackBtn: {
    marginTop: Spacing.two,
    minHeight: 34,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.two,
  },
  likeBackLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 13,
    fontWeight: '700',
  },
});
