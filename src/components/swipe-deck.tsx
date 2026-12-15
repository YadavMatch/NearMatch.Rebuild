import { useCallback, useEffect, useRef } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';

import { PressableScale } from '@/components/pressable-scale';
import { ProfilePhoto } from '@/components/profile-photo';
import { SwipeCard, type SwipeCardHandle } from '@/components/swipe-card';
import { Colors, Fonts, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Decision, Profile } from '@/types';

/** How many cards are rendered behind the top one. */
const VISIBLE_BEHIND = 2;

type Props = {
  /** Cards still to be decided on, top card first. */
  profiles: Profile[];
  onDecision: (profile: Profile, decision: Decision) => void;
  onOpenProfile: (profileId: string) => void;
  canLike?: boolean;
  onLikeBlocked?: () => void;
  canUndo?: boolean;
  onUndo?: () => void;
};

export function SwipeDeck({
  profiles,
  onDecision,
  onOpenProfile,
  canLike = true,
  onLikeBlocked,
  canUndo = false,
  onUndo,
}: Props) {
  const theme = useTheme();
  const topCard = useRef<SwipeCardHandle>(null);
  const dragProgress = useSharedValue(0);

  const top = profiles[0];
  const topId = top?.id;

  // Reset shared drag progress cleanly whenever the top card swaps.
  useEffect(() => {
    dragProgress.set(0);
  }, [topId, dragProgress]);

  const handleButton = useCallback((decision: Decision) => {
    topCard.current?.swipe(decision);
  }, []);

  // Second card smoothly rises & sharpens in real time as the top card drags away.
  const secondCardStyle = useAnimatedStyle(() => {
    const p = dragProgress.get();
    return {
      opacity: interpolate(p, [0, 1], [0.76, 1], Extrapolation.CLAMP),
      transform: [
        { scale: interpolate(p, [0, 1], [0.945, 1], Extrapolation.CLAMP) },
        { translateY: interpolate(p, [0, 1], [14, 0], Extrapolation.CLAMP) },
      ],
    };
  });

  const thirdCardStyle = useAnimatedStyle(() => {
    const p = dragProgress.get();
    return {
      opacity: interpolate(p, [0, 1], [0.42, 0.76], Extrapolation.CLAMP),
      transform: [
        { scale: interpolate(p, [0, 1], [0.895, 0.945], Extrapolation.CLAMP) },
        { translateY: interpolate(p, [0, 1], [26, 14], Extrapolation.CLAMP) },
      ],
    };
  });

  return (
    <View style={styles.container}>
      <View style={styles.deck}>
        {/* Rendered back-to-front so the top card is last in the stack. */}
        {profiles
          .slice(0, VISIBLE_BEHIND + 1)
          .map((profile, index) => ({ profile, index }))
          .reverse()
          .map(({ profile, index }) =>
            index === 0 ? (
              <View key={profile.id} style={StyleSheet.absoluteFill}>
                <SwipeCard
                  ref={topCard}
                  profile={profile}
                  onDecision={onDecision}
                  onOpenProfile={onOpenProfile}
                  dragProgress={dragProgress}
                  canLike={canLike}
                  onLikeBlocked={onLikeBlocked}
                  colors={theme as typeof Colors.light}
                />
              </View>
            ) : (
              <Animated.View
                key={profile.id}
                style={[
                  StyleSheet.absoluteFill,
                  styles.behind,
                  {
                    backgroundColor: theme.photoBackground,
                    borderColor: theme.border,
                  },
                  index === 1 ? secondCardStyle : thirdCardStyle,
                ]}
                pointerEvents="none"
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants">
                <ProfilePhoto
                  emoji={profile.emoji}
                  photoUrl={profile.photoUrl}
                  name={profile.name}
                  size={120}
                  background={theme.photoBackground}
                  style={styles.behindPhotoInner}
                />
              </Animated.View>
            ),
          )}
      </View>

      {/* Classy floating action dock — accessible for screen readers & 1-thumb use */}
      <View style={styles.actions}>
        <ActionButton
          glyph="↺"
          size={46}
          colour={theme.textSecondary}
          background={theme.backgroundElement}
          borderColor={theme.border}
          disabled={!canUndo || !onUndo}
          onPress={() => onUndo?.()}
          label="Rewind last profile"
        />

        <ActionButton
          glyph="✕"
          size={60}
          colour={theme.pass}
          background={theme.backgroundElement}
          borderColor={theme.border}
          disabled={!top}
          onPress={() => handleButton('pass')}
          label={top ? `Pass on ${top.name}` : 'Pass'}
        />

        <ActionButton
          glyph="✦"
          size={50}
          colour="#9A6B16"
          background="#FAF1DC"
          borderColor="#E6CE97"
          disabled={!top}
          onPress={() => handleButton('superlike')}
          label={top ? `Super like ${top.name}` : 'Super like'}
        />

        <ActionButton
          glyph="♥"
          size={64}
          colour={theme.onAccent}
          background={theme.accent}
          borderColor={theme.accent}
          elevatedAccent
          disabled={!top}
          onPress={() => handleButton('like')}
          label={top ? `Like ${top.name}` : 'Like'}
        />

        <ActionButton
          glyph="↗"
          size={46}
          colour={theme.textSecondary}
          background={theme.backgroundElement}
          borderColor={theme.border}
          disabled={!top}
          onPress={() => top && onOpenProfile(top.id)}
          label={top ? `View ${top.name}'s full profile` : 'View profile'}
        />
      </View>
    </View>
  );
}

function ActionButton({
  glyph,
  size,
  colour,
  background,
  borderColor,
  elevatedAccent = false,
  disabled,
  onPress,
  label,
}: {
  glyph: string;
  size: number;
  colour: string;
  background: string;
  borderColor: string;
  elevatedAccent?: boolean;
  disabled: boolean;
  onPress: () => void;
  label: string;
}) {
  return (
    <PressableScale
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      style={[
        styles.action,
        elevatedAccent ? styles.actionAccentShadow : styles.actionSoftShadow,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: background,
          borderColor,
          opacity: disabled ? 0.38 : 1,
        },
      ]}>
      <Text
        style={[styles.actionGlyph, { color: colour, fontSize: size * 0.39 }]}
        allowFontScaling={false}>
        {glyph}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    gap: Spacing.three,
  },
  deck: {
    flex: 1,
    marginBottom: 4,
  },
  behind: {
    borderRadius: 28,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  behindPhotoInner: {
    width: '100%',
    height: '100%',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.three,
    paddingVertical: 2,
  },
  action: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  actionSoftShadow: {
    ...Platform.select({
      ios: {
        shadowColor: '#2A1D15',
        shadowOpacity: 0.1,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
      },
      android: { elevation: 3 },
      default: {},
    }),
  },
  actionAccentShadow: {
    ...Platform.select({
      ios: {
        shadowColor: '#D1674A',
        shadowOpacity: 0.34,
        shadowRadius: 14,
        shadowOffset: { width: 0, height: 6 },
      },
      android: { elevation: 6 },
      default: {},
    }),
  },
  actionGlyph: {
    fontFamily: Fonts.rounded,
    fontWeight: '700',
  },
});
