/**
 * Consumes incoming Supabase Auth deep links (`nearmatchrebuild://...`),
 * including password recovery (`#access_token=...&type=recovery`,
 * `?token_hash=...&type=recovery`, or `?code=...`) and email confirmation
 * links, hydrating the Supabase session and routing recovery links to
 * `/reset-password`.
 */

import type { EmailOtpType } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { isSupabaseConfigured, supabase } from '@/lib/supabase';

function parseUrlParams(rawUrl: string): Record<string, string> {
  const params: Record<string, string> = {};
  const queryIdx = rawUrl.indexOf('?');
  const hashIdx = rawUrl.indexOf('#');

  const segments: string[] = [];
  if (queryIdx !== -1) {
    const end = hashIdx !== -1 && hashIdx > queryIdx ? hashIdx : rawUrl.length;
    segments.push(rawUrl.slice(queryIdx + 1, end));
  }
  if (hashIdx !== -1) {
    segments.push(rawUrl.slice(hashIdx + 1));
  }

  for (const segment of segments) {
    for (const pair of segment.split('&')) {
      if (!pair) continue;
      const eq = pair.indexOf('=');
      if (eq === -1) continue;
      const key = decodeURIComponent(pair.slice(0, eq));
      const val = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '));
      params[key] = val;
    }
  }
  return params;
}

export function useAuthDeepLinks(): void {
  const lastHandledRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isSupabaseConfigured || Platform.OS === 'web') {
      return;
    }

    const client = supabase();

    async function handleAuthUrl(rawUrl: string | null) {
      if (!rawUrl || lastHandledRef.current === rawUrl) {
        return;
      }

      const params = parseUrlParams(rawUrl);
      const accessToken = params.access_token;
      const refreshToken = params.refresh_token;
      const tokenHash = params.token_hash;
      const code = params.code;
      const type = params.type;
      const isResetPath = rawUrl.includes('reset-password');

      if (!accessToken && !tokenHash && !code) {
        return;
      }
      lastHandledRef.current = rawUrl;

      let established = false;
      if (accessToken && refreshToken) {
        const { error } = await client.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        });
        established = !error;
      } else if (tokenHash && type) {
        const { error } = await client.auth.verifyOtp({
          token_hash: tokenHash,
          type: type as EmailOtpType,
        });
        established = !error;
      } else if (code) {
        const { error } = await client.auth.exchangeCodeForSession(code);
        established = !error;
      }

      if (established && (type === 'recovery' || isResetPath)) {
        router.replace('/reset-password');
      }
    }

    Linking.getInitialURL()
      .then((initial) => {
        handleAuthUrl(initial).catch(() => {});
      })
      .catch(() => {});

    const linkSub = Linking.addEventListener('url', ({ url }) => {
      handleAuthUrl(url).catch(() => {});
    });

    const { data: authSub } = client.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        router.replace('/reset-password');
      }
    });

    return () => {
      linkSub.remove();
      authSub.subscription.unsubscribe();
    };
  }, []);
}
