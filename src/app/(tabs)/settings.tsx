import { PauseControls } from '@/components/pause-controls';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DiscoveryFiltersSection } from '@/components/discovery-filters';
import { DiscoveryRangeSection } from '@/components/discovery-range';
import { SettingsRow, SettingsSection } from '@/components/settings-row';
import { ThemedText } from '@/components/themed-text';
import { APP_NAME } from '@/constants/app';
import { Fonts, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { captureLocation } from '@/lib/location';
import { isPurchasesConfigured } from '@/lib/purchases';
import { registerForPush } from '@/lib/push';
import {
  deleteMyProfile,
  fetchDiscoveryPreferences,
  savePushMarketingOptIn,
  withdrawConsent,
} from '@/services';
import { useAuth } from '@/store/auth';
import { useDecisions } from '@/store/decisions';

export default function SettingsScreen() {
  const theme = useTheme();
  const router = useRouter();
  const { state, membership, reset, showWelcomeAgain } = useDecisions();
  const { user, enabled: authEnabled, signOut } = useAuth();
  const [deleting, setDeleting] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [funNudgesOn, setFunNudgesOn] = useState(true);
  const [savingNudges, setSavingNudges] = useState(false);

  useEffect(() => {
    if (!user) {
      return;
    }
    let cancelled = false;
    fetchDiscoveryPreferences()
      .then((prefs) => {
        if (!cancelled) {
          setFunNudgesOn(prefs.pushMarketingOptIn);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user]);

  function toggleFunNudges(next: boolean) {
    if (savingNudges) {
      return;
    }
    const prev = funNudgesOn;
    setFunNudgesOn(next);
    setSavingNudges(true);
    savePushMarketingOptIn(next)
      .catch(() => {
        setFunNudgesOn(prev);
        Alert.alert('Could not save preference', 'Please check your connection and try again.');
      })
      .finally(() => setSavingNudges(false));
  }

  function confirmWithdrawConsent() {
    if (withdrawing) {
      return;
    }
    Alert.alert(
      'Withdraw consent?',
      `This stops ${APP_NAME} processing your data for matching. Your profile will be hidden from Discover and you will be signed out.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Withdraw',
          style: 'destructive',
          onPress: () => {
            setWithdrawing(true);
            (async () => {
              try {
                if (user) {
                  await withdrawConsent();
                  await signOut();
                }
                await reset({ clearConsent: true });
                router.replace('/age-gate');
              } catch (e: unknown) {
                Alert.alert(
                  'Could not withdraw consent',
                  e instanceof Error
                    ? e.message
                    : 'Please check your connection and try again.',
                );
              } finally {
                setWithdrawing(false);
              }
            })();
          },
        },
      ],
    );
  }

  function confirmDeleteAccount() {
    if (deleting) {
      return;
    }
    Alert.alert(
      'Delete your account?',
      'This removes your profile from discovery, matches, and messages. It cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            setDeleting(true);
            (async () => {
              try {
                if (user) {
                  await deleteMyProfile();
                  await signOut();
                }
                await reset({ clearConsent: true });
                router.replace('/age-gate');
              } catch (e: unknown) {
                Alert.alert(
                  'Could not delete account',
                  e instanceof Error
                    ? e.message
                    : 'Please check your connection and try again.',
                );
              } finally {
                setDeleting(false);
              }
            })();
          },
        },
      ],
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <ScrollView contentContainerStyle={styles.content}>
          <ThemedText style={styles.title} accessibilityRole="header">
            Settings
          </ThemedText>

          {authEnabled ? (
            <SettingsSection title="ACCOUNT">
              {user ? (
                <SettingsRow
                  emoji="🚪"
                  label={`Sign out of ${user.email ?? 'this account'}`}
                  onPress={() => {
                    signOut().catch(() => {});
                  }}
                  last
                />
              ) : (
                <SettingsRow
                  emoji="🔑"
                  label="Sign in or create an account"
                  onPress={() => router.push('/sign-in')}
                  last
                />
              )}
            </SettingsSection>
          ) : null}

          {user && <PauseControls key={user.id} />}
          {user && !membership?.paused && (state.premium || isPurchasesConfigured) ? (
            <SettingsSection title="MEMBERSHIP">
              <SettingsRow
                emoji="👑"
                label={state.premium ? `${APP_NAME} Premium active` : `Upgrade to ${APP_NAME} Premium`}
                onPress={() => router.push('/(tabs)/premium')}
                last
              />
            </SettingsSection>
          ) : null}

          {user ? (
            <SettingsSection title="NOTIFICATIONS">
              <SettingsRow
                emoji="🔔"
                label="Turn on message notifications"
                onPress={() => {
                  registerForPush()
                    .then((r) => {
                      Alert.alert(
                        r.ok ? 'Notifications on' : 'Not turned on',
                        r.ok
                          ? 'You will hear about new messages on this device.'
                          : r.message,
                      );
                    })
                    .catch(() => {});
                }}
              />
              <View style={[styles.toggleRow, { borderTopColor: theme.border }]}>
                <View style={styles.toggleText}>
                  <ThemedText style={styles.toggleTitle}>✨ Fun nudges &amp; offers</ThemedText>
                  <ThemedText style={[styles.toggleSubtitle, { color: theme.textSecondary }]}>
                    Playful daily reminders &amp; special offers. Message alerts stay separate.
                  </ThemedText>
                </View>
                <Switch
                  value={funNudgesOn}
                  disabled={savingNudges}
                  onValueChange={toggleFunNudges}
                  trackColor={{ false: theme.border, true: theme.accent }}
                  accessibilityLabel="Toggle fun nudges and offers notifications"
                />
              </View>
            </SettingsSection>
          ) : null}

          {user ? (
            <SettingsSection title="DISCOVERY">
              <DiscoveryRangeSection />
              <DiscoveryFiltersSection />
            </SettingsSection>
          ) : null}

          {user ? (
            <SettingsSection title="LOCATION">
              <SettingsRow
                emoji="📍"
                label="Update my location"
                onPress={() => {
                  captureLocation()
                    .then((r) => {
                      Alert.alert(
                        r.ok ? 'Location updated' : 'Location not updated',
                        r.ok
                          ? 'Distances on profile cards will use your new location.'
                          : r.message,
                      );
                    })
                    .catch(() => {});
                }}
                last
              />
            </SettingsSection>
          ) : null}

          <SettingsSection title="PROFILE">
            <SettingsRow
              emoji="✏️"
              label="Edit profile"
              onPress={() => router.push('/edit-profile')}
              last
            />
          </SettingsSection>

          <SettingsSection title="ABOUT">
            <SettingsRow
              emoji="💌"
              label={`Invite friends to ${APP_NAME}`}
              onPress={() => router.push('/invite')}
            />
            <SettingsRow
              emoji="✨"
              label={`About ${APP_NAME} & Founder`}
              onPress={() => router.push('/about')}
              last
            />
          </SettingsSection>

          <SettingsSection title="PRIVACY & LEGAL">
            <SettingsRow
              emoji="🔒"
              label="Privacy Policy"
              onPress={() => router.push('/legal/privacy')}
            />
            <SettingsRow
              emoji="📋"
              label="Terms & Conditions"
              onPress={() => router.push('/legal/terms')}
            />
            <SettingsRow
              emoji="✉️"
              label="Data request / support"
              onPress={() => router.push('/legal/data-request')}
              last={!user}
            />
            {user ? (
              <SettingsRow
                emoji="↩️"
                label={withdrawing ? 'Withdrawing consent…' : 'Withdraw consent'}
                onPress={confirmWithdrawConsent}
                destructive
                last
              />
            ) : null}
          </SettingsSection>

          <SettingsSection title="DANGER ZONE">
            {user ? (
              <SettingsRow
                emoji="🗑️"
                label={deleting ? 'Deleting account…' : 'Delete account'}
                onPress={confirmDeleteAccount}
                destructive
              />
            ) : null}
            {/*
              Only offered on sample data. With a real account the swipes and
              matches live on the server, so this would clear local state and
              appear to do nothing — a button that lies is worse than one that
              is not there.
            */}
            {user ? null : (
            <SettingsRow
              emoji="🔄"
              label="Reset swipes and matches"
              onPress={() => {
                Alert.alert(
                  'Reset everything?',
                  'Everyone you liked, passed and blocked comes back, and your matches are cleared. Useful while developing.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Reset',
                      style: 'destructive',
                      onPress: () => {
                        reset().catch(() => {});
                      },
                    },
                  ],
                );
              }}
            />
            )}
            <SettingsRow
              emoji="👋"
              label="View welcome screen"
              onPress={() => {
                showWelcomeAgain()
                  .then(() => router.replace('/welcome'))
                  .catch(() => {});
              }}
              last
            />
          </SettingsSection>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  safeArea: { flex: 1 },
  content: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.four,
    gap: Spacing.four,
  },
  title: {
    fontFamily: Fonts.rounded,
    fontSize: 34,
    lineHeight: 42,
    fontWeight: '700',
    paddingTop: Spacing.two,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  toggleText: {
    flex: 1,
    gap: 2,
  },
  toggleTitle: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    fontWeight: '700',
  },
  toggleSubtitle: {
    fontFamily: Fonts.rounded,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
});
