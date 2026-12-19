import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useRef, useState } from 'react';

import { RecallModePicker } from '@/components/recall-mode-picker';
import { Button, Input, Screen, Section } from '@/components/ui';
import { useApp } from '@/lib/app-context';
import { createSubject, setRecallPrefs } from '@/lib/db';
import { DEFAULT_PASS, type RecallMode } from '@/lib/recall';
import { getWriteStrings } from '@/lib/write-strings';

export default function NewSubject() {
  const db = useSQLiteContext();
  // Set by the home card "add your first lesson": how to add content right after the subject exists.
  const { start } = useLocalSearchParams<{ start?: string }>();
  const { s, settings } = useApp();
  const w = getWriteStrings(settings.language, settings.gender);
  const [recall, setRecall] = useState<{ mode: RecallMode; pass: number }>({ mode: 'meaning', pass: DEFAULT_PASS.meaning });
  const [title, setTitle] = useState('');
  // A religious subject is learnt word for word, and the student marks it.
  const [religious, setReligious] = useState(false);

  // Set on the first tap and kept until the screen closes, so a double tap creates one subject.
  const creating = useRef(false);

  const create = async () => {
    if (!title.trim() || creating.current) return;
    creating.current = true;
    try {
      const id = await createSubject(db, title.trim());
      await setRecallPrefs(db, id, recall);
      router.replace(start ? `/subject/${id}?start=${start}` : `/subject/${id}`);
    } catch (e) {
      creating.current = false;
      throw e;
    }
  };

  return (
    <Screen
      title={s.newSubjectTitle}
      footer={<Button title={s.create} icon="add-circle-outline" onPress={create} disabled={!title.trim()} />}>
      <Input
        label={s.subjectTitle}
        placeholder={s.subjectPlaceholder}
        value={title}
        onChangeText={setTitle}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={create}
      />
      <Section title={w.modeTitle}>
        <Button
          variant={religious ? 'accent' : 'secondary'}
          small
          icon="book-outline"
          title={s.religiousSubject}
          onPress={() => {
            const on = !religious;
            setReligious(on);
            setRecall(on ? { mode: 'verbatim', pass: DEFAULT_PASS.verbatim } : { mode: 'meaning', pass: DEFAULT_PASS.meaning });
          }}
        />
        <RecallModePicker mode={recall.mode} pass={recall.pass} onChange={setRecall} />
      </Section>
    </Screen>
  );
}
