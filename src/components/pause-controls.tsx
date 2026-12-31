import { Alert, View } from 'react-native';
import { SettingsRow, SettingsSection } from '@/components/settings-row';
import { ThemedText } from '@/components/themed-text';
import { openManageSubscriptions } from '@/lib/purchases';
import { useDecisions } from '@/store/decisions';

export function PauseControls({ premiumOnly = false }: { premiumOnly?: boolean }) {
  const { membership: m, updateMembership, membershipBusy } = useDecisions();
  function change(action: Parameters<typeof updateMembership>[0]) {
    if (membershipBusy) return;
    updateMembership(action).catch(() =>
      Alert.alert(
        'Could not confirm change',
        'Check your connection and refresh your membership status.',
      ),
    );
  }
  if (!m)
    return (
      <SettingsSection title="MEMBERSHIP">
        <SettingsRow
          emoji="↻"
          label="Refresh membership status"
          onPress={() => change('status')}
          last
        />
      </SettingsSection>
    );
  const seconds = Math.ceil(m.saved);
  const time = [
    Math.floor(seconds / 86400) + 'd',
    Math.floor((seconds % 86400) / 3600) + 'h',
    Math.floor((seconds % 3600) / 60) + 'm',
    (seconds % 60) + 's',
  ].join(' ');
  return (
    <SettingsSection title={membershipBusy ? 'UPDATING…' : 'PAUSE & RESUME'}>
      {!premiumOnly && (
        <SettingsRow
          emoji={m.hidden ? '▶' : '⏸'}
          label={m.hidden ? 'Resume Discovery' : 'Pause Discovery'}
          onPress={() =>
            Alert.alert(
              m.hidden ? 'Resume Discovery?' : 'Pause Discovery?',
              m.hidden
                ? 'Your profile can appear in new picks again if eligible.'
                : 'Hide from new picks. Existing matches, chats and Premium time stay unchanged.',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: m.hidden ? 'Resume' : 'Pause',
                  onPress: () => change(m.hidden ? 'show' : 'hide'),
                },
              ],
            )
          }
        />
      )}
      {(m.paused || (m.active && m.until)) && (
        <>
          <View style={{ padding: 16, gap: 6 }}>
            <ThemedText>
              {m.paused
                ? 'Saved Premium time · ' + time
                : 'Benefits until ' + new Date(m.until!).toLocaleString()}
            </ThemedText>
            <ThemedText>
              Pausing saves unused Premium time. Store billing and automatic renewal continue unless
              you cancel in your store.
            </ThemedText>
          </View>
          <SettingsRow
            emoji={m.paused ? '▶' : '⏸'}
            label={m.paused ? 'Resume Premium benefits' : 'Pause Premium benefits'}
            onPress={() =>
              Alert.alert(
                m.paused ? 'Resume Premium?' : 'Pause Premium benefits?',
                m.paused
                  ? 'Your saved time starts counting down immediately. No new purchase is needed.'
                  : 'Premium features will stop. Your remaining time and any paid renewals will be saved. This does not pause store charges or hide your profile.',
                [
                  { text: 'Cancel', style: 'cancel' },
                  {
                    text: m.paused ? 'Resume' : 'Pause benefits',
                    onPress: () => change(m.paused ? 'resume' : 'pause'),
                  },
                ],
              )
            }
          />
          <SettingsRow
            emoji="⚙"
            label="Manage store billing"
            onPress={() =>
              openManageSubscriptions().catch(() =>
                Alert.alert('Open subscriptions in your store settings.'),
              )
            }
            last
          />
        </>
      )}
    </SettingsSection>
  );
}
