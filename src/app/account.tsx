import { router } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from "react-native";

import {
  Button,
  Card,
  IconBadge,
  Input,
  Row,
  Screen,
  Txt,
  confirmAction,
  notify,
} from "@/components/ui";
import { useAccount } from "@/lib/account";
import { useApp } from "@/lib/app-context";
import { closedSignupFromUrl } from "@/lib/signup-closed";
import { aiAccess, emailSignIn, signupOpen } from "@/lib/supabase";

export default function AccountScreen() {
  const { s, settings } = useApp();
  const account = useAccount();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Closed testing: new accounts may be refused once the limit is reached.
  // Also true when Google just sent us back with a refusal for that reason (see signup-closed.ts).
  const [signupClosed, setSignupClosed] = useState(
    () => Platform.OS === "web" && typeof window !== "undefined" && closedSignupFromUrl(window.location.search, window.location.hash),
  );
  useEffect(() => {
    if (account.signedIn) return;
    signupOpen().then((open) => setSignupClosed((was) => was || open === false));
  }, [account.signedIn]);
  // Clean the address once the refusal has been read.
  useEffect(() => {
    if (Platform.OS !== "web" || typeof window === "undefined") return;
    if (closedSignupFromUrl(window.location.search, window.location.hash)) {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  // Opened before the app was set up (from the welcome screen, or back from Google on a
  // new device): once the first sync is done, carry on to the restored lessons.
  // (Screens only render once the settings are loaded, so this reads the real value.)
  const [freshDevice] = useState(() => !settings.onboarded);
  useEffect(() => {
    if (!freshDevice || !account.signedIn || account.status !== "done") return;
    router.replace(settings.onboarded ? "/" : "/welcome");
  }, [freshDevice, account.signedIn, account.status, settings.onboarded]);

  const run = async (fn: () => Promise<void>, failure: string) => {
    setBusy(true);
    try {
      await fn();
    } catch {
      notify(failure);
    } finally {
      setBusy(false);
    }
  };

  if (!account.available) {
    return (
      <Screen title={s.accountTitle}>
        <Card>
          <Txt muted>{s.accountOptional}</Txt>
        </Card>
      </Screen>
    );
  }

  if (account.loading) {
    return (
      <Screen title={s.accountTitle}>
        <ActivityIndicator />
      </Screen>
    );
  }

  if (account.signedIn) {
    const time = account.lastSync
      ? new Date(account.lastSync).toLocaleTimeString(
          settings.language === "ar" ? "ar" : "en",
          { hour: "numeric", minute: "2-digit" },
        )
      : null;
    return (
      <Screen title={s.accountTitle}>
        <Card>
          <Row>
            <IconBadge icon="cloud-done-outline" tone="primary" />
            <Txt style={{ flex: 1 }}>{s.signedInAs(account.email ?? "")}</Txt>
          </Row>
          <Txt variant="caption" muted>
            {account.status === "syncing"
              ? s.syncing
              : account.status === "error"
                ? s.syncFailed
                : time
                  ? s.syncedAt(time)
                  : ""}
          </Txt>
          <Button
            variant="secondary"
            icon="sync-outline"
            title={s.syncNow}
            loading={account.status === "syncing"}
            onPress={() => account.syncNow()}
          />
        </Card>
        <Card>
          <Txt variant="caption" muted>
            {s.accountPrivacy}
          </Txt>
        </Card>
        <Button
          variant="ghost"
          icon="log-out-outline"
          title={s.signOut}
          disabled={busy}
          onPress={async () => {
            const ok = await confirmAction({
              title: s.signOutConfirmTitle,
              message: s.signOutConfirmBody,
              ok: s.signOut,
              cancel: s.cancel,
            });
            if (!ok) return;
            await run(async () => {
              if (!(await account.signOut())) {
                // The last changes did not reach the account: signing out now would lose them.
                const anyway = await confirmAction({
                  title: s.signOutUnsyncedTitle,
                  message: s.signOutUnsyncedBody,
                  ok: s.signOutAnyway,
                  cancel: s.cancel,
                });
                if (!anyway || !(await account.signOut(true))) return;
              }
              router.replace("/welcome");
            }, s.signInFailed);
          }}
        />
        <Button
          variant="danger"
          icon="trash-outline"
          title={s.deleteAccount}
          disabled={busy}
          onPress={async () => {
            const subscribed = (await aiAccess())?.subscribed === true;
            const ok = await confirmAction({
              title: s.deleteAccountConfirmTitle,
              message: s.deleteAccountConfirmBody + (subscribed ? s.deleteAccountSubscribed : ""),
              ok: s.deleteAccount,
              cancel: s.cancel,
            });
            if (!ok) return;
            await run(async () => {
              await account.deleteAccount();
              router.replace("/welcome");
            }, s.deleteAccountFailed);
          }}
        />
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <Screen title={s.accountTitle}>
        <Card>
          <Row>
            <IconBadge icon="cloud-upload-outline" tone="primary" />
            <Txt style={{ flex: 1 }}>{s.accountPitch}</Txt>
          </Row>
          <Txt variant="caption" muted>
            {s.accountOptional}
          </Txt>
        </Card>

        {signupClosed ? (
          <Card tone="warning">
            <Txt variant="caption">{s.signupClosed}</Txt>
          </Card>
        ) : null}

        <Button
          icon="logo-google"
          title={s.signInGoogle}
          disabled={busy}
          onPress={() => run(account.signInWithGoogle, s.signInFailed)}
        />

        {emailSignIn ? (
          <Card>
            {codeSentTo ? (
              <>
                <Txt>{s.codeSent(codeSentTo)}</Txt>
                <Input
                  label={s.codeLabel}
                  value={code}
                  onChangeText={(v) =>
                    setCode(v.replace(/\D/g, "").slice(0, 6))
                  }
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                  dir="ltr"
                />
                <Button
                  title={s.verifyCode}
                  loading={busy}
                  disabled={code.length < 6}
                  onPress={() =>
                    run(() => account.verifyCode(codeSentTo, code), s.codeWrong)
                  }
                />
                <Button
                  variant="ghost"
                  small
                  title={s.changeEmail}
                  onPress={() => {
                    setCodeSentTo(null);
                    setCode("");
                  }}
                />
              </>
            ) : (
              <>
                <Input
                  label={s.emailLabel}
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoComplete="email"
                  autoCorrect={false}
                  dir="ltr"
                />
                <Button
                  variant="secondary"
                  icon="mail-outline"
                  title={s.sendCode}
                  loading={busy}
                  disabled={!/^\S+@\S+\.\S+$/.test(email.trim())}
                  onPress={() =>
                    run(async () => {
                      await account.sendCode(email);
                      setCodeSentTo(email.trim());
                    }, s.signInFailed)
                  }
                />
              </>
            )}
          </Card>
        ) : null}

        <Txt variant="caption" muted center>
          {s.accountPrivacy}
        </Txt>
      </Screen>
    </KeyboardAvoidingView>
  );
}
