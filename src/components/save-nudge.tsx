import { useState } from "react";
import { Modal, Pressable, View } from "react-native";
import { router } from "expo-router";
import { useSQLiteContext } from "expo-sqlite";

import { Button, Txt } from "@/components/ui";
import { Spacing } from "@/constants/theme";
import { useTheme } from "@/hooks/use-theme";
import { useAccount } from "@/lib/account";
import { useApp } from "@/lib/app-context";
import { SAVE_NUDGE_KEY, shouldNudge } from "@/lib/save-nudge";
import { getSyncState, setSyncState } from "@/lib/sync";

/**
 * Wraps a save. The first time a student without an account saves, a card suggests signing in;
 * "continue" saves right away, and the card is never shown again on this device.
 */
export function useSaveNudge() {
  const db = useSQLiteContext();
  const account = useAccount();
  const [pending, setPending] = useState<null | (() => void | Promise<void>)>(
    null,
  );

  const guard = async (proceed: () => void | Promise<void>) => {
    const shownBefore = (await getSyncState(db, SAVE_NUDGE_KEY)) === "1";
    if (
      !shouldNudge({
        available: account.available,
        loading: account.loading,
        signedIn: account.signedIn,
        shownBefore,
      })
    ) {
      return proceed();
    }
    setPending(() => proceed);
  };

  const card = pending ? (
    <SaveNudgeCard
      onSignIn={async () => {
        await setSyncState(db, SAVE_NUDGE_KEY, "1");
        setPending(null);
        router.push("/account");
      }}
      onContinue={async () => {
        const run = pending;
        await setSyncState(db, SAVE_NUDGE_KEY, "1");
        setPending(null);
        await run();
      }}
    />
  ) : null;

  return { guard, card };
}

function SaveNudgeCard({
  onSignIn,
  onContinue,
}: {
  onSignIn: () => void;
  onContinue: () => void;
}) {
  const { s } = useApp();
  const c = useTheme();
  return (
    <Modal transparent animationType="fade" onRequestClose={onContinue}>
      <Pressable
        style={{
          flex: 1,
          backgroundColor: "rgba(0,0,0,0.35)",
          justifyContent: "center",
          padding: Spacing.four,
        }}
        onPress={onContinue}
      >
        <Pressable
          onPress={() => {}}
          style={{
            backgroundColor: c.cardSolid,
            borderRadius: 18,
            padding: Spacing.four,
            gap: Spacing.three,
            borderWidth: 1,
            borderColor: c.border,
          }}
        >
          <Txt variant="heading">{s.saveNudgeTitle}</Txt>
          <Txt variant="caption" muted>
            {s.saveNudgeBody}
          </Txt>
          <View style={{ gap: Spacing.two }}>
            <Button
              icon="log-in-outline"
              title={s.saveNudgeSignIn}
              onPress={onSignIn}
            />
            <Button
              variant="ghost"
              title={s.saveNudgeContinue}
              onPress={onContinue}
            />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
