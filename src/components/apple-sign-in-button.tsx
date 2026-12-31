/**
 * Apple HIG & Guideline 4.8-compliant native Sign in with Apple button.
 *
 * Uses `ASAuthorizationAppleIDButton` via `expo-apple-authentication` and
 * mounts only after `AppleAuthentication.isAvailableAsync()` resolves `true`,
 * avoiding development warnings and rendering nothing on Android/Web.
 */

import * as AppleAuthentication from 'expo-apple-authentication';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { isAppleSignInAvailable } from '@/lib/apple-auth';

type AppleSignInButtonProps = {
  onPress: () => void;
  disabled?: boolean;
  /** Visual contrast variant: 'white' for dark backgrounds, 'black' for light backgrounds. */
  variant?: 'white' | 'black';
  /** Button label verb ('continue', 'signin', or 'signup'). */
  intent?: 'continue' | 'signin' | 'signup';
};

export function AppleSignInButton({
  onPress,
  disabled = false,
  variant = 'black',
  intent = 'continue',
}: AppleSignInButtonProps) {
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    let cancelled = false;
    isAppleSignInAvailable()
      .then((ok) => {
        if (!cancelled) {
          setAvailable(ok);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!available) {
    return null;
  }

  const buttonType =
    intent === 'signup'
      ? AppleAuthentication.AppleAuthenticationButtonType.SIGN_UP
      : intent === 'signin'
        ? AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN
        : AppleAuthentication.AppleAuthenticationButtonType.CONTINUE;

  const buttonStyle =
    variant === 'white'
      ? AppleAuthentication.AppleAuthenticationButtonStyle.WHITE
      : AppleAuthentication.AppleAuthenticationButtonStyle.BLACK;

  return (
    <View
      pointerEvents={disabled ? 'none' : 'auto'}
      style={[styles.wrapper, disabled && styles.disabled]}>
      <AppleAuthentication.AppleAuthenticationButton
        buttonType={buttonType}
        buttonStyle={buttonStyle}
        cornerRadius={27}
        style={styles.nativeButton}
        onPress={onPress}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    alignSelf: 'stretch',
  },
  disabled: {
    opacity: 0.55,
  },
  nativeButton: {
    width: '100%',
    height: 54,
  },
});
