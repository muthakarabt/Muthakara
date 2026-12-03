import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Icon, Row, Txt, haptic } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useApp, useDirection } from '@/lib/app-context';
import { addDays, todayStr } from '@/lib/srs';

/** First day of the month of a YYYY-MM-DD date, as YYYY-MM-01. */
function monthOf(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(y, m - 1 + by, 1, 12);
  return todayStr(d);
}

/**
 * A month calendar to pick a day (today or later, up to `maxDays` ahead). No extra library:
 * it works the same on the phone and on the web.
 */
export function DatePicker({
  value,
  onChange,
  maxDays = 365,
}: {
  value: string;
  onChange: (date: string) => void;
  maxDays?: number;
}) {
  const { settings } = useApp();
  const d = useDirection();
  const c = useTheme();
  const today = todayStr();
  const last = addDays(today, maxDays);
  const [month, setMonth] = useState(monthOf(value || today));
  const locale = settings.language === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB';

  const [y, m] = month.split('-').map(Number);
  const first = new Date(y, m - 1, 1, 12);
  const daysInMonth = new Date(y, m, 0, 12).getDate();
  // Weeks start on Sunday (0).
  const lead = first.getDay();
  const cells: (string | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => addDays(month, i)),
  ];
  while (cells.length % 7) cells.push(null);

  let title = month.slice(0, 7);
  let weekdays = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
  try {
    title = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(first);
    const sunday = new Date(2026, 0, 4, 12); // a Sunday
    weekdays = Array.from({ length: 7 }, (_, i) =>
      new Intl.DateTimeFormat(locale, { weekday: 'narrow' }).format(new Date(sunday.getTime() + i * 86_400_000)),
    );
  } catch {
    // Without Intl the plain numbers above are shown.
  }

  const canBack = month > monthOf(today);
  const canNext = shiftMonth(month, 1) <= last;
  const arrow = (dir: -1 | 1, enabled: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={dir < 0 ? 'previous month' : 'next month'}
      disabled={!enabled}
      hitSlop={8}
      onPress={() => setMonth(shiftMonth(month, dir))}
      style={{ opacity: enabled ? 1 : 0.3, padding: 6 }}>
      <Icon name={(dir < 0) === d.rtl ? 'chevron-forward' : 'chevron-back'} color={c.primary} />
    </Pressable>
  );

  return (
    <View style={{ gap: Spacing.two }}>
      <Row style={{ justifyContent: 'space-between' }}>
        {arrow(-1, canBack)}
        <Txt bold>{title}</Txt>
        {arrow(1, canNext)}
      </Row>
      <View style={{ flexDirection: d.row, flexWrap: 'wrap' }}>
        {weekdays.map((w, i) => (
          <View key={`w${i}`} style={{ width: `${100 / 7}%`, alignItems: 'center', paddingVertical: 4 }}>
            <Txt variant="caption" muted>
              {w}
            </Txt>
          </View>
        ))}
        {cells.map((day, i) => {
          if (!day) return <View key={`e${i}`} style={{ width: `${100 / 7}%`, aspectRatio: 1 }} />;
          const enabled = day >= today && day <= last;
          const selected = day === value;
          return (
            <View key={day} style={{ width: `${100 / 7}%`, aspectRatio: 1, padding: 2 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={day}
                accessibilityState={{ selected, disabled: !enabled }}
                disabled={!enabled}
                onPress={() => {
                  haptic();
                  onChange(day);
                }}
                style={({ pressed }) => ({
                  flex: 1,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: Radius.medium,
                  backgroundColor: selected ? c.primary : day === today ? c.primarySoft : 'transparent',
                  opacity: !enabled ? 0.3 : pressed ? 0.7 : 1,
                })}>
                <Txt bold={selected} color={selected ? '#fff' : undefined}>
                  {Number(day.slice(8))}
                </Txt>
              </Pressable>
            </View>
          );
        })}
      </View>
    </View>
  );
}
