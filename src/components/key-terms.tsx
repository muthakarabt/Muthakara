import { View } from 'react-native';

import { Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { parseKeywords } from '@/lib/keywords';
import { detectLanguage } from '@/lib/text';

/** Key terms, each in full with its short definition under it (older notes: just the terms). */
export function KeyTerms({ text }: { text: string }) {
  const terms = parseKeywords(text);
  const dir = detectLanguage(text) === 'ar' ? 'rtl' : 'ltr';
  return (
    <View style={{ gap: Spacing.three }}>
      {terms.map((t, i) => (
        <View key={i} style={{ gap: 2 }}>
          <Txt variant="heading" dir={dir}>
            {t.term}
          </Txt>
          {t.definition ? <Txt dir={dir}>{t.definition}</Txt> : null}
        </View>
      ))}
    </View>
  );
}
