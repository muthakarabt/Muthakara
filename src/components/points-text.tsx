import type { ComponentProps } from 'react';
import { Text } from 'react-native';

import { Txt } from '@/components/ui';
import { Font } from '@/constants/theme';
import { emphasis, splitPoints } from '@/lib/points';

/** A passage with each counted point on its own line, and its headings, labels and point numbers in bold. */
export function PointsText({ text, ...rest }: { text: string } & Omit<ComponentProps<typeof Txt>, 'children'>) {
  return (
    <Txt {...rest}>
      {emphasis(splitPoints(text)).map((p, i) =>
        p.bold ? (
          <Text key={i} style={{ fontFamily: Font.bold }}>
            {p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </Txt>
  );
}
