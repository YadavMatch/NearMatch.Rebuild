import { Pacifico_400Regular } from '@expo-google-fonts/pacifico';
import { useFonts } from 'expo-font';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { Colors, Fonts, Radius, Spacing } from '@/constants/theme';
import { useAuthDeepLinks } from '@/hooks/use-auth-deep-links';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useNotificationRouting } from '@/hooks/use-notification-routing';
import { configureNotificationHandler } from '@/lib/push';
import { installGlobalErrorTelemetry, reportMobileError } from '@/lib/telemetry';
import { AppConfigProvider, useAppConfig } from '@/store/app-config';
import { AuthProvider } from '@/store/auth';
import { DecisionsProvider } from '@/store/decisions';

SplashScreen.preventAutoHideAsync().catch(() => {});

/**
 * Root recovery screen so an unexpected render error offers a retry instead
 * of a hard crash, while forwarding sanitized diagnostics to NearMatch-Admin.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const scheme = useColorScheme();
  const theme = scheme === 'dark' ? Colors.dark : Colors.light;

  useEffect(() => {
    reportMobileError('Root render boundary crash', error, 'error');
  }, [error]);

  return (
    <View style={[errorStyles.container, { backgroundColor: theme.background }]}>
      <Text style={[errorStyles.title, { color: theme.text }]}>Something went wrong</Text>
      <Text style={[errorStyles.body, { color: theme.textSecondary }]}>
        Please try again. If this continues, close and reopen the app.
      </Text>
      <Pressable
        onPress={retry}
        accessibilityRole="button"
        accessibilityLabel="Try again"
        style={[errorStyles.button, { backgroundColor: theme.accent }]}>
        <Text style={[errorStyles.buttonLabel, { color: theme.onAccent }]}>Try again</Text>
      </Pressable>
    </View>
  );
}

const errorStyles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
    gap: Spacing.two,
  },
  title: {
    fontFamily: Fonts.rounded,
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
  },
  body: {
    fontFamily: Fonts.rounded,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    maxWidth: 300,
  },
  button: {
    minHeight: 48,
    paddingHorizontal: Spacing.four,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Spacing.two,
  },
  buttonLabel: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    fontWeight: '700',
  },
});

function NotificationRouter() {
  useNotificationRouting();
  useAuthDeepLinks();
  return null;
}

function MaintenanceGate({ children }: { children: React.ReactNode }) {
  const { config, refreshConfig } = useAppConfig();
  const scheme = useColorScheme();
  const theme = scheme === 'dark' ? Colors.dark : Colors.light;

  if (!config.maintenanceMode) {
    return <>{children}</>;
  }

  return (
    <View style={[errorStyles.container, { backgroundColor: theme.background }]}>
      <Text style={{ fontSize: 52, lineHeight: 60 }} allowFontScaling={false}>
        🛠️
      </Text>
      <Text style={[errorStyles.title, { color: theme.text }]}>
        {config.welcomeHeadline} is updating
      </Text>
      <Text style={[errorStyles.body, { color: theme.textSecondary }]}>
        {config.maintenanceMessage}
      </Text>
      <Pressable
        onPress={() => {
          refreshConfig().catch(() => {});
        }}
        accessibilityRole="button"
        accessibilityLabel="Check again"
        style={[errorStyles.button, { backgroundColor: theme.accent }]}>
        <Text style={[errorStyles.buttonLabel, { color: theme.onAccent }]}>Check again</Text>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === 'dark';
  const theme = isDark ? Colors.dark : Colors.light;

  // The wordmark is set in Pacifico. Holding the splash until it loads
  // avoids the logo rendering in the fallback face and then jumping.
  const [fontsLoaded, fontError] = useFonts({ Pacifico_400Regular });

  // How a notification behaves while the app is open. Set in an effect rather
  // than at module scope: the web build renders this file on the server,
  // where none of it exists.
  useEffect(() => {
    configureNotificationHandler();
    installGlobalErrorTelemetry();
  }, []);

  useEffect(() => {
    if (fontsLoaded || fontError) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    // Without this wrapper gestures silently do nothing — no error, no warning.
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider value={isDark ? DarkTheme : DefaultTheme}>
        <AppConfigProvider>
        <AuthProvider>
        <DecisionsProvider>
          <MaintenanceGate>
          <NotificationRouter />
          <Stack
            screenOptions={{
              headerTintColor: theme.accent,
              headerStyle: { backgroundColor: theme.background },
              headerTitleStyle: { fontFamily: Fonts.rounded, fontWeight: '700' },
              headerBackButtonDisplayMode: 'minimal',
              contentStyle: { backgroundColor: theme.background },
            }}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="welcome" options={{ headerShown: false }} />
            <Stack.Screen name="sign-in" options={{ title: '' }} />
            <Stack.Screen name="reset-password" options={{ title: 'Reset password' }} />
            <Stack.Screen
              name="profile-setup"
              options={{
                headerShown: false,
                // There is no sensible "back" from here: the account exists
                // and has a placeholder name until this is done.
                gestureEnabled: false,
              }}
            />
            <Stack.Screen name="age-gate" options={{ headerShown: false }} />
            <Stack.Screen
              name="underage"
              options={{
                headerShown: false,
                // No swipe back and no header: this is a stop, not a step.
                gestureEnabled: false,
              }}
            />
            <Stack.Screen
              name="match/[id]"
              options={{
                headerShown: false,
                // Full screen, because a match earns the whole screen. It is
                // the one moment in the app worth interrupting for.
                presentation: 'fullScreenModal',
                animation: 'fade',
              }}
            />
            <Stack.Screen name="profile/[id]" options={{ title: '' }} />
            <Stack.Screen name="chat/[id]" options={{ title: '' }} />
            <Stack.Screen name="edit-profile" options={{ title: 'Edit profile' }} />
            <Stack.Screen name="invite" options={{ title: 'Invite' }} />
            <Stack.Screen name="about" options={{ title: 'About NearMatch' }} />
            <Stack.Screen name="legal/[doc]" options={{ title: '' }} />
            <Stack.Screen
              name="paywall"
              options={{
                presentation: 'formSheet',
                title: '',
                headerShown: false,
                sheetAllowedDetents: [0.55, 1],
                sheetGrabberVisible: true,
              }}
            />
            <Stack.Screen
              name="report/[id]"
              options={{
                // A real UISheetPresentationController rather than a modal
                // rebuilt in JS, so it gets the platform's own behaviour free.
                presentation: 'formSheet',
                title: 'Report',
                sheetAllowedDetents: [0.6, 1],
              }}
            />
          </Stack>
          </MaintenanceGate>
        </DecisionsProvider>
        </AuthProvider>
        </AppConfigProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
