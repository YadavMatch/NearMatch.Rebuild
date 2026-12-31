/**
 * Who is signed in.
 *
 * Wraps Supabase auth so the rest of the app never imports the client
 * directly. When Supabase is not configured the provider reports a settled,
 * signed-out state rather than throwing, so the app still runs on seed data.
 */

import type { Session, User } from '@supabase/supabase-js';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { requestAppleCredential, subscribeAppleCredentialRevoked } from '@/lib/apple-auth';
import { configurePurchases, logoutPurchases } from '@/lib/purchases';
import { unregisterPush } from '@/lib/push';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { setCurrentUserId } from '@/services/supabase-service';

type AuthResult =
  | { ok: true; needsEmailConfirmation?: boolean }
  | { ok: false; cancelled?: boolean; message: string };

type AuthValue = {
  /** Null until `ready`, and null afterwards when nobody is signed in. */
  session: Session | null;
  user: User | null;
  /** False until the stored session has been read. */
  ready: boolean;
  /** False when there is no backend configured; the app runs on seed data. */
  enabled: boolean;
  signUp: (email: string, password: string) => Promise<AuthResult>;
  signIn: (email: string, password: string) => Promise<AuthResult>;
  signInWithApple: () => Promise<AuthResult>;
  resetPassword: (email: string) => Promise<AuthResult>;
  updatePassword: (newPassword: string) => Promise<AuthResult>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(!isSupabaseConfigured);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      return;
    }

    let cancelled = false;
    const client = supabase();

    // The stored session is read once; onAuthStateChange then keeps this in
    // step with token refreshes and sign-outs from anywhere in the app.
    client.auth
      .getSession()
      .then(({ data }) => {
        if (!cancelled) {
          setSession(data.session);
          setCurrentUserId(data.session?.user.id ?? null);
          if (data.session?.user.id) {
            configurePurchases(data.session.user.id).catch(() => {});
          }
          setReady(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setReady(true);
        }
      });

    const { data: subscription } = client.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      // The data layer picks its implementation from this, so it has to be
      // updated before any screen re-renders and refetches.
      setCurrentUserId(next?.user.id ?? null);
      if (next?.user.id) {
        configurePurchases(next.user.id).catch(() => {});
      }
    });

    return () => {
      cancelled = true;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const signUp = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    if (!isSupabaseConfigured) {
      return { ok: false, message: 'No backend is configured yet.' };
    }
    const { data, error } = await supabase().auth.signUp({ email, password });
    if (error) {
      return { ok: false, message: error.message };
    }
    // With email confirmation on, sign-up succeeds but returns no session.
    // Saying so beats a screen that looks like it worked and then does not.
    return { ok: true, needsEmailConfirmation: !data.session };
  }, []);

  const signIn = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    if (!isSupabaseConfigured) {
      return { ok: false, message: 'No backend is configured yet.' };
    }
    const { error } = await supabase().auth.signInWithPassword({ email, password });
    return error ? { ok: false, message: error.message } : { ok: true };
  }, []);

  const signInWithApple = useCallback(async (): Promise<AuthResult> => {
    if (!isSupabaseConfigured) {
      return { ok: false, message: 'No backend is configured yet.' };
    }
    const apple = await requestAppleCredential();
    if (!apple.ok) {
      return { ok: false, cancelled: apple.cancelled, message: apple.message };
    }

    const client = supabase();
    const { error } = await client.auth.signInWithIdToken({
      provider: 'apple',
      token: apple.identityToken,
    });
    if (error) {
      return { ok: false, message: error.message };
    }

    // Apple only provides the user's name on the very first sign-in. Persist it
    // in auth user_metadata so ProfileForm can pre-populate their first name.
    if (apple.fullName || apple.givenName || apple.familyName) {
      await client.auth
        .updateUser({
          data: {
            full_name: apple.fullName,
            given_name: apple.givenName,
            family_name: apple.familyName,
          },
        })
        .catch(() => {});
    }

    return { ok: true };
  }, []);

  const resetPassword = useCallback(async (email: string): Promise<AuthResult> => {
    if (!isSupabaseConfigured) {
      return { ok: false, message: 'No backend is configured yet.' };
    }
    const { error } = await supabase().auth.resetPasswordForEmail(email, {
      redirectTo: 'nearmatchrebuild://reset-password',
    });
    return error ? { ok: false, message: error.message } : { ok: true };
  }, []);

  const updatePassword = useCallback(async (newPassword: string): Promise<AuthResult> => {
    if (!isSupabaseConfigured) {
      return { ok: false, message: 'No backend is configured yet.' };
    }
    const { error } = await supabase().auth.updateUser({ password: newPassword });
    return error ? { ok: false, message: error.message } : { ok: true };
  }, []);

  const signOut = useCallback(async () => {
    if (!isSupabaseConfigured) {
      return;
    }
    await Promise.all([
      unregisterPush().catch(() => {}),
      logoutPurchases().catch(() => {}),
    ]);
    await supabase().auth.signOut().catch(() => {});
  }, []);

  // If the member revokes NearMatch's Apple ID access in iOS Settings while
  // signed in with Apple, end the local session cleanly.
  useEffect(() => {
    const providers = (session?.user?.app_metadata?.providers as string[] | undefined) ?? [];
    const isAppleSession =
      session?.user?.app_metadata?.provider === 'apple' || providers.includes('apple');
    if (!isAppleSession) {
      return;
    }
    return subscribeAppleCredentialRevoked(() => {
      signOut().catch(() => {});
    });
  }, [session?.user, signOut]);

  const value = useMemo<AuthValue>(
    () => ({
      session,
      user: session?.user ?? null,
      ready,
      enabled: isSupabaseConfigured,
      signUp,
      signIn,
      signInWithApple,
      resetPassword,
      updatePassword,
      signOut,
    }),
    [session, ready, signUp, signIn, signInWithApple, resetPassword, updatePassword, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return value;
}
