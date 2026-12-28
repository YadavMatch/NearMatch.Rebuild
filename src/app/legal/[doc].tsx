import { useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet } from 'react-native';

import { EmptyState } from '@/components/screen-state';
import { ThemedText } from '@/components/themed-text';
import { APP_NAME } from '@/constants/app';
import { Fonts, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { APPLE_STANDARD_EULA_URL, PRIVACY_POLICY_URL, openLegalUrl } from '@/lib/purchases';

const SUPPORT_EMAIL = 'getsupport@nearmatch.in';

const DOCS: Record<string, { title: string; body: string[] }> = {
  privacy: {
    title: 'Privacy Policy',
    body: [
      `This Privacy Policy explains what personal data ${APP_NAME} collects, how it is used, and the controls you have over it.`,
      '1. Information we collect: When you create an account, we store your email address for sign-in and your date of birth (kept private solely to enforce our 18+ requirement and calculate your displayed age — never shown to other users). You may also provide your first name, job title, neighbourhood label, bio, interests, prompt answers, avatar emoji, and an optional profile photo.',
      '2. Location & proximity: If you grant location permission, your coordinates are stored in a private owner-only record and rounded to an approximate 1 km grid. Coordinates are never exposed to other members; Discovery only displays coarse proximity labels within your chosen range.',
      '3. Activity, safety & notifications: When signed in, we store your swipes, matches, chat messages, blocks, reports, and (if enabled) your push token. If you browse with "Skip for now", sample data and test swipes stay on your device only.',
      '4. Storage & sharing: Account data and private profile photos are hosted on Supabase with row-level security. Profile photos use short-lived signed links accessible only to signed-in members. We do not sell your personal data or run third-party ad trackers.',
      `5. Your rights & deletion: You can update your profile or location anytime in the app. Use Settings → Withdraw consent to hide your profile from Discovery and sign out, or Settings → Delete account to permanently erase your profile, photos, swipes, matches, and messages. You can also contact ${SUPPORT_EMAIL} for data requests.`,
    ],
  },
  terms: {
    title: 'Terms & Conditions',
    body: [
      `By creating an account or using ${APP_NAME}, you agree to these terms.`,
      `1. 18+ eligibility: You must be at least 18 years old to use ${APP_NAME}. Misrepresenting your age or identity is prohibited.`,
      '2. Acceptable behaviour: Treat other members with respect. Harassment, hate speech, threats, impersonation, underage accounts, explicit abuse, spam, or scams are strictly prohibited.',
      '3. Reporting & blocking: You can block or report any profile or conversation inside the app. Blocking takes effect immediately so the blocked person cannot view your profile, match with you, or message you. Reports are reviewed and may lead to account removal.',
      `4. Subscriptions & billing: Optional ${APP_NAME} Premium subscriptions (1 Week, 1 Month, and 3 Months) are billed through your Apple ID (or Google Play) account at confirmation of purchase and automatically renew unless cancelled at least 24 hours before the end of the current period. You can manage or cancel your subscription anytime in your App Store Account Settings.`,
      `5. Enforcement & contact: We reserve the right to restrict or terminate accounts that violate these terms. Questions can be sent to ${SUPPORT_EMAIL}.`,
    ],
  },
  'data-request': {
    title: 'Data request / support',
    body: [
      `You can manage most privacy and account actions directly inside ${APP_NAME}:`,
      '• Update your name, bio, interests, prompts, or photo anytime in Edit profile.',
      '• Stop matching and hide your profile from Discovery via Settings → Withdraw consent.',
      '• Permanently delete your account, profile, photos, swipes, matches, and messages via Settings → Delete account.',
      `For data access, correction, deletion follow-ups, safety concerns, or general support, email ${SUPPORT_EMAIL} from (or referencing) the email address registered to your ${APP_NAME} account.`,
    ],
  },
};

export default function LegalScreen() {
  const { doc } = useLocalSearchParams<{ doc: string }>();
  const theme = useTheme();
  const content = DOCS[doc];

  if (!content) {
    return <EmptyState emoji="📄" title="Not found" body="That page does not exist." />;
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={styles.content}>
      <ThemedText style={styles.title} accessibilityRole="header">
        {content.title}
      </ThemedText>

      {content.body.map((paragraph) => (
        <ThemedText key={paragraph.slice(0, 24)} style={styles.paragraph}>
          {paragraph}
        </ThemedText>
      ))}

      {doc === 'terms' ? (
        <Pressable
          onPress={() => {
            openLegalUrl(APPLE_STANDARD_EULA_URL).catch(() => {});
          }}
          accessibilityRole="link"
          accessibilityLabel="Read Apple Standard End User License Agreement (EULA)">
          <ThemedText style={[styles.externalLink, { color: theme.accent }]}>
            View Apple Standard Terms of Use (EULA) ↗
          </ThemedText>
        </Pressable>
      ) : null}

      {doc === 'privacy' ? (
        <Pressable
          onPress={() => {
            openLegalUrl(PRIVACY_POLICY_URL).catch(() => {});
          }}
          accessibilityRole="link"
          accessibilityLabel="View full Privacy Policy at nearmatch.in">
          <ThemedText style={[styles.externalLink, { color: theme.accent }]}>
            View full Privacy Policy on nearmatch.in ↗
          </ThemedText>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: Spacing.three,
    gap: Spacing.three,
    paddingBottom: Spacing.six,
  },
  title: {
    fontFamily: Fonts.rounded,
    fontSize: 30,
    lineHeight: 38,
    fontWeight: '700',
  },
  paragraph: {
    fontFamily: Fonts.rounded,
    fontSize: 17,
    lineHeight: 25,
    fontWeight: '500',
  },
  externalLink: {
    fontFamily: Fonts.rounded,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
});
