import type { Language } from '@/lib/db';
import type { Gender } from '@/lib/i18n';
import type { Level, RecallMode } from '@/lib/recall';

/** Text for the write-to-memorise screens, kept apart from i18n.ts so the two can change independently. */
function arabic(f: boolean) {
  const g = (m: string, fem: string) => (f ? fem : m);
  return {
    title: 'احفظ بالكتابة',
    reviewTitle: 'ثبّت بالكتابة',
    startWriting: g('احفظ بالكتابة', 'احفظي بالكتابة'),
    session: g('جلسة كتابة', 'جلسة كتابة'),
    sessionHint: 'يبدأ بالمراجعات المستحقة، وبعدها مقطع جديد.',
    noText: 'هذا المقطع ما فيه نص. أضف النص من صفحة المقطع أول.',
    nothingToDo: 'ما عندك شي للكتابة الحين. كل شي مثبت 🌿',
    lineOf: (i: number, n: number) => `سطر ${i} من ${n}`,
    levels: {
      copy: g('انسخه بالكتابة', 'انسخيه بالكتابة'),
      hint: g('اكتبه من أول الحروف', 'اكتبيه من أول الحروف'),
      recall: g('اكتبه من ذاكرتك', 'اكتبيه من ذاكرتك'),
    } as Record<Level, string>,
    levelHint: {
      copy: 'السطر قدامك. اكتبه بيدك حرف حرف، لا تلصق.',
      hint: 'ما يظهر غير أول حرف من كل كلمة.',
      recall: 'السطر مخفي. اكتبه من ذاكرتك.',
    } as Record<Level, string>,
    hidden: 'السطر مخفي',
    placeholder: g('اكتب هنا…', 'اكتبي هنا…'),
    check: 'صحّح',
    pasteBlocked: 'اللصق مقفل هنا. الكتابة بيدك هي اللي تثبّت الحفظ.',
    gotWords: (m: number, t: number) => `أصبت ${m} من ${t} كلمة`,
    extraWords: (n: number) => (n === 1 ? 'وزدت كلمة وحدة' : `وزدت ${n} كلمات`),
    legend: 'أخضر صح · أصفر قريب · أحمر غلط · مشطوب زيادة · باهت ناقص',
    expected: 'الصح:',
    original: 'السطر الأصلي',
    checkingMeaning: 'Claude يتأكد من المعنى…',
    meaningOk: 'المعنى صحيح حسب Claude',
    meaningNo: 'المعنى ناقص حسب Claude',
    meaningFailed: 'ما قدرنا نسأل Claude، اعتمدنا على النسبة بس.',
    passed: 'ممتاز! انتقلت للمرحلة اللي بعدها',
    stay: g('قربت. جرّب مرة ثانية بنفس المرحلة', 'قربتي. جرّبي مرة ثانية بنفس المرحلة'),
    stepBack: g('نرجع خطوة عشان يثبت', 'نرجع خطوة عشان يثبت'),
    learnt: 'حفظت السطر!',
    sayAloudTitle: g('قله بصوتك مرتين', 'قوليه بصوتك مرتين'),
    sayAloudBody: 'النطق بصوت يثبّت الحفظ أكثر من القراءة بصمت.',
    listen: 'اسمعه',
    saidIt: g('قلته ✓', 'قلته ✓'),
    next: 'التالي',
    tryAgain: 'حاول مرة ثانية',
    doneLearn: (when: string) => `خلصت المقطع! يرجع لك للمراجعة ${when}.`,
    doneReview: (p: number) => `خلصت المراجعة. متوسطك ${p}%`,
    nextItem: 'المقطع اللي بعده',
    finish: 'إنهاء',
    modeTitle: 'طريقة التصحيح',
    passLabel: 'النسبة المطلوبة عشان ينحسب محفوظ',
    modes: { verbatim: 'حرفي', meaning: 'بالمعنى' } as Record<RecallMode, string>,
    modeHints: {
      verbatim: 'للأدعية والقرآن والشعر والمتون: تحفظه بالتكرار والتسميع بدون أسئلة، وكل كلمة لازم تكون نفسها. التشكيل والهمزات ما تفرق.',
      meaning: 'للمحاضرات والتعريفات والمفاهيم: مع كلمات مفتاحية وأسئلة، ويسامح في الصيغة، ولو النتيجة مو واضحة يسأل Claude عن المعنى.',
    } as Record<RecallMode, string>,
    reviewBadge: 'مراجعة',
    newBadge: 'جديد',
  };
}

type WriteDict = ReturnType<typeof arabic>;

function english(): WriteDict {
  return {
    title: 'Write to memorise',
    reviewTitle: 'Review by writing',
    startWriting: 'Write to memorise',
    session: 'Writing session',
    sessionHint: 'Due reviews first, then one new part.',
    noText: 'This part has no text yet. Add it on the part screen first.',
    nothingToDo: 'Nothing to write right now. All settled 🌿',
    lineOf: (i, n) => `Line ${i} of ${n}`,
    levels: { copy: 'Copy it by typing', hint: 'Type it from first letters', recall: 'Type it from memory' },
    levelHint: {
      copy: 'The line is shown. Type it yourself, no pasting.',
      hint: 'Only the first letter of each word is shown.',
      recall: 'The line is hidden. Type it from memory.',
    },
    hidden: 'Line hidden',
    placeholder: 'Type here…',
    check: 'Check',
    pasteBlocked: 'Pasting is off here. Typing it yourself is what makes it stick.',
    gotWords: (m, t) => `You got ${m} of ${t} words`,
    extraWords: (n) => (n === 1 ? 'and added 1 word' : `and added ${n} words`),
    legend: 'green right · yellow near · red wrong · struck extra · faded missing',
    expected: 'Right:',
    original: 'Original line',
    checkingMeaning: 'Claude is checking the meaning…',
    meaningOk: 'Claude says the meaning is right',
    meaningNo: 'Claude says the meaning is incomplete',
    meaningFailed: "Couldn't reach Claude, so only the score counts.",
    passed: 'Great! On to the next step',
    stay: 'Close. Try again at the same step',
    stepBack: 'One step back so it sticks',
    learnt: 'Line learnt!',
    sayAloudTitle: 'Say it out loud twice',
    sayAloudBody: 'Saying it aloud makes it stick better than reading silently.',
    listen: 'Listen',
    saidIt: 'Said it ✓',
    next: 'Next',
    tryAgain: 'Try again',
    doneLearn: (when) => `Part done! It comes back for review ${when}.`,
    doneReview: (p) => `Review done. Your average: ${p}%`,
    nextItem: 'Next part',
    finish: 'Finish',
    modeTitle: 'How answers are checked',
    passLabel: 'Score needed to count as learnt',
    modes: { verbatim: 'Word for word', meaning: 'By meaning' },
    modeHints: {
      verbatim: 'For duas, Quran, poetry and set texts: learnt by repetition and recitation with no questions, and every word must match. Diacritics and hamza forms are ignored.',
      meaning: 'For lectures, definitions and concepts: with key words and questions; wording can differ, and when the score is unclear Claude checks the meaning.',
    },
    reviewBadge: 'Review',
    newBadge: 'New',
  };
}

export type WriteStrings = WriteDict;

export function getWriteStrings(lang: Language, gender: Gender): WriteStrings {
  return lang === 'en' ? english() : arabic(gender === 'f');
}
