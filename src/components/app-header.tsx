import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { APP_NAME } from '@/constants/app';
import { LOGO_FONT, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** The wordmark header shown on Discover. */
export function AppHeader() {
  const theme = useTheme();

  return (
    <View style={styles.header}>
      <ThemedText
        style={[styles.logo, { color: theme.accent }]}
        accessibilityRole="header"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
        allowFontScaling={false}>
        {APP_NAME}
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingVertical: Spacing.two,
  },
  logo: {
    fontFamily: LOGO_FONT,
    fontSize: 28,
    lineHeight: 40,
    flexShrink: 1,
  },
});
