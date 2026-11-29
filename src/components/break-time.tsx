/**
 * Study timer with breaks: after a block of focused study (30 minutes by default)
 * a break comes up (10 minutes by default). Both lengths are in Settings.
 *
 * The break screen suggests a quiet rest away from the phone: Dewar et al. (2012)
 * found that a few minutes of quiet, wakeful rest right after learning, with nothing
 * new coming in, helps the memory settle. When the break ends a sound plays, and on
 * the phone app a notification arrives in case the phone was put away.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';

import { Button, Card, GradientCard, Icon, Screen, Txt, haptic } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useApp } from '@/lib/app-context';
import { cancelNotification, scheduleBreakEnd } from '@/lib/reminders';
import { playSound } from '@/lib/sound';

/** Breaks for a study screen, using the lengths from Settings. `force` turns them on even if switched off (exam cram). */
export function useBreaks(force = false) {
  const { settings } = useApp();
  const enabled = force || settings.breaksEnabled;
  const focusMs = Math.max(5, settings.focusMinutes) * 60_000;
  const [start, setStart] = useState(() => Date.now());
  const [now, setNow] = useState(() => Date.now());
  const [onBreak, setOnBreak] = useState(false);

  useEffect(() => {
    if (!enabled || onBreak) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [enabled, onBreak]);

  /** Call after each answer: starts the break once the study block is over (never mid-question). */
  const check = useCallback(() => {
    if (enabled && Date.now() - start >= focusMs) setOnBreak(true);
  }, [enabled, start, focusMs]);

  const resume = useCallback(() => {
    const t = Date.now();
    setStart(t);
    setNow(t);
    setOnBreak(false);
  }, []);

  const minutesLeft = () => Math.max(1, Math.ceil((focusMs - (now - start)) / 60_000));

  return { enabled, onBreak, check, resume, minutesLeft };
}

export function BreakScreen({ onDone }: { onDone: () => void }) {
  const { s, settings } = useApp();
  const breakMs = Math.max(1, settings.breakMinutes) * 60_000;
  const [end] = useState(() => Date.now() + breakMs);
  const [left, setLeft] = useState(breakMs);
  const notification = useRef<string | null>(null);

  useEffect(() => {
    let alive = true;
    scheduleBreakEnd(Math.round(breakMs / 1000), s.breakOver, s.breakNotifyBody)
      .then((id) => {
        if (alive) notification.current = id;
        else cancelNotification(id);
      })
      .catch(() => {});
    return () => {
      alive = false;
      cancelNotification(notification.current).catch(() => {});
    };
  }, [breakMs, s.breakOver, s.breakNotifyBody]);

  useEffect(() => {
    const t = setInterval(() => {
      const ms = Math.max(0, end - Date.now());
      setLeft(ms);
      if (ms === 0) {
        clearInterval(t);
        playSound('complete');
        haptic('success');
      }
    }, 1000);
    return () => clearInterval(t);
  }, [end]);

  const over = left === 0;
  const secs = Math.ceil(left / 1000);
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;

  return (
    <Screen title={s.breakTitle} contentStyle={{ flexGrow: 1, justifyContent: 'center' }}>
      <Animated.View entering={ZoomIn.springify()}>
        <GradientCard style={{ alignItems: 'center' }}>
          <Icon name={over ? 'sunny' : 'cafe'} size={56} color="#FFD08A" />
          <Txt variant="title" color="#fff" center>
            {over ? s.breakOver : s.breakTitle}
          </Txt>
          {!over ? (
            <>
              <Txt color="#ffffffdd" center>
                {s.breakBody(settings.focusMinutes, settings.breakMinutes)}
              </Txt>
              <Txt color="#fff" center style={{ fontSize: 44, lineHeight: 56, direction: 'ltr' }}>
                {clock}
              </Txt>
            </>
          ) : null}
        </GradientCard>
      </Animated.View>
      {!over ? (
        <Card>
          <View style={{ gap: Spacing.one }}>
            <Txt bold>{s.quietRestTitle}</Txt>
            <Txt variant="caption" muted>
              {s.quietRestBody}
            </Txt>
          </View>
        </Card>
      ) : null}
      {over ? (
        <Button icon="play" title={s.breakResume} onPress={onDone} />
      ) : (
        <Button variant="ghost" icon="play-skip-forward-outline" title={s.breakSkip} onPress={onDone} />
      )}
    </Screen>
  );
}
