import { View } from 'react-native';

import { Row, Segmented, Stepper, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useApp } from '@/lib/app-context';
import { DEFAULT_PASS, type RecallMode } from '@/lib/recall';
import { getWriteStrings } from '@/lib/write-strings';

/** Word-for-word or by-meaning checking for a subject, plus the score needed to count a line as learnt. */
export function RecallModePicker({
  mode,
  pass,
  onChange,
}: {
  mode: RecallMode;
  pass: number;
  onChange: (next: { mode: RecallMode; pass: number }) => void;
}) {
  const { settings } = useApp();
  const w = getWriteStrings(settings.language, settings.gender);
  return (
    <View style={{ gap: Spacing.two }}>
      <Segmented
        options={(['verbatim', 'meaning'] as const).map((m) => ({ value: m, label: w.modes[m] }))}
        value={mode}
        onChange={(m) => onChange({ mode: m, pass: DEFAULT_PASS[m] })}
      />
      <Txt variant="caption" muted>
        {w.modeHints[mode]}
      </Txt>
      <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt variant="caption">{w.passLabel}</Txt>
        <Stepper value={pass} min={60} max={100} step={5} format={(v) => `${v}%`} onChange={(v) => onChange({ mode, pass: v })} />
      </Row>
    </View>
  );
}
