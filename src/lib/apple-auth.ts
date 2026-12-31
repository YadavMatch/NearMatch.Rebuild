/**
 * Native iOS Sign in with Apple wrapper (`expo-apple-authentication`).
 *
 * Safe across all platforms:
 * - On Android and Web, `isAppleSignInAvailable()` resolves to `false` and no
 *   native Apple Authentication calls are made.
 * - On iOS 13+, uses Apple's native `AuthenticationServices` sheet and returns
 *   the signed `identityToken` JWT for `supabase.auth.signInWithIdToken` plus
 *   the user's `fullName` (which Apple only sends on initial authorization).
 */

import * as AppleAuthentication from 'expo-apple-authentication';
import { Platform } from 'react-native';

export type AppleCredentialOutcome =
  | {
      ok: true;
      identityToken: string;
      givenName: string | null;
      familyName: string | null;
      fullName: string | null;
    }
  | {
      ok: false;
      cancelled?: boolean;
      message: string;
    };

/** Resolves `true` only on iOS devices that support native Sign in with Apple. */
export async function isAppleSignInAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') {
    return false;
  }
  try {
    return await AppleAuthentication.isAvailableAsync();
  } catch {
    return false;
  }
}

/** Opens the native iOS Face ID / Touch ID Sign in with Apple sheet. */
export async function requestAppleCredential(): Promise<AppleCredentialOutcome> {
  if (Platform.OS !== 'ios') {
    return { ok: false, message: 'Sign in with Apple is only available on iOS.' };
  }

  try {
    const available = await AppleAuthentication.isAvailableAsync();
    if (!available) {
      return { ok: false, message: 'Sign in with Apple is not available on this device.' };
    }

    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });

    if (!credential.identityToken) {
      return {
        ok: false,
        message: 'Apple did not return an identity token. Please try again.',
      };
    }

    const given = credential.fullName?.givenName?.trim() || null;
    const middle = credential.fullName?.middleName?.trim() || null;
    const family = credential.fullName?.familyName?.trim() || null;
    const parts = [given, middle, family].filter((part): part is string => Boolean(part));
    const fullName = parts.length > 0 ? parts.join(' ') : null;

    return {
      ok: true,
      identityToken: credential.identityToken,
      givenName: given,
      familyName: family,
      fullName,
    };
  } catch (err: unknown) {
    const code = (err as { code?: string } | undefined)?.code;
    if (code === 'ERR_REQUEST_CANCELED') {
      return { ok: false, cancelled: true, message: '' };
    }
    return {
      ok: false,
      message: 'Could not complete Sign in with Apple. Please try again.',
    };
  }
}

/**
 * Subscribes to iOS credential revocation notifications (when the member stops
 * using Sign in with Apple for NearMatch in iOS Settings).
 */
export function subscribeAppleCredentialRevoked(onRevoked: () => void): () => void {
  if (Platform.OS !== 'ios') {
    return () => {};
  }
  try {
    const sub = AppleAuthentication.addRevokeListener(onRevoked);
    return () => {
      sub.remove();
    };
  } catch {
    return () => {};
  }
}
