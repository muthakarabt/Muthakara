import { Segmented } from '@/components/ui';
import { useApp } from '@/lib/app-context';

/** Slower / normal / faster read-aloud speed, shown next to every listen button. */
export function ListenSpeed() {
  const { s, settings, updateSettings } = useApp();
  return (
    <Segmented
      options={[
        { value: 0.75, label: s.speedSlow },
        { value: 1, label: s.speedNormal },
        { value: 1.25, label: s.speedFast },
      ]}
      value={settings.listenSpeed ?? 1}
      onChange={(v) => updateSettings({ listenSpeed: v })}
    />
  );
}
