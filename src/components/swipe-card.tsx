import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { ProfilePhoto } from '@/components/profile-photo';
import { ThemedText } from '@/components/themed-text';
import { project } from '@/components/worklets';
import { Colors, Fonts, Radius, Spacing } from '@/constants/theme';
import type { Decision, Profile } from '@/types';

/** Fraction of screen width a projected horizontal swipe must pass to commit. */
const COMMIT_FRACTION = 0.26;
/** Vertical upward distance (px) required to trigger a Super Like flick. */
const SUPERLIKE_THRESHOLD = 135;
/** Calm, refined pivot tilt in degrees for an editorial glide feel. */
const MAX_TILT = 8.5;

export type SwipeCardHandle = {
  /** Plays the exit animation and then reports the decision, as a real swipe does. */
  swipe: (decision: Decision) => void;
};

type Props = {
  profile: Profile;
  /** Called once the card has left the screen. */
  onDecision: (profile: Profile, decision: Decision) => void;
  onOpenProfile: (profileId: string) => void;
  /** Live 0..1 drag progress shared with the stack behind for 120fps depth promotion. */
  dragProgress?: SharedValue<number>;
  /** Whether a like can commit right now; when false, the card snaps back and opens the paywall. */
  canLike?: boolean;
  onLikeBlocked?: () => void;
  colors: typeof Colors.light | typeof Colors.dark;
};

