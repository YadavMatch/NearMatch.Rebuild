import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { currentUserId } from '@/services';
import type { Message } from '@/types';

export function MessageBubble({
  message,
  senderName,
  receiptLabel,
}: {
  message: Message;
  senderName: string;
  /** Shown beneath the latest outgoing message ('Seen' or 'Sent'). */
  receiptLabel?: 'Seen' | 'Sent' | null;
}) {
  const theme = useTheme();
  const isMine = message.senderId === currentUserId();

  return (
    <View style={[styles.wrap, isMine ? styles.wrapMine : styles.wrapTheirs]}>
      <View
        style={[
          styles.bubble,
          isMine
            ? { backgroundColor: theme.accent, borderBottomRightRadius: Radius.sm }
            : { backgroundColor: theme.backgroundElement, borderBottomLeftRadius: Radius.sm },
        ]}>
        <ThemedText
          // The sender is obvious visually from the side and colour, but a
          // screen reader reads bubbles in sequence with no such cue.
          accessibilityLabel={`${isMine ? 'You' : senderName} said: ${message.text}${
            isMine && receiptLabel ? `. ${receiptLabel}` : ''
          }`}
          style={isMine ? { color: theme.onAccent } : undefined}>
          {message.text}
        </ThemedText>
      </View>
      {isMine && receiptLabel ? (
        <ThemedText
          type="small"
          style={[
            styles.receipt,
            { color: receiptLabel === 'Seen' ? theme.accent : theme.textSecondary },
          ]}>
          {receiptLabel === 'Seen' ? '✓✓ Seen' : '✓ Sent'}
        </ThemedText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: Spacing.three,
    gap: 2,
  },
  wrapMine: {
    alignItems: 'flex-end',
  },
  wrapTheirs: {
    alignItems: 'flex-start',
  },
  bubble: {
    maxWidth: '80%',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderRadius: Radius.lg,
  },
  receipt: {
    fontSize: 12,
    paddingHorizontal: 4,
  },
});
