import { Text, View } from 'react-native';

import { Font, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Token } from '@/lib/recall';

/** One word of a recall check: green right, yellow near, red wrong, struck extra, faded missing. */
export function TokenChip({ token }: { token: Token }) {
  const c = useTheme();
  const colors: Record<Token['status'], { fg: string; bg: string }> = {
    right: { fg: c.primary, bg: c.primarySoft },
    near: { fg: c.warning, bg: c.warningSoft },
    wrong: { fg: c.danger, bg: c.dangerSoft },
    extra: { fg: c.danger, bg: 'transparent' },
    missing: { fg: c.textSecondary, bg: 'transparent' },
  };
  const { fg, bg } = colors[token.status];
  const showExpected = (token.status === 'wrong' || token.status === 'near') && token.expected;
  return (
    <View
      style={{
        backgroundColor: bg,
        borderRadius: Radius.small,
        paddingHorizontal: Spacing.two,
        paddingVertical: 2,
        borderWidth: token.status === 'missing' ? 1 : 0,
        borderStyle: 'dashed',
        borderColor: c.border,
        alignItems: 'center',
      }}>
      <Text
        style={{
          color: fg,
          fontFamily: Font.medium,
          fontSize: 17,
          textDecorationLine: token.status === 'extra' ? 'line-through' : 'none',
          opacity: token.status === 'missing' ? 0.7 : 1,
        }}>
        {token.text}
      </Text>
      {showExpected ? (
        <Text style={{ color: c.textSecondary, fontFamily: Font.regular, fontSize: 12 }}>{token.expected}</Text>
      ) : null}
    </View>
  );
}
