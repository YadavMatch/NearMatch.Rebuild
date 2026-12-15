/**
 * Live remote configuration controlled from NearMatch-Admin (`public.app_config`).
 *
 * Reads the single-row `public.app_config` (`id = 1`, public read RLS from
 * migration 0017) on startup and whenever the app returns to the foreground.
 * Falls back cleanly to built-in defaults when offline or unconfigured.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { APP_NAME, APP_TAGLINE } from '@/constants/app';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { FREE_DAILY_LIKES, type AppConfig } from '@/types';

const DEFAULT_CONFIG: AppConfig = {
  welcomeHeadline: APP_NAME,
  welcomeTagline: APP_TAGLINE,
  announcementBanner: '',
  announcementActive: false,
  dailyLikeCap: FREE_DAILY_LIKES,
  maintenanceMode: false,
  maintenanceMessage: '',
  minSupportedVersion: '1.0.0',
  updatedAt: null,
};

type AppConfigContextValue = {
  config: AppConfig;
  refreshConfig: () => Promise<void>;
};

const AppConfigContext = createContext<AppConfigContextValue>({
  config: DEFAULT_CONFIG,
  refreshConfig: async () => {},
});

type RawAppConfigRow = {
  welcome_headline?: string | null;
  welcome_tagline?: string | null;
  announcement_banner?: string | null;
  announcement_active?: boolean | null;
  daily_like_cap?: number | null;
  maintenance_mode?: boolean | null;
  maintenance_message?: string | null;
  min_supported_version?: string | null;
  updated_at?: string | null;
};

function mapRow(row: RawAppConfigRow | null | undefined): AppConfig {
  if (!row) {
    return DEFAULT_CONFIG;
  }
  const cap =
    typeof row.daily_like_cap === 'number' && row.daily_like_cap >= 1 && row.daily_like_cap <= 100
      ? row.daily_like_cap
      : FREE_DAILY_LIKES;

  return {
    welcomeHeadline: row.welcome_headline?.trim() || APP_NAME,
    welcomeTagline: row.welcome_tagline?.trim() || APP_TAGLINE,
    announcementBanner: row.announcement_banner?.trim() || '',
    announcementActive: Boolean(row.announcement_active),
    dailyLikeCap: cap,
    maintenanceMode: Boolean(row.maintenance_mode),
    maintenanceMessage:
      row.maintenance_message?.trim() ||
      `${APP_NAME} is undergoing a brief update. Please check back in a few minutes.`,
    minSupportedVersion: row.min_supported_version?.trim() || '1.0.0',
    updatedAt: row.updated_at ?? null,
  };
}

export function AppConfigProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);

  const refreshConfig = useCallback(async () => {
    if (!isSupabaseConfigured) {
      return;
    }
    try {
      const { data, error } = await supabase()
        .from('app_config')
        .select(
          'welcome_headline, welcome_tagline, announcement_banner, announcement_active, daily_like_cap, maintenance_mode, maintenance_message, min_supported_version, updated_at',
        )
        .eq('id', 1)
        .maybeSingle();

      if (!error && data) {
        setConfig(mapRow(data as RawAppConfigRow));
      }
    } catch {
      // Keep last known config when offline.
    }
  }, []);

  useEffect(() => {
    const initial = setTimeout(() => void refreshConfig(), 0);
    const channel = isSupabaseConfigured
      ? supabase().channel('app-config-live').on('postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'app_config' },
          () => void refreshConfig(),
        ).subscribe()
      : null;

    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active') {
        refreshConfig().catch(() => {});
      }
    });
    return () => {
      clearTimeout(initial);
      if (channel) void supabase().removeChannel(channel);
      sub.remove();
    };
  }, [refreshConfig]);

  const value = useMemo<AppConfigContextValue>(
    () => ({ config, refreshConfig }),
    [config, refreshConfig],
  );

  return <AppConfigContext.Provider value={value}>{children}</AppConfigContext.Provider>;
}

export function useAppConfig(): AppConfigContextValue {
  return useContext(AppConfigContext);
}
