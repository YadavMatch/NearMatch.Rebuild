import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MessageBubble } from '@/components/message-bubble';
import { PressableScale } from '@/components/pressable-scale';
import { ScreenLoading, EmptyState } from '@/components/screen-state';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  currentUserId,
  fetchConversation,
  getProfileSync,
  markConversationRead,
  sendMessage,
  subscribeToConversation,
  unmatchConversation,
} from '@/services';
import { useAuth } from '@/store/auth';
import { useDecisions } from '@/store/decisions';
import type { Conversation } from '@/types';

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const router = useRouter();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { ready: authReady, user } = useAuth();
  const { isBlocked } = useDecisions();

  const [conversation, setConversation] = useState<Conversation | undefined | null>(undefined);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const listRef = useRef<FlatList>(null);

  const profile = conversation ? getProfileSync(conversation.profileId) : undefined;

  useEffect(() => {
    if (!authReady) {
      return;
    }
    let cancelled = false;

    fetchConversation(id)
      .then((result) => {
        if (!cancelled) {
          setConversation(result ?? null);
          if (result) {
            markConversationRead(id).catch(() => {});
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setConversation(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [id, authReady, user?.id]);

  // Messages arriving while this screen is open.
  //
  // Appended rather than refetched: a refetch per message would rebuild the
  // list and lose the scroll position mid-conversation. The id check matters
  // because the sender's own insert comes back down the same channel, and
  // handleSend has already re-read the thread.
  useEffect(() => {
    const unsubscribe = subscribeToConversation(id, (message) => {
      const meId = currentUserId();
      if (message.senderId !== meId && !message.readAt) {
        markConversationRead(id).catch(() => {});
      }
      setConversation((current) => {
        if (!current) {
          return current;
        }
        const existingIdx = current.messages.findIndex((m) => m.id === message.id);
        if (existingIdx !== -1) {
          const prev = current.messages[existingIdx];
          if (prev.readAt === message.readAt && prev.text === message.text) {
            return current;
          }
          const nextMessages = [...current.messages];
          nextMessages[existingIdx] = message;
          return { ...current, messages: nextMessages };
        }
        return { ...current, messages: [...current.messages, message] };
      });
    });
    return unsubscribe;
  }, [id]);

  const confirmUnmatch = useCallback(() => {
    if (!conversation || !profile) {
      return;
    }
    Alert.alert(
      `Unmatch with ${profile.name}?`,
      `This removes your match and chat history with ${profile.name}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unmatch',
          style: 'destructive',
          onPress: () => {
            unmatchConversation(conversation.id)
              .then(() => {
                router.back();
              })
              .catch((e: unknown) => {
                Alert.alert(
                  'Could not unmatch',
                  e instanceof Error ? e.message : 'Check your connection and try again.',
                );
              });
          },
        },
      ],
    );
  }, [conversation, profile, router]);

  const openChatMenu = useCallback(() => {
    if (!profile) {
      return;
    }
    Alert.alert(profile.name, 'Conversation options', [
      {
        text: 'View profile',
        onPress: () => router.push(`/profile/${profile.id}`),
      },
      {
        text: 'Unmatch',
        style: 'destructive',
        onPress: confirmUnmatch,
      },
      {
        text: 'Report or block',
        style: 'destructive',
        onPress: () =>
          router.push({
            pathname: '/report/[id]',
            params: {
              id: profile.id,
              context: 'conversation',
              conversationId: conversation?.id,
            },
          }),
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [profile, router, confirmUnmatch, conversation?.id]);

  const lastOwnMessageId = useMemo(() => {
    const meId = currentUserId();
    const list = conversation?.messages ?? [];
    for (let i = list.length - 1; i >= 0; i -= 1) {
      if (list[i].senderId === meId) {
        return list[i].id;
      }
    }
    return null;
  }, [conversation?.messages]);

  // Title the screen with the other person, and give the conversation its own
  // report entry point. Reporting only from the profile means someone being
  // harassed in a chat has to go and find the profile first, which is exactly
  // the wrong moment to add a step.
  useLayoutEffect(() => {
    navigation.setOptions({
      title: profile?.name ?? '',
      headerRight: profile
        ? () => (
            <PressableScale
              onPress={openChatMenu}
              accessibilityRole="button"
              accessibilityLabel={`Options for ${profile.name}`}
              style={styles.headerAction}>
              <ThemedText style={[styles.headerGlyph, { color: theme.textSecondary }]}>
                ···
              </ThemedText>
            </PressableScale>
          )
        : undefined,
    });
  }, [navigation, profile, openChatMenu, theme.textSecondary]);

  async function handleSend() {
    const text = draft.trim();
    if (!text || sending || !conversation) {
      return;
    }

    setSending(true);
    setSendError(null);
    setDraft('');
    let sentMessage;
    try {
      sentMessage = await sendMessage(conversation.id, text);
    } catch (e: unknown) {
      // Put the text back only when sending itself failed so retries do not
      // duplicate an already-persisted message.
      setDraft(text);
      if (
        e instanceof Error &&
        (e.message.includes('message_rate_limit_reached') || e.message.includes('too quickly'))
      ) {
        setSendError('You are sending messages too quickly. Wait a moment and try again.');
      } else {
        setSendError('Message could not be sent. Check your connection and try again.');
      }
      setSending(false);
      return;
    }

    try {
      // Re-read rather than relying solely on local state; fall back to
      // appending the returned message if the refresh read fails.
      const updated = await fetchConversation(conversation.id);
      setConversation(updated ?? conversation);
    } catch {
      setConversation((current) =>
        current && !current.messages.some((m) => m.id === sentMessage.id)
          ? { ...current, messages: [...current.messages, sentMessage] }
          : current,
      );
    } finally {
      setSending(false);
    }
  }

  if (conversation === undefined) {
    return <ScreenLoading label="Loading conversation" />;
  }

  // Blocking is what reporting does, so after a report this screen would
  // otherwise sit there showing a conversation that no longer exists.
  if (profile && isBlocked(profile.id)) {
    return (
      <EmptyState
        emoji="🔒"
        title="You blocked this person"
        body="This conversation is no longer available. They cannot see it or reach you either."
      />
    );
  }

  if (conversation === null || !profile) {
    return (
      <EmptyState
        title="Conversation unavailable"
        body="This conversation no longer exists. It may have been removed, or the person left the app."
      />
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + 44 : 0}>
      <FlatList
        ref={listRef}
        data={conversation.messages}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
        ListHeaderComponent={
          <PressableScale
            onPress={() => router.push(`/profile/${profile.id}`)}
            accessibilityRole="link"
            accessibilityLabel={`View ${profile.name}'s profile`}
            style={styles.header}>
            <ThemedText type="small" themeColor="textSecondary">
              You matched with {profile.name} · View profile
            </ThemedText>
          </PressableScale>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <ThemedText type="small" themeColor="textSecondary">
              You matched. Nobody has said anything yet.
            </ThemedText>
          </View>
        }
        renderItem={({ item }) => (
          <MessageBubble
            message={item}
            senderName={profile.name}
            receiptLabel={
              item.id === lastOwnMessageId ? (item.readAt ? 'Seen' : 'Sent') : null
            }
          />
        )}
      />

      {sendError ? (
        <ThemedText
          type="small"
          accessibilityLiveRegion="polite"
          style={[styles.sendError, { color: theme.danger }]}>
          {sendError}
        </ThemedText>
      ) : null}

      <View
        style={[
          styles.composer,
          {
            borderTopColor: theme.border,
            paddingBottom: Math.max(insets.bottom, Spacing.three),
          },
        ]}>
        <TextInput
          value={draft}
          onChangeText={(text) => {
            setDraft(text);
            if (sendError) {
              setSendError(null);
            }
          }}
          placeholder={`Message ${profile.name}`}
          placeholderTextColor={theme.textSecondary}
          style={[
            styles.input,
            { backgroundColor: theme.backgroundElement, color: theme.text },
          ]}
          multiline
          maxLength={2000}
          accessibilityLabel={`Message ${profile.name}`}
          onSubmitEditing={handleSend}
        />
        <PressableScale
          onPress={handleSend}
          disabled={!draft.trim() || sending}
          accessibilityRole="button"
          accessibilityLabel="Send message"
          style={[
            styles.send,
            { backgroundColor: draft.trim() ? theme.accent : theme.backgroundElement },
          ]}>
          <ThemedText
            type="smallBold"
            style={{ color: draft.trim() ? theme.onAccent : theme.textSecondary }}>
            Send
          </ThemedText>
        </PressableScale>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerAction: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerGlyph: {
    fontSize: 22,
    fontWeight: '700',
  },
  list: {
    gap: Spacing.two,
    paddingVertical: Spacing.three,
  },
  header: {
    alignItems: 'center',
    paddingBottom: Spacing.three,
  },
  empty: {
    alignItems: 'center',
    padding: Spacing.four,
  },
  sendError: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Spacing.two,
    padding: Spacing.three,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two,
    fontSize: 16,
  },
  send: {
    minHeight: 44,
    minWidth: 72,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.three,
  },
});
