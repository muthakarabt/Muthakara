import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Platform } from 'react-native';

import { Button, Card, Txt, confirmAction, notify } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useApp } from '@/lib/app-context';
import { BackupError, backupFileName, makeBackup, parseBackup, restoreBackup } from '@/lib/backup';

/** Save everything to a file, or bring a saved file back. Works without an account. */
export function BackupCard() {
  const db = useSQLiteContext();
  const { s } = useApp();
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const json = JSON.stringify(await makeBackup(db), null, 1);
      const name = backupFileName();
      if (Platform.OS === 'web') {
        const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      } else {
        const file = new File(Paths.cache, name);
        if (file.exists) file.delete();
        file.create();
        file.write(json);
        await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: s.backupSave });
      }
    } catch {
      notify(s.backupFailed);
    } finally {
      setBusy(false);
    }
  };

  const restore = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ['application/json', '*/*'], copyToCacheDirectory: true });
    if (res.canceled || !res.assets[0]) return;
    setBusy(true);
    try {
      const uri = res.assets[0].uri;
      const text = Platform.OS === 'web' ? await (await fetch(uri)).text() : await new File(uri).text();
      const backup = parseBackup(text);
      const ok = await confirmAction({
        title: s.backupRestore,
        message: s.backupRestoreConfirm(backup.subjects.length),
        ok: s.backupRestore,
        cancel: s.cancel,
      });
      if (!ok) return;
      const done = await restoreBackup(db, backup);
      notify(s.backupRestored(done.subjects, done.pages));
    } catch (e) {
      notify(e instanceof BackupError ? s.backupNotValid : s.backupFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ gap: Spacing.two }}>
      <Txt variant="caption" muted>
        {s.backupHint}
      </Txt>
      <Button icon="download-outline" title={s.backupSave} onPress={save} disabled={busy} />
      <Button variant="secondary" icon="cloud-upload-outline" title={s.backupRestore} onPress={restore} disabled={busy} />
    </Card>
  );
}
