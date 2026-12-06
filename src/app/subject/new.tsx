import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useRef, useState } from 'react';

import { RecallModePicker } from '@/components/recall-mode-picker';
import { Button, Input, Screen, Section } from '@/components/ui';
import { useApp } from '@/lib/app-context';
import { createSubject, setRecallPrefs } from '@/lib/db';
import { DEFAULT_PASS, type RecallMode } from '@/lib/recall';
import { getWriteStrings } from '@/lib/write-strings';

/** Titles of religious subjects, learnt word for word. */
const RELIGIOUS = /إسلامي|اسلامي|فقه|عقيدة|توحيد|تفسير|حديث|سيرة|قرآن|قران|islam|fiqh|aqeedah|tafsir|hadith/i;

export default function NewSubject() {
  const db = useSQLiteContext();
  const { s, settings } = useApp();
  const w = getWriteStrings(settings.language, settings.gender);
  const [recall, setRecall] = useState<{ mode: RecallMode; pass: number }>({ mode: 'meaning', pass: DEFAULT_PASS.meaning });
  const [title, setTitle] = useState('');
  // Once the student picks a mode, the title no longer changes it.
  const picked = useRef(false);

  // Set on the first tap and kept until the screen closes, so a double tap creates one subject.
  const creating = useRef(false);

  const create = async () => {
    if (!title.trim() || creating.current) return;
    creating.current = true;
    try {
      const id = await createSubject(db, title.trim());
      await setRecallPrefs(db, id, recall);
      router.replace(`/subject/${id}`);
    } catch (e) {
      creating.current = false;
      throw e;
    }
  };

  return (
    <Screen
      title={s.newSubject}
      footer={<Button title={s.create} icon="add-circle-outline" onPress={create} disabled={!title.trim()} />}>
      <Input
        label={s.subjectTitle}
        placeholder={s.subjectPlaceholder}
        value={title}
        onChangeText={(t) => {
          setTitle(t);
          if (picked.current) return;
          // Religious texts are learnt word for word (95% needed); the rest by meaning.
          setRecall(RELIGIOUS.test(t) ? { mode: 'verbatim', pass: 95 } : { mode: 'meaning', pass: DEFAULT_PASS.meaning });
        }}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={create}
      />
      <Section title={w.modeTitle}>
        <RecallModePicker
          mode={recall.mode}
          pass={recall.pass}
          onChange={(next) => {
            picked.current = true;
            setRecall(next);
          }}
        />
      </Section>
    </Screen>
  );
}