export const SwipeCard = forwardRef<SwipeCardHandle, Props>(function SwipeCard(
  { profile, onDecision, onOpenProfile, dragProgress, canLike = true, onLikeBlocked, colors },
  ref,
) {
  const { width, height } = useWindowDimensions();
  const reducedMotion = useReducedMotion();

  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const hasExited = useRef(false);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const opacityOverride = useSharedValue(1);
  const [photoIndex, setPhotoIndex] = useState(0);

  const photos =
    profile.photoUrls && profile.photoUrls.length > 0
      ? profile.photoUrls
      : profile.photoUrl
        ? [profile.photoUrl]
        : [];
  const activePhotoUrl = photos[photoIndex] ?? profile.photoUrl ?? null;

  useEffect(() => {
    setPhotoIndex(0);
  }, [profile.id]);

  function stepPhoto(delta: -1 | 1) {
    if (photos.length <= 1) {
      return;
    }
    setPhotoIndex((cur) => {
      const next = Math.max(0, Math.min(photos.length - 1, cur + delta));
      if (next !== cur) {
        Haptics.selectionAsync().catch(() => {});
      }
      return next;
    });
  }

  const commitDistance = width * COMMIT_FRACTION;

  function resetCardPosition(vx = 0, vy = 0) {
    x.set(withSpring(0, { duration: 340, dampingRatio: 0.84, velocity: vx }));
    y.set(withSpring(0, { duration: 340, dampingRatio: 0.84, velocity: vy }));
    if (dragProgress) {
      dragProgress.set(withSpring(0, { duration: 320, dampingRatio: 0.9 }));
    }
  }

  function runExit(decision: Decision, velocityX = 0) {
    if (decision !== 'pass' && !canLike) {
      resetCardPosition();
      onLikeBlocked?.();
      return;
    }

    if (hasExited.current) {
      return;
    }
    hasExited.current = true;

    const direction = decision === 'like' ? 1 : -1;
    const target = direction * width * 1.48;

    Haptics.impactAsync(
      decision === 'superlike'
        ? Haptics.ImpactFeedbackStyle.Medium
        : Haptics.ImpactFeedbackStyle.Light,
    ).catch(() => {});

    if (dragProgress) {
      dragProgress.set(withTiming(1, { duration: 220 }));
    }

    if (reducedMotion) {
      opacityOverride.set(
        withTiming(0, { duration: 160 }, (finished) => {
          'worklet';
          if (finished) {
            scheduleOnRN(onDecision, profile, decision);
          }
        }),
      );
      return;
    }

    const settle = { duration: 310, dampingRatio: 1, overshootClamping: true } as const;

    if (decision === 'superlike') {
      y.set(
        withSpring(-height * 1.15, { ...settle, velocity: -1250 }, (finished) => {
          'worklet';
          if (finished) {
            scheduleOnRN(onDecision, profile, decision);
          }
        }),
      );
      return;
    }

    x.set(
      withSpring(target, { ...settle, velocity: velocityX }, (finished) => {
        'worklet';
        if (finished) {
          scheduleOnRN(onDecision, profile, decision);
        }
      }),
    );
  }

  useImperativeHandle(ref, () => ({
    swipe: (decision: Decision) => runExit(decision),
  }));

  const pan = usePanGesture({
    activeOffsetX: [-10, 10],
    activeOffsetY: [-28, 28],
    onActivate: () => {
      'worklet';
      startX.set(x.get());
      startY.set(y.get());
    },
    onUpdate: (event) => {
      'worklet';
      const nextX = startX.get() + event.translationX;
      // Allow responsive upward drag for Super Like while gently damping downward pull.
      const yFactor = event.translationY < 0 ? 0.65 : 0.25;
      const nextY = startY.get() + event.translationY * yFactor;
      x.set(nextX);
      y.set(nextY);

      if (dragProgress) {
        const horiz = Math.min(1, Math.abs(nextX) / commitDistance);
        const vert = nextY < 0 ? Math.min(1, Math.abs(nextY) / SUPERLIKE_THRESHOLD) : 0;
        dragProgress.set(Math.max(horiz, vert));
      }
    },
    onDeactivate: (event) => {
      'worklet';
      if (event.canceled) {
        x.set(withSpring(0, { duration: 340, dampingRatio: 0.84 }));
        y.set(withSpring(0, { duration: 340, dampingRatio: 0.84 }));
        if (dragProgress) {
          dragProgress.set(withSpring(0, { duration: 320, dampingRatio: 0.9 }));
        }
        return;
      }

      const projectedX = x.get() + project(event.velocityX);
      const projectedY = y.get() + project(event.velocityY) * 0.55;

      if (projectedX > commitDistance) {
        scheduleOnRN(runExit, 'like', event.velocityX);
        return;
      }
      if (projectedX < -commitDistance) {
        scheduleOnRN(runExit, 'pass', event.velocityX);
        return;
      }
      if (projectedY < -SUPERLIKE_THRESHOLD && Math.abs(x.get()) < commitDistance * 0.8) {
        scheduleOnRN(runExit, 'superlike', 0);
        return;
      }

      x.set(withSpring(0, { duration: 340, dampingRatio: 0.84, velocity: event.velocityX }));
      y.set(withSpring(0, { duration: 340, dampingRatio: 0.84, velocity: event.velocityY }));
      if (dragProgress) {
        dragProgress.set(withSpring(0, { duration: 320, dampingRatio: 0.9 }));
      }
    },
  });

  const cardStyle = useAnimatedStyle(() => {
    const curX = x.get();
    const curY = y.get();
    const tilt = reducedMotion
      ? 0
      : interpolate(curX, [-width, 0, width], [-MAX_TILT, 0, MAX_TILT], Extrapolation.CLAMP);
    // Subtle downward arc on horizontal travel gives a weighted, tactile glide.
    const arcY = reducedMotion ? 0 : Math.abs(curX) * 0.045;

    return {
      opacity: opacityOverride.get(),
      transform: [
        { translateX: curX },
        { translateY: curY + arcY },
        { rotateZ: `${tilt}deg` },
      ],
    };
  });

  const likeOverlayStyle = useAnimatedStyle(() => {
    const p = interpolate(x.get(), [14, commitDistance], [0, 1], Extrapolation.CLAMP);
    return {
      opacity: p,
      transform: [{ scale: interpolate(p, [0, 1], [0.88, 1], Extrapolation.CLAMP) }],
    };
  });

  const passOverlayStyle = useAnimatedStyle(() => {
    const p = interpolate(x.get(), [-commitDistance, -14], [1, 0], Extrapolation.CLAMP);
    return {
      opacity: p,
      transform: [{ scale: interpolate(p, [0, 1], [0.88, 1], Extrapolation.CLAMP) }],
    };
  });

  const superOverlayStyle = useAnimatedStyle(() => {
    const isUp = Math.abs(x.get()) < commitDistance * 0.75;
    const p = isUp
      ? interpolate(y.get(), [-SUPERLIKE_THRESHOLD, -24], [1, 0], Extrapolation.CLAMP)
      : 0;
    return {
      opacity: p,
      transform: [{ scale: interpolate(p, [0, 1], [0.88, 1], Extrapolation.CLAMP) }],
    };
  });

  const likeWashStyle = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [0, commitDistance], [0, 0.22], Extrapolation.CLAMP),
  }));

  const passWashStyle = useAnimatedStyle(() => ({
    opacity: interpolate(x.get(), [-commitDistance, 0], [0.24, 0], Extrapolation.CLAMP),
  }));

  const prompt = profile.prompts[0];

  return (
    <GestureDetector gesture={pan}>
      <Animated.View
        style={[
          styles.card,
          {
            backgroundColor: colors.photoBackground,
            borderColor: colors.border,
          },
          cardStyle,
        ]}>
        {/* Full-bleed editorial portrait */}
        <View style={StyleSheet.absoluteFill}>
          <ProfilePhoto
            emoji={profile.emoji}
            photoUrl={activePhotoUrl}
            name={profile.name}
            size={120}
            style={[styles.fullPhoto, !activePhotoUrl && styles.emojiPortraitOffset]}
            background={colors.photoBackground}
          />
        </View>

        {/* Subtle left/right tap zones to flip through multi-photo galleries */}
        {photos.length > 1 ? (
          <View style={styles.photoTapLayer}>
            <Pressable
              onPress={() => stepPhoto(-1)}
              accessibilityRole="button"
              accessibilityLabel="Previous photo"
              style={styles.photoTapHalf}
            />
            <Pressable
              onPress={() => stepPhoto(1)}
              accessibilityRole="button"
              accessibilityLabel="Next photo"
              style={styles.photoTapHalf}
            />
          </View>
        ) : null}

        {/* Subtle directional ambient tint washes */}
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.likeWash, likeWashStyle]}
        />
        <Animated.View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, styles.passWash, passWashStyle]}
        />

        {/* Editorial vignette scrim for crisp white magazine typography */}
        <LinearGradient
          colors={[
            'rgba(18, 12, 9, 0.34)',
            'rgba(18, 12, 9, 0.04)',
            'rgba(18, 12, 9, 0.28)',
            'rgba(18, 12, 9, 0.86)',
            'rgba(15, 9, 7, 0.96)',
          ]}
          locations={[0, 0.22, 0.52, 0.8, 1]}
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />

        {/* Frosted story progress segments when the profile has 2+ photos */}
        {photos.length > 1 ? (
          <View style={styles.storyBarRow} pointerEvents="none">
            {photos.map((url, idx) => (
              <View
                key={`${url}-${idx}`}
                style={[
                  styles.storySegment,
                  {
                    backgroundColor:
                      idx === photoIndex ? '#FFFFFF' : 'rgba(255, 255, 255, 0.34)',
                  },
                ]}
              />
            ))}
          </View>
        ) : null}

        {/* Top floating frosted metadata pills */}
        <View style={[styles.topRow, photos.length > 1 && styles.topRowWithStory]} pointerEvents="none">
          <View style={styles.glassPill}>
            <Text style={styles.pillEmoji} allowFontScaling={false}>
              📍
            </Text>
            <ThemedText style={styles.glassPillText} numberOfLines={1}>
              {profile.proximity}
            </ThemedText>
          </View>

          {profile.verified ? (
            <View style={[styles.glassPill, styles.verifiedPill]}>
              <ThemedText style={styles.verifiedPillText}>✓ Verified</ThemedText>
            </View>
          ) : null}
        </View>

        {/* Classy frosted directional stamps */}
        <Animated.View
          style={[styles.stamp, styles.likeStamp, likeOverlayStyle]}
          pointerEvents="none">
          <ThemedText style={styles.likeStampText}>♥ LIKE</ThemedText>
        </Animated.View>

        <Animated.View
          style={[styles.stamp, styles.passStamp, passOverlayStyle]}
          pointerEvents="none">
          <ThemedText style={styles.passStampText}>✕ PASS</ThemedText>
        </Animated.View>

        <Animated.View
          style={[styles.stamp, styles.superStamp, superOverlayStyle]}
          pointerEvents="none">
          <ThemedText style={styles.superStampText}>✦ SUPER LIKE</ThemedText>
        </Animated.View>

        {/* Bottom editorial identity & prompt overlay */}
        <Pressable
          onPress={() => onOpenProfile(profile.id)}
          accessibilityRole="button"
          accessibilityLabel={`Open ${profile.name}'s full profile`}
          style={styles.editorialFooter}>
          <View style={styles.identityBlock}>
            <View style={styles.nameRow}>
              <ThemedText style={styles.name} numberOfLines={1}>
                {profile.name}
                <ThemedText style={styles.age}>, {profile.age}</ThemedText>
              </ThemedText>
            </View>

            {profile.jobTitle ? (
              <ThemedText style={styles.jobTitle} numberOfLines={1}>
                {profile.jobTitle}
                {profile.location ? ` · ${profile.location}` : ''}
              </ThemedText>
            ) : null}
          </View>

          {prompt ? (
            <View style={styles.promptGlass}>
              <ThemedText style={styles.promptQuestion} numberOfLines={1}>
                {prompt.question}
              </ThemedText>
              <ThemedText style={styles.promptAnswer} numberOfLines={2}>
                “{prompt.answer}”
              </ThemedText>
            </View>
          ) : profile.bio ? (
            <ThemedText style={styles.bio} numberOfLines={2}>
              {profile.bio}
            </ThemedText>
          ) : null}

          <View style={styles.bottomMetaRow}>
            <View style={styles.chips}>
              {profile.interests.slice(0, 3).map((interest) => (
                <View key={interest} style={styles.interestGlass}>
                  <ThemedText style={styles.interestText}>{interest}</ThemedText>
                </View>
              ))}
            </View>
            <ThemedText style={styles.moreCue}>Profile ›</ThemedText>
          </View>
        </Pressable>
      </Animated.View>
    </GestureDetector>
  );
});

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: 28,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    ...Platform.select({
      ios: {
        shadowColor: '#1B110C',
        shadowOpacity: 0.22,
        shadowRadius: 22,
        shadowOffset: { width: 0, height: 12 },
      },
      android: { elevation: 10 },
      default: {},
    }),
  },
  fullPhoto: {
    width: '100%',
    height: '100%',
  },
  emojiPortraitOffset: {
    paddingBottom: 150,
  },
  photoTapLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 185,
    flexDirection: 'row',
    zIndex: 2,
  },
  photoTapHalf: {
    flex: 1,
  },
  storyBarRow: {
    position: 'absolute',
    top: 10,
    left: Spacing.three,
    right: Spacing.three,
    flexDirection: 'row',
    gap: 5,
    zIndex: 3,
  },
  storySegment: {
    flex: 1,
    height: 3,
    borderRadius: Radius.pill,
  },
  topRowWithStory: {
    top: Spacing.three + 8,
  },
  likeWash: {
    backgroundColor: '#D1674A',
  },
  passWash: {
    backgroundColor: '#2B5B53',
  },
  topRow: {
    position: 'absolute',
    top: Spacing.three,
    left: Spacing.three,
    right: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    zIndex: 2,
  },
  glassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Radius.pill,
    backgroundColor: 'rgba(20, 13, 10, 0.52)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 245, 236, 0.26)',
    maxWidth: '64%',
  },
  pillEmoji: {
    fontSize: 12,
  },
  glassPillText: {
    fontFamily: Fonts.rounded,
    fontSize: 13,
    fontWeight: '600',
    color: '#FFF9F4',
  },
  verifiedPill: {
    backgroundColor: 'rgba(46, 125, 110, 0.82)',
    borderColor: 'rgba(218, 255, 246, 0.36)',
  },
  verifiedPillText: {
    fontFamily: Fonts.rounded,
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  stamp: {
    position: 'absolute',
    borderRadius: Radius.pill,
    paddingHorizontal: 18,
    paddingVertical: 8,
    borderWidth: 1.5,
    zIndex: 4,
  },
  likeStamp: {
    top: 66,
    left: Spacing.three,
    backgroundColor: 'rgba(209, 103, 74, 0.92)',
    borderColor: 'rgba(255, 245, 238, 0.72)',
    transform: [{ rotateZ: '-8deg' }],
  },
  likeStampText: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 1.6,
    color: '#FFFFFF',
  },
  passStamp: {
    top: 66,
    right: Spacing.three,
    backgroundColor: 'rgba(34, 48, 46, 0.90)',
    borderColor: 'rgba(220, 242, 238, 0.55)',
    transform: [{ rotateZ: '8deg' }],
  },
  passStampText: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 1.6,
    color: '#E6F4F1',
  },
  superStamp: {
    top: '38%',
    alignSelf: 'center',
    backgroundColor: 'rgba(212, 162, 68, 0.94)',
    borderColor: 'rgba(255, 250, 234, 0.8)',
  },
  superStampText: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    fontWeight: '800',
    letterSpacing: 1.8,
    color: '#1D1408',
  },
  editorialFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.five,
    paddingBottom: Spacing.four,
    gap: Spacing.two + 2,
    zIndex: 3,
  },
  identityBlock: {
    gap: 2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  name: {
    fontFamily: Fonts.serif,
    fontSize: 33,
    lineHeight: 38,
    fontWeight: '700',
    color: '#FFFFFF',
    letterSpacing: -0.3,
    flexShrink: 1,
  },
  age: {
    fontFamily: Fonts.rounded,
    fontSize: 27,
    lineHeight: 36,
    fontWeight: '500',
    color: 'rgba(255, 244, 236, 0.88)',
  },
  jobTitle: {
    fontFamily: Fonts.rounded,
    fontSize: 14,
    fontWeight: '600',
    color: 'rgba(255, 236, 222, 0.82)',
    letterSpacing: 0.2,
  },
  promptGlass: {
    borderRadius: Radius.lg,
    backgroundColor: 'rgba(255, 248, 242, 0.12)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 242, 232, 0.24)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 3,
  },
  promptQuestion: {
    fontFamily: Fonts.rounded,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: 'rgba(255, 214, 194, 0.92)',
  },
  promptAnswer: {
    fontFamily: Fonts.serif,
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500',
    color: '#FFFFFF',
  },
  bio: {
    fontFamily: Fonts.rounded,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '500',
    color: 'rgba(255, 246, 240, 0.9)',
  },
  bottomMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  interestGlass: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  interestText: {
    fontFamily: Fonts.rounded,
    fontSize: 12,
    fontWeight: '600',
    color: '#FFF7F2',
  },
  moreCue: {
    fontFamily: Fonts.rounded,
    fontSize: 13,
    fontWeight: '700',
    color: 'rgba(255, 222, 204, 0.92)',
  },
});
