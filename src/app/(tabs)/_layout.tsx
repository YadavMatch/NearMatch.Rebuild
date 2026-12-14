import { Redirect, Tabs } from 'expo-router';

import { TabBar } from '@/components/tab-bar';
import { isPurchasesConfigured } from '@/lib/purchases';
import { useAuth } from '@/store/auth';
import { useDecisions } from '@/store/decisions';

export default function TabLayout() {
  const { ready: authReady } = useAuth();
  const { state } = useDecisions();

  // Wait for both local decision storage AND Supabase session hydration so
  // screens never render seed profiles briefly for a signed-in user.
  if (!state.hydrated || !authReady) {
    return null;
  }

  // Order matters: the age block outranks everything, then the age
  // declaration, then the welcome screen.
  if (state.underageBlockedAt) {
    return <Redirect href="/underage" />;
  }

  if (!state.ageConfirmedAt) {
    return <Redirect href="/age-gate" />;
  }

  if (!state.seenWelcome) {
    return <Redirect href="/welcome" />;
  }

  return (
    <Tabs
      // Tabs are peers. Sliding between them implies a depth that is not
      // there, and the user pays for it dozens of times a session.
      screenOptions={{ headerShown: false, animation: 'none' }}
      tabBar={(props) => <TabBar {...props} />}>
      <Tabs.Screen name="index" options={{ title: 'Discover' }} />
      <Tabs.Screen name="likes" options={{ title: 'Likes' }} />
      <Tabs.Screen
        name="premium"
        options={{ title: 'Premium', href: isPurchasesConfigured ? undefined : null }}
      />
      <Tabs.Screen name="messages" options={{ title: 'Messages' }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
    </Tabs>
  );
}
