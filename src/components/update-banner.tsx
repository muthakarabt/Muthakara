import { useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Icon, Row, Txt, useElevation } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/lib/app-context';
import { useNewVersion } from '@/lib/use-new-version';

/**
 * A small card at the bottom when a newer version is live. It never reloads by
 * itself or blocks the screen: the student finishes what they are doing and
 * taps Update, or closes the card for now.
 */
export function UpdateBanner() {
  const step = useNewVersion();
  const [closed, setClosed] = useState(false);
  const { s } = useApp();
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const lift = useElevation(2);
  if (Platform.OS !== 'web') return null;
  if (step === 'holding') {
    // Past the grace time: say what is happening and wait; the app refreshes once the student is quiet.
    return (
      <View
        pointerEvents="auto"
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12, backgroundColor: c.background }}>
        <Icon name="sparkles" size={40} color={c.primary} />
        <Txt bold center>{s.updateWaitTitle}</Txt>
        <Txt variant="caption" muted center>{s.updateWaitBody}</Txt>
      </View>
    );
  }
  if (step !== 'banner' || closed) return null;
  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + Spacing.three, alignItems: 'center' }}>
      <View
        style={[
          lift,
          {
            width: '92%',
            maxWidth: 520,
            backgroundColor: c.cardSolid,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: c.border,
            padding: Spacing.three,
            gap: Spacing.two,
          },
        ]}>
        <Row align="flex-start">
          <Icon name="sparkles" color={c.primary} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt bold>{s.updateBanner}</Txt>
            <Txt variant="caption" muted>
              {s.updateBannerHint}
            </Txt>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={s.updateLater} onPress={() => setClosed(true)} hitSlop={10}>
            <Icon name="close" size={20} color={c.textSecondary} />
          </Pressable>
        </Row>
        <Button small icon="refresh" title={s.updateNow} onPress={() => window.location.reload()} />
      </View>
    </View>
  );
}
