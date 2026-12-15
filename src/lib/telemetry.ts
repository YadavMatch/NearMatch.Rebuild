/**
 * Lightweight mobile runtime error & warning reporter.
 *
 * Sends deduplicated, sanitized runtime exceptions to Postgres via the
 * `log_mobile_event` RPC (migration 0019), surfacing them live inside
 * NearMatch-Admin's Errors & Warnings Console (`public.system_events`).
 *
 * Never throws, never logs secrets, and gracefully no-ops when Supabase is
 * unconfigured or the device is offline.
 */

import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { isSupabaseConfigured, supabase } from '@/lib/supabase';

const reportedKeys = new Set<string>();
const MAX_PER_SESSION = 12;
let globalHandlerInstalled = false;

function formatErrorDetails(err: unknown, extra?: string): string {
  const version = Constants.expoConfig?.version ?? 'unknown';
  const header = `platform=${Platform.OS} version=${version}`;
  let msg = '';
  if (err instanceof Error) {
    const stackLine = err.stack?.split('\n').slice(0, 4).join(' | ') ?? '';
    msg = `${err.name}: ${err.message}${stackLine ? `\n${stackLine}` : ''}`;
  } else if (typeof err === 'string') {
    msg = err;
  } else if (err !== undefined && err !== null) {
    try {
      msg = JSON.stringify(err);
    } catch {
      msg = String(err);
    }
  }
  const parts = [header, extra, msg].filter(Boolean);
  return parts.join('\n').slice(0, 1100);
}

/** Reports a mobile runtime error or warning to `public.system_events`. */
export function reportMobileError(
  title: string,
  error?: unknown,
  severity: 'error' | 'warning' = 'error',
  extra?: string,
): void {
  if (!isSupabaseConfigured || reportedKeys.size >= MAX_PER_SESSION) {
    return;
  }

  const cleanTitle = title.trim().slice(0, 150) || 'Mobile runtime error';
  const details = formatErrorDetails(error, extra);
  const dedupeKey = `${severity}:${cleanTitle}:${details.slice(0, 120)}`;
  if (reportedKeys.has(dedupeKey)) {
    return;
  }
  reportedKeys.add(dedupeKey);

  // Fire-and-forget: telemetry must never block or crash the user experience.
  void (async () => {
    try {
      await supabase().rpc('log_mobile_event', {
        p_severity: severity,
        p_title: cleanTitle,
        p_details: details,
      });
    } catch {
      // Offline or pre-migration database — fail silently.
    }
  })();
}

type GlobalErrorHandler = (error: unknown, isFatal?: boolean) => void;
type GlobalErrorUtils = {
  getGlobalHandler?: () => GlobalErrorHandler | undefined;
  setGlobalHandler?: (handler: GlobalErrorHandler) => void;
};

/**
 * Installs a single wrapper around React Native's global uncaught JS error
 * handler so unexpected crashes are forwarded to NearMatch-Admin before
 * delegating back to the default handler.
 */
export function installGlobalErrorTelemetry(): void {
  if (globalHandlerInstalled || Platform.OS === 'web') {
    return;
  }
  const errorUtils = (globalThis as unknown as { ErrorUtils?: GlobalErrorUtils }).ErrorUtils;
  if (!errorUtils?.getGlobalHandler || !errorUtils?.setGlobalHandler) {
    return;
  }

  globalHandlerInstalled = true;
  const previous = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
    reportMobileError(
      isFatal ? 'Fatal JS crash' : 'Uncaught JS exception',
      error,
      'error',
      `isFatal=${String(Boolean(isFatal))}`,
    );
    previous?.(error, isFatal);
  });
}
