import type { ClaudeModel } from '@/lib/claude';
import type { Language, Profile } from '@/lib/db';
import { daysBetween } from '@/lib/srs';

export type Gender = 'm' | 'f';

/** The day's AI allowance starts again at midnight UTC; this is that moment on the reader's clock. */
function resetClock(): string {
  const d = new Date(Date.UTC(2026, 0, 1));
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Where people can ask for more, when the owner sets it (EXPO_PUBLIC_SUPPORT_EMAIL). */
const SUPPORT = process.env.EXPO_PUBLIC_SUPPORT_EMAIL ?? '';

/**
 * All user-facing text. Arabic is written in a light Gulf colloquial tone and
 * addresses the reader by gender (طالب / طالبة); English mirrors the same tone.
 * Wording is kept adult so it suits university students as well as school.
 */
function arabic(f: boolean, profile: Profile) {
  // m/f picker for the few words that change.
  const g = (m: string, fem: string) => (f ? fem : m);
  const subjectWord = profile === 'self' ? 'موضوع' : 'مادة';

  return {
    appName: 'مذاكرة',
    tagline: 'شوي كل يوم… ويثبت معك',

    // onboarding
    welcomeTitle: 'أهلاً في مذاكرة',
    welcomeBody: `${g('ذاكر', 'ذاكري')} على راحتك ولو نص صفحة، والتطبيق يرجّعها لك بعد يومين ثم 3 ثم 7 ثم 14 ثم 30 يوم لين تثبت.`,
    whoAreYou: 'وش يوصفك أكثر؟',
    profiles: {
      university: g('طالب جامعي', 'طالبة جامعية'),
      school: g('طالب مدرسة', 'طالبة مدرسة'),
      self: g('أتعلم لنفسي', 'أتعلم لنفسي'),
    } as Record<Profile, string>,
    profileHints: {
      university: 'محاضرات، ملخصات، مراجع',
      school: 'كتب ودروس ومراجعة اختبارات',
      self: 'كتب، لغات، أي شيء تبي تحفظه',
    } as Record<Profile, string>,
    iAm: 'أنا',
    male: 'طالب',
    female: 'طالبة',
    askName: 'اسمك',
    namePlaceholder: g('اكتب اسمك', 'اكتبي اسمك'),
    chooseLanguage: 'اللغة',
    start: 'يلّا نبدأ',

    // greetings
    goodMorning: 'صباح الخير',
    goodEvening: 'مساء الخير',

    // a newer version went live while the app is open (never forced: the student reloads when ready)
    updateBanner: 'فيه تحديث جديد',
    updateBannerHint: g('كمّل شغلك، ولما تخلص اضغط "حدّث".', 'كمّلي شغلك، ولما تخلصين اضغطي "حدّث".'),
    updateNow: 'حدّث',
    saveNudgeTitle: 'تبي دروسك ما تضيع؟',
    saveNudgeBody: 'سجّل دخول عشان تنحفظ موادك في حسابك، وتفتحها من أي جهاز. تقدر تكمل بدون حساب، بس دروسك تبقى على هذا الجهاز.',
    saveNudgeSignIn: 'سجّل دخول',
    saveNudgeContinue: 'كمّل بدون حساب',
    updateLater: 'بعدين',
    updateWaitTitle: 'التطبيق بيتحدّث الحين',
    updateWaitBody: 'انتظر لحظة، بيرجع يفتح على النسخة الجديدة بعد ما تقف عن الكتابة. ما راح يضيع شي.',

    // home
    todayGoal: 'هدف اليوم',
    minutesOf: (done: number, goal: number) => `${done} من ${goal} دقيقة`,
    streakDays: (n: number) =>
      n === 0 ? g('ابدأ سلسلتك اليوم', 'ابدئي سلسلتك اليوم') : n === 1 ? 'يوم واحد متتالي' : n === 2 ? 'يومين متتالية' : `${n} أيام متتالية`,
    streakTitle: 'سلسلة الأيام',
    streakLast7: 'آخر ٧ أيام',
    streakTodayDone: g('ذاكرت اليوم، والسلسلة مستمرة', 'ذاكرتي اليوم، والسلسلة مستمرة'),
    streakTodayPending: g('ذاكر اليوم ولو دقائق عشان ما تنقطع السلسلة', 'ذاكري اليوم ولو دقائق عشان ما تنقطع السلسلة'),
    reviewsDue: 'مراجعات اليوم',
    newToday: 'أجزاء جديدة',
    partsCount: (n: number) => (n === 0 ? 'ولا شيء' : n === 1 ? 'جزء واحد' : n === 2 ? 'جزءين' : n <= 10 ? `${n} أجزاء` : `${n} جزء`),
    pagesCount: (n: number) => (n === 0 ? 'ولا شيء' : n === 1 ? 'صفحة وحدة' : n === 2 ? 'صفحتين' : n <= 10 ? `${n} صفحات` : `${n} صفحة`),
    study: g('ذاكر', 'ذاكري'),
    addContentFirst: g('أضف محتوى أول عشان تبدأ', 'أضيفي محتوى أول عشان تبدئين'),
    review: g('راجع', 'راجعي'),
    play: g('العب', 'العبي'),
    allDone: g('خلّصت كل شي اليوم. أهنيك!', 'خلّصتي كل شي اليوم. أهنيكِ!'),
    mySubjects: profile === 'self' ? 'مواضيعي' : 'موادي',
    newSubject: `${subjectWord} جديدة`.replace('موضوع جديدة', 'موضوع جديد'),
    noSubjects: `ما عندك ${profile === 'self' ? 'مواضيع' : 'مواد'} للحين. ${g('أضف', 'أضيفي')} ${subjectWord} و${g('صوّر', 'صوّري')} صفحاتها أو ${g('الصق', 'الصقي')} النص.`,
    upcoming: 'المراجعات الجاية',
    noUpcoming: 'ما فيه مراجعات جاية للحين.',
    settings: 'الإعدادات',
    subjectStats: (total: number, fresh: number, due: number) => `${total} جزء · ${fresh} جديد · ${due} للمراجعة`,

    // subject
    subjectTitle: `اسم ال${subjectWord}`,
    subjectPlaceholder:
      profile === 'university'
        ? 'مثلاً: مبادئ الاقتصاد - المحاضرة 3'
        : profile === 'school'
          ? 'مثلاً: أحياء - الوحدة الثانية'
          : 'مثلاً: كتاب العادات الذرية',
    create: 'إنشاء',
    save: 'حفظ',
    cancel: 'إلغاء',
    addContent: 'إضافة محتوى',
    camera: 'تصوير',
    gallery: 'الصور',
    pdf: 'ملف PDF كامل',
    pasteText: 'نص',
    add: 'إضافة',
    pageN: (n: number) => `صفحة ${n}`,
    imageN: (n: number) => `صورة ${n}`,
    textN: (n: number) => `نص ${n}`,
    partOf: (label: string, i: number, n: number) => (n > 1 ? `${label} · ${i}/${n}` : label),
    noPages: `ما فيه محتوى للحين. ${g('صوّر', 'صوّري')} صفحة أو ${g('اختر', 'اختاري')} صوراً أو ${g('الصق', 'الصقي')} نصاً.`,
    deleteSubject: 'حذف',
    deleteSubjectConfirm: g('بينحذف كل المحتوى اللي فيها. متأكد؟', 'بينحذف كل المحتوى اللي فيها. متأكدة؟'),
    delete: 'حذف',
    statusNew: 'جديد',
    statusDue: 'للمراجعة',
    cameraDenied: 'نحتاج إذن الكاميرا عشان نصوّر الصفحات.',
    rename: 'تغيير الاسم',

    // games
    gamesTitle: 'العب وثبّت',
    gamesHint: 'الأسئلة من نصوصك أنت، فتثبت المعلومة وأنت تلعب.',
    typePrompt: g('اكتب الناقص من ذاكرتك', 'اكتبي الناقص من ذاكرتك'),
    finishPrompt: g('كمّل النص من حفظك', 'كمّلي النص من حفظك'),
    finishPlaceholder: g('اكتب الباقي كلمة كلمة…', 'اكتبي الباقي كلمة كلمة…'),
    answerPrompt: g('اكتب الجواب', 'اكتبي الجواب'),
    ladderSteps: ['أول حرف', 'أول كلمة', 'اعرض الجواب'],
    lookFirst: g('شوفه واحفظه', 'شوفيه واحفظيه'),
    lookFirstHint: g('بعد ١٥ ثانية يختفي النص وتكتبه من ذاكرتك', 'بعد ١٥ ثانية يختفي النص وتكتبينه من ذاكرتك'),
    lookFirstStart: g('حفظته، ابدأ الحين', 'حفظته، ابدئي الحين'),
    ladderStep: (step: string, points: number) => (points > 0 ? `${step} (تنزل النقاط إلى ${points})` : `${step} (بدون نقاط)`),
    ladderPointsNow: (n: number) => `الجواب الحين بـ ${n} نقاط`,
    ladderEarned: (n: number) => `+${n} نقاط`,
    ladderRevealed: g('هذا هو الجواب. ركّز عليه وبيرجع لك المرة الجاية', 'هذا هو الجواب. ركّزي عليه وبيرجع لك المرة الجاية'),

    // question cards
    questionCard: 'سؤال وجواب',
    questionCardHint: g(
      'صوّر السؤال وصوّر جوابه (حتى لو بنفس الصفحة، قص كل جزء لحاله) أو اكتبهم. التطبيق يسألك فيه بأشكال مختلفة كل مرة.',
      'صوّري السؤال وصوّري جوابه (حتى لو بنفس الصفحة، قصّي كل جزء لحاله) أو اكتبيهم. التطبيق يسألك فيه بأشكال مختلفة كل مرة.',
    ),
    theQuestion: 'السؤال',
    theAnswerLabel: 'الجواب',
    questionTextPlaceholder: 'مثلاً: وش هو قانون الطلب؟',
    answerTextPlaceholder: 'مثلاً: علاقة عكسية بين السعر والكمية المطلوبة',
    readingPhoto: 'أقرأ الصورة…',
    photoReadFailed: g('ما قدرت أقرأ الصورة، اكتبه بنفسك', 'ما قدرت أقرأ الصورة، اكتبيه بنفسك'),
    importantLabel:
      profile === 'university' ? 'الدكتور نبّه عليه' : profile === 'school' ? 'المعلم نبّه عليه' : 'مهم',
    importantHint: 'يجيك أول ويرجع لك كل أسبوع على الأقل',
    saveCard: 'حفظ البطاقة',
    saveAndNext: g('حفظ وأضف سؤال ثاني', 'حفظ وأضيفي سؤال ثاني'),
    cardSaved: 'انحفظ السؤال',
    needBoth: g('اكتب السؤال والجواب', 'اكتبي السؤال والجواب'),

    // whole file
    fileTitle: 'ملف كامل',
    readingFile: 'أقرأ الملف وأرتبه…',
    readingFilePage: (n: number) => `أقرأ صفحة ${n}…`,
    fileSlowHint: 'الصفحات المصوّرة (سكان) تاخذ وقت أطول لأني أقرأها مثل الصور.',
    lessonsCount: (n: number) => (n === 0 ? 'ولا درس' : n === 1 ? 'درس واحد' : n === 2 ? 'درسين' : n <= 10 ? `${n} دروس` : `${n} درس`),
    questionsCount: (n: number) =>
      n === 0 ? 'ولا سؤال' : n === 1 ? 'سؤال واحد' : n === 2 ? 'سؤالين' : n <= 10 ? `${n} أسئلة` : `${n} سؤال`,
    fileOrganized: (lessons: string, questions: string) => `رتبته لك: ${lessons} و${questions}`,
    teacherAsk:
      profile === 'self'
        ? 'فيه شي مهم بالذات؟'
        : `هل نبّه ${profile === 'university' ? 'الدكتور' : 'المعلم'} على شي من الدروس أو الأسئلة؟`,
    teacherAskHint: g(
      'علّم عليه بالنجمة: يجيك أول ويرجع لك كل أسبوع على الأقل. واللي ما تبيه شيل علامته.',
      'علّمي عليه بالنجمة: يجيك أول ويرجع لك كل أسبوع على الأقل. واللي ما تبينه شيلي علامته.',
    ),
    lessonsTitle: 'الدروس',
    questionsTitle: 'الأسئلة اللي لقيتها',
    addToSubject: profile === 'self' ? 'أضفه للموضوع' : 'أضفه للمادة',
    saveAsPages: g('احفظه كصفحات أتصفحها بس', 'احفظيه كصفحات أتصفحها بس'),
    fileReadFailed: g(
      'ما قدرت أقرأ نص الملف. تقدر تحفظه كصفحات وتذاكر منها، أو تصوّر الصفحات المهمة.',
      'ما قدرت أقرأ نص الملف. تقدرين تحفظينه كصفحات وتذاكرين منها، أو تصوّرين الصفحات المهمة.',
    ),
    fileTooBig: 'الملف كبير على الجوال (أكثر من 15 ميغا). قسّمه أو صوّر الصفحات المهمة.',
    pagesReadOf: (from: number, to: number, total: number) => `قريت الصفحات من ${from} إلى ${to}، من أصل ${total}.`,
    countingPages: 'أعدّ صفحات الملف…',
    pagesSkippedGarbled: (n: number) =>
      n === 1
        ? `صفحة وحدة ما قدرت أقرأها صح، فتركتها. ${g('صوّرها', 'صوّريها')} إذا ${g('تحتاجها', 'تحتاجينها')}.`
        : n === 2
          ? `صفحتين ما قدرت أقرأهم صح، فتركتهم. ${g('صوّرهم', 'صوّريهم')} إذا ${g('تحتاجهم', 'تحتاجينهم')}.`
          : `${n} صفحات ما قدرت أقرأها صح، فتركتها. ${g('صوّرها', 'صوّريها')} إذا ${g('تحتاجها', 'تحتاجينها')}.`,
    aiReadHardPages: (n: number) =>
      n === 1 ? 'اقرأها بالذكاء الاصطناعي (استخدام واحد)' : `اقرأها بالذكاء الاصطناعي (${n} استخدامات، وحدة لكل صفحة)`,
    aiReadingPages: (done: number, of: number) => `الذكاء الاصطناعي يقرأ الصفحات الصعبة… ${done} من ${of}`,
    pdfPagesTotal: (n: number) => `الملف فيه ${n} صفحة`,
    pdfChooseHint: (max: number) =>
      g(
        `أقرأ ${max} صفحة بالكثير في كل مرة. اختر من أي صفحة لأي صفحة، والباقي ارفعه مرة ثانية.`,
        `أقرأ ${max} صفحة بالكثير في كل مرة. اختاري من أي صفحة لأي صفحة، والباقي ارفعيه مرة ثانية.`,
      ),
    pdfFrom: 'من صفحة',
    pdfTo: 'إلى صفحة',
    pdfReadPages: 'اقرأ هذي الصفحات',
    pdfTooManyPages: (max: number) => g(`${max} صفحة بالكثير. قسّمها على أكثر من مرة.`, `${max} صفحة بالكثير. قسّميها على أكثر من مرة.`),
    pdfBadRange: (total: number) =>
      g(
        `اكتب أرقام صفحات بين 1 و${total}، والأولى أصغر من الثانية أو تساويها.`,
        `اكتبي أرقام صفحات بين 1 و${total}، والأولى أصغر من الثانية أو تساويها.`,
      ),

    // AI questions (optional)
    aiTitle: 'أسئلة بالذكاء الاصطناعي',
    aiButton: g('طلّع لي أسئلة بالذكاء الاصطناعي', 'طلّعي أسئلة بالذكاء الاصطناعي'),
    aiSettingsTitle: 'الذكاء الاصطناعي',
    aiCloudLabel: 'قراءة ذكية وأسئلة بالذكاء الاصطناعي',
    aiCloudBody: g(
      'مدمج في التطبيق وما يحتاج مفتاح، يكفي تسجّل دخول. يقرأ صورك بدقة ويطلع أسئلة متنوعة. الصورة أو النص يُرسل للذكاء الاصطناعي لما تستخدمه بس. لو طفيته أو ما فيه نت، يقرأ التطبيق الصور على جهازك.',
      'مدمج في التطبيق وما يحتاج مفتاح، يكفي تسجّلين دخول. يقرأ صورك بدقة ويطلع أسئلة متنوعة. الصورة أو النص يُرسل للذكاء الاصطناعي لما تستخدمينه بس. لو طفيتيه أو ما فيه نت، يقرأ التطبيق الصور على جهازك.',
    ),
    aiOwnKeyTitle: 'مفتاحك الخاص (اختياري)',
    aiSettingsBody: 'لو عندك مفتاح Claude أو Google تقدر تستخدمه بدال الذكاء المدمج. المفتاح يبقى على جهازك.',
    aiKeyLabel: 'مفتاح Claude أو Google',
    aiGetKey: 'مفتاح Google المجاني',
    aiGetClaudeKey: 'مفتاح Claude',
    aiModelLabel: 'نموذج Claude',
    aiModels: { 'claude-opus-5-5': 'الأقوى', 'claude-sonnet-5-5': 'متوسط', 'claude-haiku-5-5': 'الأرخص' } as Record<ClaudeModel, string>,
    aiModelHint: 'الأقوى أدق وأغلى (تقريباً 4 سنت للصفحة)، الأرخص أقل من سنت.',
    aiUsingClaude: 'أقرأ الصورة بالذكاء الاصطناعي',
    aiErrorCredit: 'الذكاء مو متاح الحين. جرّب بعدين.',
    aiKeySaved: 'انحفظ المفتاح',
    aiNoKey: g('الذكاء الاصطناعي مطفي. شغّله من الإعدادات.', 'الذكاء الاصطناعي مطفي. شغّليه من الإعدادات.'),
    aiNoText: 'ما فيه نصوص بهالمادة. أضف صور أو ملف أو نص أول.',
    aiWorking: (i: number, n: number) => `أكتب الأسئلة… ${i} من ${n}`,
    aiPrivacy: 'نص المادة يُرسل لخدمة الذكاء الاصطناعي عشان تطلع الأسئلة.',
    aiStart: g('ابدأ', 'ابدئي'),
    aiErrorKey: 'المفتاح غير صحيح. تأكد منه في الإعدادات.',
    aiErrorLimit: g('طلبات كثيرة ورا بعض. جرّب بعد دقيقة.', 'طلبات كثيرة ورا بعض. جرّبي بعد دقيقة.'),
    aiErrorNetwork: 'ما فيه اتصال بالإنترنت.',
    aiErrorOther: 'الذكاء الاصطناعي مشغول الحين. جرّب بعد شوي.',
    aiNone: 'ما طلع أسئلة. جرّب مرة ثانية.',
    typePlaceholder: 'الكلمات الناقصة…',
    check: 'تحقق',
    clear: 'مسح',
    nothingToPlay: `${g('أضف', 'أضيفي')} محتوى فيه نص (صورة صفحة أو نص ملصوق) وتقدر تلعب على طول.`,
    score: (c: number, n: number) => `${c} / ${n}`,
    gameOver: 'خلصت الجولة',
    perfect: 'العلامة كاملة',
    playAgain: 'جولة ثانية',
    next: 'التالي',

    // feedback
    correct: [g('صح عليك', 'صح عليكِ'), 'بالضبط', 'إجابة صحيحة', g('ثابتة معك', 'ثابتة معكِ')],
    close: g('قربت، باقي شوي', 'قربتِ، باقي شوي'),
    closeMissing: (pct: number, words: string) => `تقريباً ${pct}%. الناقص: ${words}`,
    closeCountOnly: (pct: number) => `تقريباً ${pct}%. راجع الكلمات وحاول مرة ثانية`,
    wrong: g('مو هذي، حاول مرة ثانية. عندك فرصة تصحّحها', 'مو هذي، حاولي مرة ثانية. عندك فرصة تصحّحينها'),
    wrongFinal: 'ولا يهمك، هذي الإجابة الصحيحة. بترجع لك بالمراجعة.',
    timeUp: 'خلص الوقت',
    theAnswer: 'الإجابة',
    memorized: g('حفظتها، كمّل', 'حفظتيها، كمّلي'),

    // study
    studySession: 'جلسة مذاكرة',
    timeLeft: 'الباقي من هدفك',
    overtime: 'تعديت هدف اليوم',
    of: (i: number, n: number) => `${i} من ${n}`,
    stepListen: 'اسمع',
    stepLook: 'آخر نظرة',
    stepTest: 'اختبار سريع',
    listenHint: g('ركّز وأنت تسمع، وردّدها معه لو تبي', 'ركّزي وأنتِ تسمعين، وردّديها معه لو تبين'),
    listenAgain: 'أعد',
    stopListening: 'إيقاف',
    skip: 'تخطّي',
    addTextHint: g('أضف نص الصفحة عشان التطبيق يقرأه لك ويختبرك', 'أضيفي نص الصفحة عشان التطبيق يقرأه لك ويختبرك'),
    addText: 'إضافة النص',
    lookHint: g('اقرأها مرة أخيرة، بعدها نختبرك', 'اقرئيها مرة أخيرة، بعدها نختبرك'),
    repeatTitle: g('جزء طويل: احفظه بالتكرار', 'جزء طويل: احفظيه بالتكرار'),
    repeatSteps: [
      g('اكتبه بيدك مرة.', 'اكتبيه بيدك مرة.'),
      g('كرّره بصوت مسموع أكثر من مرة.', 'كرّريه بصوت مسموع أكثر من مرة.'),
      g('اسمعه بزر الاستماع.', 'اسمعيه بزر الاستماع.'),
      g('جرّب تقوله أو تكتبه من حفظك، وبعدها اختبر نفسك.', 'جرّبي تقولينه أو تكتبينه من حفظك، وبعدها اختبري نفسك.'),
    ],
    readyForTest: g('جاهز', 'جاهزة'),
    noVoice: (lang: 'ar' | 'en', platform: string): string => {
      const voice = lang === 'ar' ? 'عربي' : 'إنجليزي';
      const read = g('اقرأ النص بنفسك', 'اقرئي النص بنفسك');
      if (platform === 'android')
        return `ما لقينا صوت ${voice} في جوالك. ${g('فعّله', 'فعّليه')} من: الإعدادات ← تحويل النص إلى كلام ← محرك Google ← تثبيت بيانات الصوت ← ${lang === 'ar' ? 'العربية' : 'English'}. وإلى ذاك الوقت ${read}.`;
      if (platform === 'ios')
        return `ما لقينا صوت ${voice} في جوالك. ${g('نزّله', 'نزّليه')} من: الإعدادات ← تسهيلات الاستخدام ← المحتوى المنطوق ← الأصوات ← ${lang === 'ar' ? 'العربية' : 'English'}. وإلى ذاك الوقت ${read}.`;
      return `متصفحك ما فيه صوت ${voice}. ${g('جرّب', 'جرّبي')} متصفح Edge أو Safari، أو ${g('افتح', 'افتحي')} الموقع من الجوال. وإلى ذاك الوقت ${read}.`;
    },
    keywords: 'كلمات مفتاحية / ملخص',
    keywordsPlaceholder: g('اكتب أهم الكلمات بأسلوبك', 'اكتبي أهم الكلمات بأسلوبك'),
    question: g('سؤال لنفسك', 'سؤال لنفسكِ'),
    questionPlaceholder: 'مثلاً: وش وظيفة الميتوكوندريا؟',
    studyHint: g(
      'اقرأ الصفحة بتركيز، واكتب أهم كلماتها وسؤالاً تختبر فيه نفسك. أو أضف نصها من التفاصيل عشان التطبيق يقرأه لك ويختبرك.',
      'اقرئي الصفحة بتركيز، واكتبي أهم كلماتها وسؤالاً تختبرين فيه نفسك. أو أضيفي نصها من التفاصيل عشان التطبيق يقرأه لك ويختبرك.',
    ),
    doneWithPage: g('فهمتها', 'فهمتها'),
    openFile: 'افتح الملف',
    openFileHint: (label: string) => `افتح الملف وروح ${label}`,
    sessionDone: 'خلصت الجلسة',
    studiedParts: (n: number) => `${g('ذاكرت', 'ذاكرتي')} ${n === 1 ? 'جزء واحد' : n === 2 ? 'جزءين' : `${n} أجزاء`}، وأول مراجعة لها بعد يومين.`,
    nothingToStudy: g('ما فيه شي جديد تذاكره. أضف محتوى أو راجع.', 'ما فيه شي جديد تذاكرينه. أضيفي محتوى أو راجعي.'),
    dailyNewDone: (n: number) =>
      `${g('خلصت', 'خلصتي')} الجديد لليوم (${n === 1 ? 'جزء واحد' : n === 2 ? 'جزءين' : `${n} أجزاء`}). القليل كل يوم يثبت أكثر، وكثرة الجديد تكدّس المراجعات بعد يومين.`,
    studyMore: g('ذاكر ٣ أجزاء زيادة', 'ذاكري ٣ أجزاء زيادة'),
    stopHere: 'أكتفي هنا',
    backHome: 'الرئيسية',

    // exam
    examTitle: 'موعد الاختبار',
    examNone: g('حدد موعد الاختبار والتطبيق يكثّف لك المراجعة قبله.', 'حددي موعد الاختبار والتطبيق يكثّف لك المراجعة قبله.'),
    examSet: g('حدد الموعد', 'حددي الموعد'),
    examClear: 'إلغاء الموعد',
    examChange: 'غيّر التاريخ',
    examInDays: 'بعد',
    examLeft: (n: number) =>
      n === 0 ? 'الاختبار اليوم! بالتوفيق 🤍' : n === 1 ? 'الاختبار بكرة' : n === 2 ? 'الاختبار بعد يومين' : n <= 10 ? `الاختبار بعد ${n} أيام` : `الاختبار بعد ${n} يوم`,
    daysCount: (n: number) => (n === 1 ? 'يوم' : n === 2 ? 'يومين' : n <= 10 ? `${n} أيام` : `${n} يوم`),
    examRhythm: (gap: number) =>
      gap === 0
        ? 'المراجعة الحين: مرتين باليوم'
        : gap === 1
          ? 'المراجعة الحين: كل يوم'
          : `المراجعة الحين: كل ${gap === 2 ? 'يومين' : gap <= 10 ? `${gap} أيام` : `${gap} يوم`}`,
    examRhythmHint: 'كل ما قرب الاختبار تتقارب المراجعات. الفاصل حوالي 15% من الأيام الباقية (دراسة Cepeda وزملائه 2008).',
    examCram: 'مراجعة مكثفة للاختبار',
    examCramHint: 'جدول يوم بيوم لين الاختبار: المهم أول، بعدين اللي غلطت فيه. وتقدر ترسل نماذج اختبارات سابقة.',
    examSession: 'مراجعة الاختبار',
    planTitle: 'المراجعة المكثفة',
    planToday: 'مهمة اليوم',
    planTodayCount: (done: number, total: number) => `راجعت ${done} من ${total}`,
    planStart: g('ابدأ مهمة اليوم', 'ابدئي مهمة اليوم'),
    planContinue: g('كمّل مهمة اليوم', 'كمّلي مهمة اليوم'),
    planTodayDone: g('خلصت مهمة اليوم 👏 تقدر تراجع زيادة أو ترتاح.', 'خلصتي مهمة اليوم 👏 تقدرين تراجعين زيادة أو ترتاحين.'),
    planDaysTitle: 'الجدول لين الاختبار',
    planFinalPass: 'مراجعة أخيرة للنقاط المهمة',
    planNoExam: g('حدد موعد الاختبار من صفحة المادة أول.', 'حددي موعد الاختبار من صفحة المادة أول.'),
    planNoPages: g('أضف دروس للمادة أول، وبعدها أرتب لك الجدول.', 'أضيفي دروس للمادة أول، وبعدها أرتب لك الجدول.'),
    planOpen: 'افتح الجدول',
    examPapersTitle: 'نماذج الاختبار',
    examPapersHint: g(
      'أرسل صور أو PDF لنماذج اختبارات سابقة، وأطلع لك النقاط اللي يركز عليها الاختبار، كل نقطة كاملة مع تعريفها. وبعدها أخليها مهمة في الجدول.',
      'أرسلي صور أو PDF لنماذج اختبارات سابقة، وأطلع لك النقاط اللي يركز عليها الاختبار، كل نقطة كاملة مع تعريفها. وبعدها أخليها مهمة في الجدول.',
    ),
    examPapersPhotos: 'صور النموذج',
    examPapersPdf: 'ملف PDF',
    examReading: 'أقرأ النموذج…',
    examAnalyzing: 'أشوف وش يركز عليه الاختبار…',
    examNoText: 'ما قدرت أقرأ نص النموذج. جرّب صور أوضح.',
    examPointsFound: (n: number) => (n === 1 ? 'لقيت نقطة مهمة وحدة' : n === 2 ? 'لقيت نقطتين مهمتين' : `لقيت ${n} نقاط مهمة`),
    examPointsAdd: (n: number) => `أضفها للمراجعة · ${n}`,
    examPointsAdded: (n: number) => (n === 1 ? 'انضافت نقطة وحدة للجدول' : `انضافت ${n} نقاط للجدول`),
    examPointsTitle: 'النقاط المهمة للاختبار',
    examPointLabel: 'نقطة مهمة',
    examHome: (title: string, n: number) => (n === 0 ? `اختبار ${title} اليوم` : n === 1 ? `اختبار ${title} بكرة` : `اختبار ${title} بعد ${n <= 10 ? `${n} أيام` : `${n} يوم`}`),
    examRoundDone: g('خلصت جولة كاملة على المادة! تقدر تعيد جولة ثانية أو ترتاح.', 'خلصتي جولة كاملة على المادة! تقدرين تعيدين جولة ثانية أو ترتاحين.'),
    examAgain: 'جولة ثانية',
    breakTitle: 'وقت الاستراحة',
    breakBody: (focus: number, rest: number) =>
      g(`ذاكرت ${focus} دقيقة متواصلة. ارتاح ${rest} دقايق، والتطبيق ينبهك إذا خلصت.`, `ذاكرتي ${focus} دقيقة متواصلة. ارتاحي ${rest} دقايق، والتطبيق ينبهك إذا خلصت.`),
    quietRestTitle: g('خل الجوال على جنب', 'خلي الجوال على جنب'),
    quietRestBody: g(
      'اجلس بهدوء، غمّض عيونك أو تمشّى شوي، واشرب ماي. لا سوشل ولا فيديو ولا أخبار. الراحة الهادئة بدون معلومات جديدة تساعد المخ يثبّت اللي ذاكرته (دراسة Dewar وزملائه 2012).',
      'اجلسي بهدوء، غمّضي عيونك أو تمشّي شوي، واشربي ماي. لا سوشل ولا فيديو ولا أخبار. الراحة الهادئة بدون معلومات جديدة تساعد المخ يثبّت اللي ذاكرتيه (دراسة Dewar وزملائه 2012).',
    ),
    breakNotifyBody: g('يلا ارجع للمذاكرة، مخك جاهز 💪', 'يلا ارجعي للمذاكرة، مخك جاهز 💪'),
    timerTitle: 'مؤقت المذاكرة',
    timerEnabled: 'استراحة تلقائية أثناء المذاكرة',
    focusLength: 'مدة المذاكرة قبل الاستراحة',
    breakLength: 'مدة الاستراحة',
    breakOver: 'خلصت الاستراحة، يلا نكمل 💪',
    breakResume: g('كمّل المذاكرة', 'كمّلي المذاكرة'),
    breakSkip: 'تخطّي الاستراحة',
    nextBreak: (m: number) => `استراحة بعد ${m} د`,

    // review
    reviewSession: 'جلسة مراجعة',
    timerAsk: g('تبي وقت لكل سؤال؟', 'تبين وقت لكل سؤال؟'),
    timerNone: 'بدون عداد',
    timerPerQuestion: (m: number) => `${m} د لكل سؤال`,
    timerChoose: 'اختر',
    startTest: 'ابدأ الاختبار',
    cardsInSession: (n: number) => `${n} بطاقة في هذي الجلسة`,
    timerOnNote: 'كل سؤال له عداد.',
    timerOffNote: 'ما فيه عداد. خذ وقتك.',
    recallPrompt: g('تذكّر محتوى الصفحة قبل لا تكشفها', 'تذكّري محتوى الصفحة قبل لا تكشفينها'),
    recitePrompt: g('سمّع الجزء كامل من ذاكرتك، بصوت أو في بالك، وبعدين اكشفه', 'سمّعي الجزء كامل من ذاكرتك، بصوت أو في بالك، وبعدين اكشفيه'),
    reviewAnswer: 'الجواب',
    backupTitle: 'نسخة احتياطية',
    backupHint: `${g('احفظ', 'احفظي')} ملف فيه كل موادك ونصوصها ومواعيد مراجعتها، ${g('وحطه', 'وحطيه')} في مكان آمن. إذا انمسح التطبيق أو ${g('غيّرت', 'غيّرتي')} الجهاز ${g('ترجعه', 'ترجعينه')} من هنا. الصور وملفات الـ PDF ما تنحفظ فيه، بس النصوص.`,
    backupSave: 'حفظ نسخة في ملف',
    backupRestore: 'استرجاع نسخة من ملف',
    backupRestoreConfirm: (n: number) =>
      `بتنضاف ${n === 1 ? 'مادة وحدة' : n === 2 ? 'مادتين' : `${n} مواد`} من الملف جنب موادك الحالية. ما ينحذف شي.`,
    backupRestored: (subjects: number, pages: number) => `رجعت ${subjects} مادة و ${pages} جزء.`,
    backupNotValid: 'هذا الملف مو نسخة من مذاكرة.',
    backupFailed: 'ما زبطت. جرّب مرة ثانية.',
    noNotes: g('ما كتبت ملاحظات لهذي الصفحة. حاول تتذكر أهم ما فيها.', 'ما كتبتي ملاحظات لهذي الصفحة. حاولي تتذكرين أهم ما فيها.'),
    reveal: g('اكشف', 'اكشفي'),
    howWell: 'كيف كان تذكّرك؟',
    again: g('نسيت', 'نسيت'),
    hard: 'بصعوبة',
    good: g('تذكرت', 'تذكرت'),
    reviewDone: 'خلصت مراجعات اليوم',
    reviewSummary: (good: number, hard: number, again: number) => `صح ${good} · قريب ${hard} · يحتاج مراجعة ${again}`,
    nothingToReview: g('ما عندك مراجعات اليوم. ذاكر شي جديد أو العب جولة.', 'ما عندك مراجعات اليوم. ذاكري شي جديد أو العبي جولة.'),
    reviewsWaiting: (n: number) =>
      `${n === 1 ? 'باقي جزء واحد متأخر' : n === 2 ? 'باقي جزءين متأخرين' : `باقي ${n} أجزاء متأخرة`}، وبتجيك في الأيام الجاية بدل ما تتكدّس كلها اليوم.`,
    reviewRestNow: g('راجعها كلها الحين', 'راجعيها كلها الحين'),

    // import (photo → text)
    importTitle: 'نص الصفحة',
    reading: 'نقرأ النص من الصورة…',
    readingProgress: (p: number) => `نقرأ النص… ${p}%`,
    ocrFailed: g('ما قدرنا نقرأ النص. اكتبه أو الصقه بنفسك، أو احفظها كصورة بس.', 'ما قدرنا نقرأ النص. اكتبيه أو الصقيه بنفسك، أو احفظيها كصورة بس.'),
    ocrUnavailable: g(
      'ما قدرنا نشغّل قراءة النص. تأكد إنك متصل بالإنترنت (أول مرة بس)، أو الصق النص واكتبه بنفسك.',
      'ما قدرنا نشغّل قراءة النص. تأكدي إنك متصلة بالإنترنت (أول مرة بس)، أو الصقي النص واكتبيه بنفسك.',
    ),
    checkText: g('راجع النص وصحّح أي غلط قبل الحفظ', 'راجعي النص وصحّحي أي غلط قبل الحفظ'),
    textPlaceholder: g('الصق النص هنا أو اكتبه…', 'الصقي النص هنا أو اكتبيه…'),
    partsPreview: (n: number) => `بينقسم إلى ${n === 1 ? 'جزء واحد' : n === 2 ? 'جزءين' : `${n} أجزاء`}`,
    saveText: 'حفظ النص',
    saveImageOnly: 'حفظ كصورة بس',
    imageXofY: (i: number, n: number) => `صورة ${i} من ${n}`,
    pasteTitle: 'إضافة نص',

    // Claude helper
    aiOrganize: g('رتّب بالذكاء', 'رتّبي بالذكاء'),
    aiOrganizing: 'الذكاء يرتّب النص…',
    aiOrganizeHint: 'يصحّح أخطاء القراءة، ويقسّم النص، ويكتب لكل جزء كلمات مفتاحية وسؤال.',
    aiOrganizeHintPlain: 'يصحّح أخطاء القراءة ويقسّم النص لأجزاء قصيرة، بدون أسئلة: هذي المادة تنحفظ حرفيًا بالتكرار.',
    aiSuggest: g('اقترح بالذكاء', 'اقترحي بالذكاء'),
    aiFixReading: 'صحّح القراءة بالذكاء (استخدام واحد)',
    aiFixHint: 'يصلّح الكلمات اللي انقرأت غلط والرموز الغريبة، بدون ما يغيّر كلام الكتاب.',
    aiFixed: g('صحّحت القراءة. راجع النص فوق، وإذا تمام اضغط حفظ.', 'صحّحت القراءة. راجعي النص فوق، وإذا تمام اضغطي حفظ.'),
    aiFixUndo: 'ارجع للنص قبل التصحيح',
    aiFixQuestion: 'عدّل بالذكاء (استخدام واحد)',
    aiFixedQuestion: g('عدّلته بالذكاء. راجعه قبل الحفظ.', 'عدّلته بالذكاء. راجعيه قبل الحفظ.'),
    aiFixUndoShort: 'ارجع للأصل',
    aiFixAll: (n: number) => `عدّل الكل بالذكاء (${n === 1 ? 'استخدام واحد' : n === 2 ? 'استخدامين' : `${n} استخدامات`})`,
    aiFixingAll: (done: number, of: number) => `يقرأ الصفحات ويعدّل الدروس والأسئلة… ${done} من ${of}`,
    aiFixedAll: g('عدّلتها من صفحات الكتاب بنفس كلامه. راجعها قبل الحفظ.', 'عدّلتها من صفحات الكتاب بنفس كلامه. راجعيها قبل الحفظ.'),
    aiFixUndoAll: 'ارجع للأصل',
    memorizeTitle: 'للحفظ: شرح من الكتاب',
    explanationFirst: 'مادة عادية',
    bookKindTitle: 'نوع المادة',
    bookKindSuggested: (kind: string) => `من النص يبدو أنها: «${kind}». تقدر تغيّرها.`,
    useAuthorText: 'استخدم «متن مع شرح»',
    explanationAndQuestions: 'أسئلة وأجوبة',
    authorTextOnly: 'متن مع شرح',
    authorSaveMemorize: 'حفظ المتن والشرح تحته',
    authorSaveRead: 'للفهم فقط',
    authorMemorizeDone: g(
      'تحفظ كلام صاحب الكتاب بالمذاكرة والمراجعة والاختبار، وتحته شرح الشارح للفهم فقط بدون اختبار عليه.',
      'تحفظين كلام صاحب الكتاب بالمذاكرة والمراجعة والاختبار، وتحته شرح الشارح للفهم فقط بدون اختبار عليه.',
    ),
    readLabel: (title: string) => `للفهم · ${title}`,
    explainLabel: 'شرح الشارح',
    refersLabel: 'يشير إلى',
    authorTextTitle: 'كلام صاحب الكتاب',
    noExplain: 'ما لقيت شرح للشارح على هذا الجزء في الصفحات اللي انقرأت.',
    explainHint: 'تفصيل الشارح لكلام صاحب الكتاب فوق، للفهم.',
    authorTextOnlyHint: (n: number) =>
      `«متن مع شرح»: لكتب الشروح. الذكاء يشوف صور الصفحات ويطلّع كلام صاحب الكتاب بنصه وتحته شرح الشارح عليه. تحفظ المتن، والشرح تحته للفهم (${n === 1 ? 'استخدام واحد' : n === 2 ? 'استخدامين' : `${n} استخدامات`}).`,
    authorTextOnlyDone: g(
      'فوق كل جزء كلام صاحب الكتاب، وتحته شرح الشارح. للفهم فقط: ينحفظ في المادة تقرأه متى ما بغيت، وما يدخل المذاكرة ولا الاختبار.',
      'فوق كل جزء كلام صاحب الكتاب، وتحته شرح الشارح. للفهم فقط: ينحفظ في المادة تقرئينه متى ما بغيتي، وما يدخل المذاكرة ولا الاختبار.',
    ),
    readingAuthorText: (done: number, of: number) => `يقرأ الصفحات ويطلّع متن المؤلف… ${done} من ${of}`,
    authorTextNone: 'ما لقيت كلام لصاحب الكتاب في هذي الصفحات.',
    explanationFirstHint:
      'الشرح كامل بالترتيب، والأسئلة اللي داخله (مثل أسئلة الطلاب للشيخ) تبقى في مكانها. ما أطلّع أسئلة إلا اللي كتبها المؤلف بـ «س» و«ج».',
    explanationAndQuestionsHint:
      'أطلّع كل سؤال لقيته مع جوابه كبطاقة، والسؤال اللي بعده سؤال متابعة يصيرون سؤال واحد بجواب واحد.',
    memorizeHint: g(
      'هذي مو أسئلة، هذي شرح من كلام المؤلف حتى لو فيها سؤال وجواب. تنحفظ بنفس كلامه بالتكرار.',
      'هذي مو أسئلة، هذي شرح من كلام المؤلف حتى لو فيها سؤال وجواب. تنحفظ بنفس كلامه بالتكرار.',
    ),
    unsureAsk: g(
      'يبدو أنه شرح أكثر منه سؤال. تبي تحفظه كله، ولا تخليه سؤال وجواب؟',
      'يبدو أنه شرح أكثر منه سؤال. تبين تحفظينه كله، ولا تخلينه سؤال وجواب؟',
    ),
    memorizeWhole: g('احفظه كله', 'احفظيه كله'),
    keepAsQuestion: g('خلّه سؤال وجواب', 'خلّيه سؤال وجواب'),
    moveToMemorize: 'انقله للحفظ',
    unclearQuestion: (why: string) => `${g('انتبه', 'انتبهي')}: السؤال ممكن ما يكون واضح لحاله. ${why}`,
    aiReadyPlain: (n: number) => `جاهز: ${n === 1 ? 'جزء واحد' : n === 2 ? 'جزءين' : `${n} أجزاء`} تنحفظ حرفيًا بالتكرار.`,
    aiReady: (n: number) => `جاهز: ${n === 1 ? 'جزء واحد' : n === 2 ? 'جزءين' : `${n} أجزاء`} مع كلمات مفتاحية وأسئلة. ${g('عدّل النص فوق', 'عدّلي النص فوق')} لو تبي ترجع للتقسيم العادي.`,
    helperSettingsTitle: 'مساعد الذكاء',
    accountTitle: 'الحساب',
    accountPitch: g('سجّل دخول عشان تنحفظ دروسك وتقدّمك في حسابك، وتفتحها من أي جهاز.', 'سجّلي دخول عشان تنحفظ دروسك وتقدّمك في حسابك، وتفتحينها من أي جهاز.'),
    accountOptional: g('اختياري: التطبيق يشتغل بدون حساب، بس دروسك تبقى على هذا الجهاز بس.', 'اختياري: التطبيق يشتغل بدون حساب، بس دروسك تبقى على هذا الجهاز بس.'),
    signInGoogle: 'الدخول بحساب Google',
    signInEmail: 'الدخول بالبريد',
    emailLabel: 'بريدك الإلكتروني',
    sendCode: 'أرسل الرمز',
    codeSent: (email: string) => `أرسلنا رمز من 6 أرقام إلى ${email}. إذا ما وصل، شيّك على البريد المزعج.`,
    codeLabel: 'الرمز',
    verifyCode: 'تأكيد',
    changeEmail: 'غيّر البريد',
    signInFailed: 'ما قدرنا نسجّل الدخول. تأكد من النت وجرّب مرة ثانية.',
    codeWrong: 'الرمز غلط أو انتهى. اطلب رمز جديد.',
    signedInAs: (email: string) => `داخل بحساب ${email}`,
    syncing: 'يحفظ في حسابك…',
    syncedAt: (time: string) => `آخر حفظ في الحساب: ${time}`,
    syncFailed: 'ما قدرنا نحفظ في الحساب الحين (غالبًا ما فيه نت). دروسك محفوظة على الجهاز وتنرفع لحالها بعدين.',
    syncNow: 'احفظ الحين',
    signOut: 'تسجيل الخروج',
    signOutConfirmTitle: 'تسجيل الخروج؟',
    signOutConfirmBody: 'دروسك تبقى محفوظة في حسابك، وتنمسح من هذا الجهاز.',
    signOutUnsyncedTitle: 'آخر تغييراتك ما انحفظت في حسابك',
    signOutUnsyncedBody: `ما قدرنا نرسلها، غالباً ما فيه نت. إذا ${g('طلعت', 'طلعتي')} الحين تضيع من هذا الجهاز. ${g('اتصل', 'اتصلي')} بالنت و${g('جرّب', 'جرّبي')} مرة ثانية.`,
    signOutAnyway: 'اطلع وامسحها',
    deleteAccount: 'حذف الحساب',
    deleteAccountConfirmTitle: 'تحذف حسابك نهائيًا؟',
    deleteAccountConfirmBody: 'ينمسح حسابك وكل دروسك وصورك من السحابة ومن هذا الجهاز، وما تقدر ترجعها.',
    deleteAccountSubscribed: g(
      '\n\nانتبه: عندك اشتراك مذاكرة برو شغّال، وحذف الحساب ما يلغيه. Polar بيكمل يسحب كل شهر، ولو رجعت بنفس الإيميل يرجع لك الاشتراك. إذا ما تبغاه، ألغه أول من رابط "إدارة الاشتراك" في إيميل Polar.',
      '\n\nانتبهي: عندك اشتراك مذاكرة برو شغّال، وحذف الحساب ما يلغيه. Polar بيكمل يسحب كل شهر، ولو رجعتي بنفس الإيميل يرجع لك الاشتراك. إذا ما تبغينه، ألغيه أول من رابط "إدارة الاشتراك" في إيميل Polar.',
    ),
    deleteAccountFailed: 'ما قدرنا نحذف الحساب الحين. تأكد من النت وجرّب مرة ثانية.',
    haveAccount: 'عندي حساب، أبي أرجّع دروسي',
    accountPrivacy: 'كل شخص يشوف دروسه بس، والبيانات مشفّرة. مفاتيحك الخاصة ما تطلع من جهازك.',
    aiFreeLeft: (n: number) =>
      n === 0
        ? g('خلصت استخداماتك المجانية للذكاء. اشترك في مذاكرة برو وكمّل.', 'خلصت استخداماتك المجانية للذكاء. اشتركي في مذاكرة برو وكمّلي.')
        : `باقي لك ${n === 1 ? 'استخدام واحد مجاني' : n === 2 ? 'استخدامين مجانيين' : `${n} استخدامات مجانية`} من 5 للذكاء.`,
    aiFreeHint: 'قراءة صورة، أو ترتيب نص، أو كتابة أسئلة: كل وحدة تحسب استخدام. القراءة على الجهاز مجانية دايمًا.',
    aiNeedsAccount: g('سجّل دخول وتحصل على 5 استخدامات مجانية للذكاء.', 'سجّلي دخول وتحصلين على 5 استخدامات مجانية للذكاء.'),
    aiSignIn: g('سجّل دخول', 'سجّلي دخول'),
    aiSubscribe: g('اشترك في مذاكرة برو', 'اشتركي في مذاكرة برو'),
    aiSubscribed: g('مشترك في مذاكرة برو: الذكاء مفتوح لك.', 'مشتركة في مذاكرة برو: الذكاء مفتوح لك.'),
    aiSubscribeHint: g('اشتراك شهري، وتقدر تلغيه متى ما بغيت. بعد الدفع ارجع هنا وبيتفعّل خلال دقيقة.', 'اشتراك شهري، وتقدرين تلغينه متى ما بغيتي. بعد الدفع ارجعي هنا وبيتفعّل خلال دقيقة.'),
    aiErrors: {
      sign_in: g('سجّل دخول عشان تستخدم الذكاء. تحصل على 5 استخدامات مجانية.', 'سجّلي دخول عشان تستخدمين الذكاء. تحصلين على 5 استخدامات مجانية.'),
      free_used: g('خلصت استخداماتك المجانية الخمسة للذكاء. اشترك في مذاكرة برو عشان تكمل، أو كمّل بالقراءة على الجهاز مجانًا.', 'خلصت استخداماتك المجانية الخمسة للذكاء. اشتركي في مذاكرة برو عشان تكملين، أو كمّلي بالقراءة على الجهاز مجانًا.'),
      limit: g('طلبات كثيرة ورا بعض. جرّب بعد دقيقة.', 'طلبات كثيرة ورا بعض. جرّبي بعد دقيقة.'),
      daily_limit:
        g('خذيت نصيبك من الذكاء اليوم، وكل شي محفوظ.', 'خذيتي نصيبك من الذكاء اليوم، وكل شي محفوظ.') +
        ` يرجع الساعة ${resetClock()} بتوقيتك.` +
        (SUPPORT ? g(` تحتاج أكثر؟ راسلنا: ${SUPPORT}`, ` تحتاجين أكثر؟ راسلينا: ${SUPPORT}`) : ''),
      not_configured: 'الذكاء مو شغّال في الموقع الحين. جرّب بعدين.',
      bad_key: 'الذكاء مو متاح الحين. جرّب بعدين.',
      too_long: g('النص طويل مرة. قسّمه على أكثر من مرة.', 'النص طويل مرة. قسّميه على أكثر من مرة.'),
      busy: g('الذكاء مشغول الحين. جرّب بعد دقيقة.', 'الذكاء مشغول الحين. جرّبي بعد دقيقة.'),
      refused: 'الذكاء ما قدر يتعامل مع هذا النص.',
      network: g('ما فيه اتصال. تأكد من الإنترنت وجرّب مرة ثانية.', 'ما فيه اتصال. تأكدي من الإنترنت وجرّبي مرة ثانية.'),
      failed: g('صار خطأ. جرّب مرة ثانية.', 'صار خطأ. جرّبي مرة ثانية.'),
    },

    // page
    pageDetails: 'التفاصيل',
    passage: 'النص',
    nextReview: 'المراجعة الجاية',
    notStudied: 'ما تذاكرت للحين',
    reviewsCount: (n: number) => `عدد المراجعات: ${n}`,
    resetProgress: g('ابدأ من جديد', 'ابدئي من جديد'),
    deletePage: 'حذف الجزء',
    deletePageConfirm: 'نحذف هذا الجزء؟',
    saved: 'انحفظ',
    listen: 'استماع',

    // settings
    yourName: 'اسمك',
    dailyMinutes: 'دقائق المذاكرة اليومية',
    answerTime: 'وقت الإجابة على كل سؤال',
    seconds: (n: number) => `${n} ثانية`,
    listenRepeats: 'كم مرة يقرأ لك الجزء',
    times: (n: number): string => (n === 1 ? 'مرة' : 'مرتين'),
    reminder: 'تنبيه يومي',
    reminderTime: 'وقت التنبيه',
    reminderWebNote: g(
      'المتصفح ما يقدر ينبّهك وهو مقفل، فأضف تذكير يومي لتقويمك بالوقت اللي فوق، ويوصلك تنبيه كل يوم بعبارة تشجيعية.',
      'المتصفح ما يقدر ينبّهك وهو مقفل، فأضيفي تذكير يومي لتقويمك بالوقت اللي فوق، ويوصلك تنبيه كل يوم بعبارة تشجيعية.',
    ),
    addToGoogleCalendar: 'إضافة لتقويم Google',
    reminderPromptTitle: g('خلّ التطبيق يذكّرك كل يوم', 'خلّي التطبيق يذكّرك كل يوم'),
    reminderPromptBody: 'تنبيه واحد باليوم في الوقت اللي يناسبك، يوصلك عن طريق التقويم.',
    downloadCalendar: 'تقويم الآيفون أو غيره (ملف)',
    notifDenied: g('الإشعارات مقفلة. فعّلها من إعدادات الجوال.', 'الإشعارات مقفلة. فعّليها من إعدادات الجوال.'),
    sound: 'أصوات الطبيعة',
    howItWorks: 'كيف يشتغل التطبيق؟',
    howItWorksBody: g(
      'كل جزء تذاكره يرجع لك بعد يومين ثم 3 ثم 7 ثم 14 ثم 30 ثم 60 يوم. لو جاوبت صح يتقدم خطوة، لو قربت يبقى مكانه بمدة أقصر، ولو غلطت يرجع لك بكرة ويبدأ من جديد. إذا سجّلت دخول تنحفظ بياناتك في حسابك وتفتحها من أي جهاز، وبدون حساب تبقى في هذا الجهاز بس.',
      'كل جزء تذاكرينه يرجع لك بعد يومين ثم 3 ثم 7 ثم 14 ثم 30 ثم 60 يوم. لو جاوبتي صح يتقدم خطوة، لو قربتي يبقى مكانه بمدة أقصر، ولو غلطتي يرجع لك بكرة ويبدأ من جديد. إذا سجّلتي دخول تنحفظ بياناتك في حسابك وتفتحينها من أي جهاز، وبدون حساب تبقى في هذا الجهاز بس.',
    ),
    minutesShort: (n: number) => `${n} د`,

    // relative days
    today: 'اليوم',
    tomorrow: 'بكرة',
    inDays: (n: number) => (n === 2 ? 'بعد يومين' : n <= 10 ? `بعد ${n} أيام` : `بعد ${n} يوم`),
    overdue: (n: number) => (n === 1 ? 'متأخرة يوم' : n === 2 ? 'متأخرة يومين' : n <= 10 ? `متأخرة ${n} أيام` : `متأخرة ${n} يوم`),

    // points
    xp: 'نقطة',
    xpGained: (n: number) => `+${n} نقطة`,
    level: (n: number) => `المستوى ${n}`,
    toNextLevel: (n: number) => `${n} نقطة للمستوى الجاي`,
    levelUp: (n: number) => `وصلت المستوى ${n}`.replace('وصلت', g('وصلت', 'وصلتي')),
    achievements: 'الإنجازات',
    newAchievement: 'إنجاز جديد',
    achievementNames: {
      first_page: 'أول جزء',
      ten_pages: '10 أجزاء',
      fifty_pages: '50 جزء',
      streak3: '3 أيام ورا بعض',
      streak7: 'أسبوع كامل',
      streak30: 'شهر كامل',
      reviews25: '25 مراجعة',
      reviews100: '100 مراجعة',
      first_game: 'أول جولة',
      perfect_game: 'علامة كاملة',
      mastered10: 'ثبّت 10 أجزاء',
      level5: 'المستوى 5',
    } as Record<string, string>,
    combo: (n: number) => `${n} صح ورا بعض`,

    encouragements: [
      '{name}، ربع ساعة اليوم أحسن من ساعتين ليلة الاختبار.',
      `${g('استمر', 'استمري')} يا {name}، كل مراجعة تثبّت المعلومة أكثر.`,
      'الاستمرار يغلب الموهبة يا {name}.',
      'خطوة صغيرة كل يوم، ونتيجتها تبان في الاختبار.',
      `${g('ابدأ', 'ابدئي')} بجزء واحد بس يا {name}، والباقي يجي.`,
      `${g('أهنيك', 'أهنيكِ')} يا {name}، ${g('ماشي', 'ماشية')} صح.`,
      profile === 'university'
        ? 'المحاضرة اللي تراجعها اليوم ما تحتاج تذاكرها من الصفر قبل الاختبار.'
        : profile === 'school'
          ? 'الدرس اللي تثبّته اليوم يريحك ليلة الاختبار.'
          : 'اللي تتعلمه شوي شوي يبقى معك أطول.',
    ],
    praise: [
      `${g('أهنيك', 'أهنيكِ')} على الإنجاز يا {name}`,
      'شغل نظيف يا {name}',
      'ممتاز يا {name}، كذا الثبات',
      `${g('ماشي', 'ماشية')} صح يا {name}`,
    ],
    reminderTitle: (name: string) => (name ? `${name}، وقت المذاكرة` : 'وقت المذاكرة'),
    reminders: [
      'ما بتاخذ وقت، 10 إلى 15 دقيقة بس وتكون خلّصت.',
      `مراجعتك اليوم جاهزة، ${g('افتح', 'افتحي')} التطبيق وبس.`,
      'شوي كل يوم أحسن من كثير مرة وحدة.',
      `${g('ثبّت', 'ثبّتي')} اللي ${g('ذاكرته', 'ذاكرتيه')} قبل لا يطير.`,
      'ربع ساعة اليوم توفّر عليك ساعات قبل الاختبار.',
      `جزء واحد اليوم يكفي، المهم ما ${g('توقف', 'توقفين')}.`,
      `جلستك القصيرة تنتظرك، ${g('ذاكر', 'ذاكري')} أو ${g('راجع', 'راجعي')}.`,
    ],
  };
}

type Dict = ReturnType<typeof arabic>;

function english(profile: Profile): Dict {
  const subjectWord = profile === 'self' ? 'topic' : 'subject';
  return {
    appName: 'Muthakara',
    tagline: 'A little every day… and it sticks',

    welcomeTitle: 'Welcome to Muthakara',
    welcomeBody:
      'Study at your own pace, even half a page. The app brings it back after 2, 3, 7, 14 and 30 days until it sticks.',
    whoAreYou: 'What describes you best?',
    profiles: { university: 'University student', school: 'School student', self: 'Learning for myself' },
    profileHints: {
      university: 'Lectures, summaries, references',
      school: 'Books, lessons and exam prep',
      self: 'Books, languages, anything you want to remember',
    },
    iAm: 'I am',
    male: 'Male',
    female: 'Female',
    askName: 'Your name',
    namePlaceholder: 'Your name',
    chooseLanguage: 'Language',
    start: "Let's go",

    goodMorning: 'Good morning',
    goodEvening: 'Good evening',

    updateBanner: 'A new version is ready',
    updateBannerHint: 'Keep going, and tap Update when you are done.',
    updateNow: 'Update',
    saveNudgeTitle: 'Keep your lessons safe?',
    saveNudgeBody: 'Sign in to save your materials to your account and open them on any device. You can continue without an account, but your lessons then stay on this device.',
    saveNudgeSignIn: 'Sign in',
    saveNudgeContinue: 'Continue without an account',
    updateLater: 'Later',
    updateWaitTitle: 'The app is updating now',
    updateWaitBody: 'Please wait a moment. It reopens on the new version once you stop typing. Nothing is lost.',

    todayGoal: "Today's goal",
    minutesOf: (done, goal) => `${done} of ${goal} min`,
    streakDays: (n) => (n === 0 ? 'Start your streak today' : n === 1 ? '1 day in a row' : `${n} days in a row`),
    streakTitle: 'Day streak',
    streakLast7: 'Last 7 days',
    streakTodayDone: 'You studied today, the streak goes on',
    streakTodayPending: 'Study a few minutes today to keep the streak',
    reviewsDue: 'Reviews today',
    newToday: 'New parts',
    partsCount: (n) => (n === 0 ? 'None' : n === 1 ? '1 part' : `${n} parts`),
    pagesCount: (n) => (n === 0 ? 'None' : n === 1 ? '1 page' : `${n} pages`),
    study: 'Study',
    addContentFirst: 'Add some content first to start',
    review: 'Review',
    play: 'Play',
    allDone: "You're done for today. Well done!",
    mySubjects: profile === 'self' ? 'My topics' : 'My subjects',
    newSubject: `New ${subjectWord}`,
    noSubjects: `No ${subjectWord}s yet. Add one, then snap its pages or paste the text.`,
    upcoming: 'Coming up',
    noUpcoming: 'No reviews coming up yet.',
    settings: 'Settings',
    subjectStats: (total, fresh, due) => `${total} parts · ${fresh} new · ${due} due`,

    subjectTitle: `${subjectWord[0].toUpperCase()}${subjectWord.slice(1)} name`,
    subjectPlaceholder:
      profile === 'university'
        ? 'e.g. Principles of Economics – Lecture 3'
        : profile === 'school'
          ? 'e.g. Biology – Unit 2'
          : 'e.g. Atomic Habits',
    create: 'Create',
    save: 'Save',
    cancel: 'Cancel',
    addContent: 'Add content',
    camera: 'Camera',
    gallery: 'Photos',
    pdf: 'Whole PDF file',
    pasteText: 'Text',
    add: 'Add',
    pageN: (n) => `Page ${n}`,
    imageN: (n) => `Photo ${n}`,
    textN: (n) => `Text ${n}`,
    partOf: (label, i, n) => (n > 1 ? `${label} · ${i}/${n}` : label),
    noPages: 'Nothing here yet. Snap a page, pick photos or paste some text.',
    deleteSubject: 'Delete',
    deleteSubjectConfirm: 'Everything in it will be deleted. Are you sure?',
    delete: 'Delete',
    statusNew: 'New',
    statusDue: 'due',
    cameraDenied: 'Camera permission is needed to capture pages.',
    rename: 'Rename',

    gamesTitle: 'Play to remember',
    gamesHint: 'Questions come from your own text, so it sticks while you play.',
    typePrompt: 'Type what is missing',
    finishPrompt: 'Finish the text from memory',
    finishPlaceholder: 'Type the rest, word for word…',
    answerPrompt: 'Type the answer',
    ladderSteps: ['First letter', 'First word', 'Show the answer'],
    lookFirst: 'Look and remember',
    lookFirstHint: 'In 15 seconds the text hides and you write it from memory',
    lookFirstStart: 'Got it, start now',
    ladderStep: (step, points) => (points > 0 ? `${step} (points drop to ${points})` : `${step} (no points)`),
    ladderPointsNow: (n) => `Worth ${n} points now`,
    ladderEarned: (n) => `+${n} points`,
    ladderRevealed: 'Here is the answer. Look at it closely; it will come back next time.',

    questionCard: 'Question & answer',
    questionCardHint:
      'Snap the question and snap its answer (even on the same page, crop each one) or type them. The app quizzes you on it in a different way each time.',
    theQuestion: 'Question',
    theAnswerLabel: 'Answer',
    questionTextPlaceholder: 'e.g. What is the law of demand?',
    answerTextPlaceholder: 'e.g. Price and quantity demanded move in opposite directions',
    readingPhoto: 'Reading the photo…',
    photoReadFailed: "Couldn't read the photo, type it instead",
    importantLabel:
      profile === 'university' ? 'The lecturer stressed this' : profile === 'school' ? 'The teacher stressed this' : 'Important',
    importantHint: 'Comes first and returns at least every week',
    saveCard: 'Save card',
    saveAndNext: 'Save and add another',
    cardSaved: 'Question saved',
    needBoth: 'Write the question and the answer',

    fileTitle: 'Whole file',
    readingFile: 'Reading and organising the file…',
    readingFilePage: (n) => `Reading page ${n}…`,
    fileSlowHint: 'Scanned pages take longer because they are read like photos.',
    lessonsCount: (n) => (n === 1 ? '1 lesson' : `${n} lessons`),
    questionsCount: (n) => (n === 1 ? '1 question' : `${n} questions`),
    fileOrganized: (lessons, questions) => `Organised into ${lessons} and ${questions}`,
    teacherAsk:
      profile === 'self'
        ? 'Anything especially important?'
        : `Did your ${profile === 'university' ? 'lecturer' : 'teacher'} stress any lessons or questions?`,
    teacherAskHint: 'Star them: they come first and return at least every week. Untick anything you don\'t want.',
    lessonsTitle: 'Lessons',
    questionsTitle: 'Questions found',
    addToSubject: profile === 'self' ? 'Add to topic' : 'Add to subject',
    saveAsPages: 'Just save it as pages to browse',
    fileReadFailed: "Couldn't read the file's text. You can save it as pages and study from them, or snap the important pages.",
    fileTooBig: 'The file is too big for the phone (over 15 MB). Split it or snap the important pages.',
    pagesReadOf: (from, to, total) => `Read pages ${from} to ${to} of ${total}.`,
    countingPages: 'Counting the pages…',
    pagesSkippedGarbled: (n) =>
      n === 1 ? "1 page couldn't be read properly, so I left it out. Snap it if you need it." : `${n} pages couldn't be read properly, so I left them out. Snap them if you need them.`,
    aiReadHardPages: (n) => (n === 1 ? 'Read it with the AI (1 use)' : `Read them with the AI (${n} uses, one per page)`),
    aiReadingPages: (done, of) => `The AI is reading the hard pages… ${done} of ${of}`,
    pdfPagesTotal: (n) => `The file has ${n} pages`,
    pdfChooseHint: (max) => `I read up to ${max} pages at a time. Pick which pages, and upload the file again for the rest.`,
    pdfFrom: 'From page',
    pdfTo: 'To page',
    pdfReadPages: 'Read these pages',
    pdfTooManyPages: (max) => `${max} pages at most. Split it over more than one go.`,
    pdfBadRange: (total) => `Use page numbers from 1 to ${total}, the first no bigger than the second.`,

    aiTitle: 'AI questions',
    aiButton: 'Make questions with AI',
    aiSettingsTitle: 'AI',
    aiCloudLabel: 'Smart reading and AI questions',
    aiCloudBody:
      "Built into the app: no key needed, just sign in. It reads your photos accurately and writes varied questions. A photo or text is sent to the AI only when you use it. If you turn it off or you're offline, photos are read on your device.",
    aiOwnKeyTitle: 'Your own key (optional)',
    aiSettingsBody: 'If you have a Claude or Google key you can use it instead of the built-in AI. The key stays on your device.',
    aiKeyLabel: 'Claude or Google key',
    aiGetKey: 'Free Google key',
    aiGetClaudeKey: 'Claude key',
    aiModelLabel: 'Claude model',
    aiModels: { 'claude-opus-5-5': 'Strongest', 'claude-sonnet-5-5': 'Balanced', 'claude-haiku-5-5': 'Cheapest' },
    aiModelHint: 'The strongest is most accurate and costs more (about 4¢ a page); the cheapest is under 1¢.',
    aiUsingClaude: 'Reading the photo with AI',
    aiErrorCredit: "The AI isn't available right now. Try again later.",
    aiKeySaved: 'Key saved',
    aiNoKey: 'The AI is turned off. Turn it on in Settings.',
    aiNoText: 'This subject has no text yet. Add photos, a file or text first.',
    aiWorking: (i, n) => `Writing questions… ${i} of ${n}`,
    aiPrivacy: "The subject's text is sent to the AI service to write the questions.",
    aiStart: 'Start',
    aiErrorKey: 'The key is not valid. Check it in Settings.',
    aiErrorLimit: 'Too many requests in a row. Try again in a minute.',
    aiErrorNetwork: 'No internet connection.',
    aiErrorOther: 'The AI is busy right now. Try again shortly.',
    aiNone: 'No questions came back. Try again.',
    typePlaceholder: 'Missing words…',
    check: 'Check',
    clear: 'Clear',
    nothingToPlay: 'Add something with text (a page photo or pasted text) and you can play right away.',
    score: (c, n) => `${c} / ${n}`,
    gameOver: 'Round complete',
    perfect: 'Perfect score',
    playAgain: 'Another round',
    next: 'Next',

    correct: ['Spot on', 'Exactly', 'Correct', 'You know this one'],
    close: 'Close, almost there',
    closeMissing: (pct: number, words: string) => `About ${pct}%. Missing: ${words}`,
    closeCountOnly: (pct: number) => `About ${pct}%. Check your words and try again`,
    wrong: "Not quite. Try again, you've got one more chance",
    wrongFinal: "No worries, here's the answer. It'll come back in your review.",
    timeUp: "Time's up",
    theAnswer: 'Answer',
    memorized: 'Got it, keep going',

    studySession: 'Study session',
    timeLeft: 'Left of your goal',
    overtime: "Past today's goal",
    of: (i, n) => `${i} of ${n}`,
    stepListen: 'Listen',
    stepLook: 'Last look',
    stepTest: 'Quick test',
    listenHint: 'Focus while you listen, and repeat along if you like',
    listenAgain: 'Again',
    stopListening: 'Stop',
    skip: 'Skip',
    addTextHint: 'Add the page text so the app can read it to you and test you',
    addText: 'Add text',
    lookHint: "Read it one last time, then we'll test you",
    repeatTitle: 'A long passage: learn it by repetition',
    repeatSteps: [
      'Write it out by hand once.',
      'Say it aloud several times.',
      'Listen to it with the listen button.',
      'Try saying or writing it from memory, then test yourself.',
    ],
    readyForTest: "I'm ready",
    noVoice: (lang, platform) => {
      const name = lang === 'ar' ? 'Arabic' : 'English';
      if (platform === 'android')
        return `No ${name} voice on your phone. Turn it on in Settings → Text-to-speech → Google engine → Install voice data → ${name}. Until then, read the text yourself.`;
      if (platform === 'ios')
        return `No ${name} voice on your phone. Download one in Settings → Accessibility → Spoken Content → Voices → ${name}. Until then, read the text yourself.`;
      return `Your browser has no ${name} voice. Try Edge or Safari, or open the site on your phone. Until then, read the text yourself.`;
    },
    keywords: 'Keywords / summary',
    keywordsPlaceholder: 'The key words in your own words',
    question: 'A question for yourself',
    questionPlaceholder: 'e.g. What do mitochondria do?',
    studyHint:
      'Read the page carefully and write its key words and a question to test yourself. Or add its text from the details so the app can read it to you and test you.',
    doneWithPage: 'Got it',
    openFile: 'Open file',
    openFileHint: (label) => `Open the file and go to ${label}`,
    sessionDone: 'Session complete',
    studiedParts: (n) => `You studied ${n === 1 ? '1 part' : `${n} parts`}. First review is in two days.`,
    nothingToStudy: 'Nothing new to study. Add content or do a review.',
    dailyNewDone: (n: number) =>
      `That's today's new parts done (${n === 1 ? '1 part' : `${n} parts`}). A little each day sticks better; too many new parts pile up reviews two days later.`,
    studyMore: 'Study 3 more parts',
    stopHere: "That's enough for now",
    backHome: 'Home',

    examTitle: 'Exam date',
    examNone: "Set the exam date and the app steps up your reviews before it.",
    examSet: 'Set date',
    examClear: 'Remove date',
    examChange: 'Change date',
    examInDays: 'In',
    examLeft: (n) => (n === 0 ? 'The exam is today. Good luck!' : n === 1 ? 'The exam is tomorrow' : `The exam is in ${n} days`),
    daysCount: (n) => (n === 1 ? '1 day' : `${n} days`),
    examRhythm: (gap) => (gap === 0 ? 'Reviews now: twice a day' : gap === 1 ? 'Reviews now: every day' : `Reviews now: every ${gap} days`),
    examRhythmHint: 'Reviews get closer together as the exam nears: the gap is about 15% of the days left (Cepeda et al., 2008).',
    examCram: 'Exam cram',
    examCramHint: 'A day-by-day plan until the exam: important parts first, then your mistakes. You can also send past exam papers.',
    examSession: 'Exam review',
    planTitle: 'Exam plan',
    planToday: "Today's task",
    planTodayCount: (done, total) => `Reviewed ${done} of ${total}`,
    planStart: "Start today's task",
    planContinue: "Continue today's task",
    planTodayDone: "Today's task is done 👏 Review more or take a rest.",
    planDaysTitle: 'Schedule until the exam',
    planFinalPass: 'Final pass over the important points',
    planNoExam: 'Set the exam date on the subject screen first.',
    planNoPages: 'Add lessons to the subject first, then I can plan it.',
    planOpen: 'Open the plan',
    examPapersTitle: 'Exam papers',
    examPapersHint:
      'Send photos or a PDF of past exam papers and I will pick out what the exam focuses on, each point in full with its definition, and make it important in the plan.',
    examPapersPhotos: 'Photos of the paper',
    examPapersPdf: 'PDF file',
    examReading: 'Reading the paper…',
    examAnalyzing: 'Looking at what the exam focuses on…',
    examNoText: "I couldn't read the paper. Try clearer photos.",
    examPointsFound: (n) => (n === 1 ? 'Found 1 important point' : `Found ${n} important points`),
    examPointsAdd: (n) => `Add to the review · ${n}`,
    examPointsAdded: (n) => (n === 1 ? '1 point added to the plan' : `${n} points added to the plan`),
    examPointsTitle: 'Important points for the exam',
    examPointLabel: 'Important point',
    examHome: (title, n) => (n === 0 ? `${title} exam today` : n === 1 ? `${title} exam tomorrow` : `${title} exam in ${n} days`),
    examRoundDone: 'You went through the whole subject! Do another round or take a rest.',
    examAgain: 'Another round',
    breakTitle: 'Break time',
    breakBody: (focus, rest) => `You've studied for ${focus} minutes straight. Rest for ${rest} minutes; the app tells you when it's over.`,
    quietRestTitle: 'Put the phone away',
    quietRestBody:
      'Sit quietly, close your eyes or take a short walk, drink some water. No social media, videos or news. Quiet rest with nothing new coming in helps your brain settle what you just studied (Dewar et al., 2012).',
    breakNotifyBody: "Back to studying, your brain's ready 💪",
    timerTitle: 'Study timer',
    timerEnabled: 'Automatic breaks while studying',
    focusLength: 'Study time before a break',
    breakLength: 'Break length',
    breakOver: "Break's over, let's go 💪",
    breakResume: 'Back to studying',
    breakSkip: 'Skip the break',
    nextBreak: (m) => `Break in ${m} min`,

    reviewSession: 'Review session',
    timerAsk: 'Want a timer per question?',
    timerNone: 'No timer',
    timerPerQuestion: (m: number) => `${m} min per question`,
    timerChoose: 'Choose',
    startTest: 'Start the test',
    cardsInSession: (n: number) => `${n} cards in this session`,
    timerOnNote: 'Each question has a timer.',
    timerOffNote: 'No timer. Take your time.',
    recallPrompt: 'Recall the page before revealing it',
    recitePrompt: 'Say the whole part from memory, aloud or in your head, then reveal it',
    reviewAnswer: 'Answer',
    backupTitle: 'Backup',
    backupHint: 'Save a file with all your subjects, their texts and review dates, and keep it somewhere safe. If the app is cleared or you change device, bring it back here. Photos and PDF files are not in it, only the texts.',
    backupSave: 'Save a backup file',
    backupRestore: 'Restore from a file',
    backupRestoreConfirm: (n: number) => `${n === 1 ? '1 subject' : `${n} subjects`} from the file will be added next to yours. Nothing is deleted.`,
    backupRestored: (subjects: number, pages: number) => `Restored ${subjects} subjects and ${pages} parts.`,
    backupNotValid: 'This file is not a Muthakara backup.',
    backupFailed: "That didn't work. Try again.",
    noNotes: "You didn't write notes for this page. Try to recall its main points.",
    reveal: 'Reveal',
    howWell: 'How well did you remember?',
    again: 'Forgot',
    hard: 'Hard',
    good: 'Remembered',
    reviewDone: "Today's reviews are done",
    reviewSummary: (good, hard, again) => `Right ${good} · Close ${hard} · Needs work ${again}`,
    nothingToReview: 'No reviews today. Study something new or play a round.',
    reviewsWaiting: (n: number) =>
      `${n === 1 ? '1 overdue part is' : `${n} overdue parts are`} left. They come back over the next days instead of all at once.`,
    reviewRestNow: 'Review them all now',

    importTitle: 'Page text',
    reading: 'Reading the text from the photo…',
    readingProgress: (p) => `Reading the text… ${p}%`,
    ocrFailed: "We couldn't read the text. Type or paste it yourself, or save it as a photo only.",
    ocrUnavailable: "We couldn't start text reading. Check your internet connection (needed the first time), or paste or type the text yourself.",
    checkText: 'Check the text and fix any mistakes before saving',
    textPlaceholder: 'Paste or type the text here…',
    partsPreview: (n) => `Will be split into ${n === 1 ? '1 part' : `${n} parts`}`,
    saveText: 'Save text',
    saveImageOnly: 'Save as photo only',
    imageXofY: (i, n) => `Photo ${i} of ${n}`,
    pasteTitle: 'Add text',

    aiOrganize: 'Organise with AI',
    aiOrganizing: 'AI is organising the text…',
    aiOrganizeHint: 'Fixes reading mistakes, splits the text, and writes key words and a question for each part.',
    aiOrganizeHintPlain: 'Fixes reading mistakes and splits the text into short parts, with no questions: this subject is learnt word for word by repetition.',
    aiSuggest: 'Suggest with AI',
    aiFixReading: 'Fix the reading with AI (1 use)',
    aiFixHint: "Fixes misread words and stray symbols without changing the book's wording.",
    aiFixed: 'Reading fixed. Check the text above, then press save.',
    aiFixUndo: 'Go back to the text before the fix',
    aiFixQuestion: 'Fix with AI (1 use)',
    aiFixedQuestion: 'Fixed with AI. Check it before saving.',
    aiFixUndoShort: 'Undo',
    aiFixAll: (n) => `Fix all with AI (${n === 1 ? '1 use' : `${n} uses`})`,
    aiFixingAll: (done, of) => `Reading the pages and fixing the lessons and questions… ${done} of ${of}`,
    aiFixedAll: "Fixed from the book's pages in its own words. Check them before saving.",
    aiFixUndoAll: 'Undo all',
    memorizeTitle: 'To memorise: explanation from the book',
    explanationFirst: 'Ordinary',
    bookKindTitle: 'Kind of material',
    bookKindSuggested: (kind) => `From the text it looks like: "${kind}". You can change it.`,
    useAuthorText: 'Use "Text with commentary"',
    explanationAndQuestions: 'Questions and answers',
    authorTextOnly: 'Text with commentary',
    authorSaveMemorize: 'Memorise the text, commentary under it',
    authorSaveRead: 'To understand only',
    authorMemorizeDone: "You memorise the author's words with study, reviews and tests; the commentary under them is to understand only, never tested.",
    readLabel: (title) => `To understand · ${title}`,
    explainLabel: "Commentator's explanation",
    refersLabel: 'Refers to',
    authorTextTitle: "The author's words",
    noExplain: "No commentary on this passage was found on the pages read.",
    explainHint: "The commentator's detail of the author's words above, to understand them.",
    authorTextOnlyHint: (n) =>
      `"Text with commentary": for books of commentary. The AI looks at the page photos and copies the book author's own words, each with the commentator's explanation under it. You memorise the text; the commentary is under it to understand (${n === 1 ? '1 use' : `${n} uses`}).`,
    authorTextOnlyDone: "Each part has the author's words with the commentator's explanation under it. For understanding only: saved in the subject to read any time, never studied or tested.",
    readingAuthorText: (done, of) => `Reading the pages for the author's text… ${done} of ${of}`,
    authorTextNone: "I found no text by the book's author on these pages.",
    explanationFirstHint:
      'The whole explanation in order; questions inside it (such as students asking the teacher) stay where they are. Only pairs the author marked "Q" and "A" become questions.',
    explanationAndQuestionsHint:
      'Every question found becomes a card with its answer; a follow-up asked straight after joins the same question and answer.',
    memorizeHint: "These are not questions: they are the author's explanation, even when phrased as a question and answer. Memorise them in his words with repetition.",
    unsureAsk: 'This looks more like explanation than a question. Memorise it all, or keep it as a question and answer?',
    memorizeWhole: 'Memorise it all',
    keepAsQuestion: 'Keep as question & answer',
    moveToMemorize: 'Move to memorise',
    unclearQuestion: (why) => `Careful: the question may be unclear on its own. ${why}`,
    aiReadyPlain: (n) => `Ready: ${n === 1 ? '1 part' : `${n} parts`} to learn word for word by repetition.`,
    aiReady: (n) => `Ready: ${n === 1 ? '1 part' : `${n} parts`} with key words and questions. Edit the text above to go back to the normal split.`,
    helperSettingsTitle: 'AI helper',
    accountTitle: 'Account',
    accountPitch: 'Sign in to keep your lessons and progress in your account and open them on any device.',
    accountOptional: 'Optional: the app works without an account, but your lessons then stay on this device only.',
    signInGoogle: 'Continue with Google',
    signInEmail: 'Continue with email',
    emailLabel: 'Your email',
    sendCode: 'Send code',
    codeSent: (email: string) => `We sent a 6-digit code to ${email}. If it's not there, check spam.`,
    codeLabel: 'Code',
    verifyCode: 'Confirm',
    changeEmail: 'Change email',
    signInFailed: "Couldn't sign in. Check your internet and try again.",
    codeWrong: 'That code is wrong or expired. Ask for a new one.',
    signedInAs: (email: string) => `Signed in as ${email}`,
    syncing: 'Saving to your account…',
    syncedAt: (time: string) => `Last saved to your account: ${time}`,
    syncFailed: "Couldn't save to your account right now (probably no internet). Your lessons are safe on this device and will upload later.",
    syncNow: 'Save now',
    signOut: 'Sign out',
    signOutConfirmTitle: 'Sign out?',
    signOutConfirmBody: 'Your lessons stay in your account and are removed from this device.',
    signOutUnsyncedTitle: "Your latest changes aren't in your account yet",
    signOutUnsyncedBody: "They couldn't be sent, most likely no internet. If you sign out now they are lost from this device. Connect and try again.",
    signOutAnyway: 'Sign out and lose them',
    deleteAccount: 'Delete account',
    deleteAccountConfirmTitle: 'Delete your account for good?',
    deleteAccountConfirmBody: 'Your account and all your lessons and photos are deleted from the cloud and this device. This cannot be undone.',
    deleteAccountSubscribed:
      '\n\nNote: you have an active Muthakara Pro subscription, and deleting the account does not cancel it. Polar keeps charging every month; if you come back with the same email, the subscription returns. If you don\'t want it, cancel it first from the "manage subscription" link in Polar\'s email.',
    deleteAccountFailed: "Couldn't delete the account right now. Check your internet and try again.",
    haveAccount: 'I have an account, restore my lessons',
    accountPrivacy: 'Only you can see your lessons, and they are encrypted. Your own API keys never leave this device.',
    aiFreeLeft: (n) => (n === 0 ? 'Your free AI uses are spent. Subscribe to Muthakara Pro to keep going.' : `${n} of 5 free AI uses left.`),
    aiFreeHint: 'Reading a photo, organising a text or writing questions each count as one use. Reading on the device is always free.',
    aiNeedsAccount: 'Sign in to get 5 free AI uses.',
    aiSignIn: 'Sign in',
    aiSubscribe: 'Subscribe to Muthakara Pro',
    aiSubscribed: 'Subscribed to Muthakara Pro: AI is open for you.',
    aiSubscribeHint: 'Monthly, cancel any time. After paying, come back here and it turns on within a minute.',
    aiErrors: {
      sign_in: 'Sign in to use the AI. You get 5 free uses.',
      free_used: "You've used your 5 free AI uses. Subscribe to Muthakara Pro to keep going; reading on the device stays free.",
      limit: 'Too many requests in a row. Try again in a minute.',
      daily_limit:
        `You've had today's share of AI, and everything is saved. It's back at ${resetClock()} your time.` +
        (SUPPORT ? ` Need more? Write to us: ${SUPPORT}` : ''),
      not_configured: "The AI isn't working on the site right now. Try again later.",
      bad_key: "The AI isn't available right now. Try again later.",
      too_long: 'The text is too long. Add it in a few smaller pieces.',
      busy: 'The AI is busy right now. Try again in a minute.',
      refused: "The AI couldn't work with this text.",
      network: 'No connection. Check your internet and try again.',
      failed: 'Something went wrong. Try again.',
    },

    pageDetails: 'Details',
    passage: 'Text',
    nextReview: 'Next review',
    notStudied: 'Not studied yet',
    reviewsCount: (n) => `Reviews: ${n}`,
    resetProgress: 'Start over',
    deletePage: 'Delete part',
    deletePageConfirm: 'Delete this part?',
    saved: 'Saved',
    listen: 'Listen',

    yourName: 'Your name',
    dailyMinutes: 'Daily study minutes',
    answerTime: 'Time to answer each question',
    seconds: (n) => `${n} sec`,
    listenRepeats: 'How many times each part is read aloud',
    times: (n) => (n === 1 ? 'Once' : 'Twice'),
    reminder: 'Daily reminder',
    reminderTime: 'Reminder time',
    reminderWebNote:
      "Browsers can't alert you while the site is closed, so add a daily reminder to your calendar at the time above and you'll get an encouraging alert every day.",
    addToGoogleCalendar: 'Add to Google Calendar',
    reminderPromptTitle: 'Get a daily reminder',
    reminderPromptBody: 'One alert a day at a time that suits you, through your calendar.',
    downloadCalendar: 'iPhone or other calendar (file)',
    notifDenied: 'Notifications are off. Turn them on in your phone settings.',
    sound: 'Nature sounds',
    howItWorks: 'How does it work?',
    howItWorksBody:
      'Every part you study comes back after 2, 3, 7, 14, 30 and 60 days. Right moves it up a step, close keeps it with a shorter wait, wrong brings it back tomorrow and starts over. When you sign in, your data is saved to your account and opens on any device; without an account it stays on this device only.',
    minutesShort: (n) => `${n} min`,

    today: 'today',
    tomorrow: 'tomorrow',
    inDays: (n) => `in ${n} days`,
    overdue: (n) => (n === 1 ? '1 day overdue' : `${n} days overdue`),

    xp: 'XP',
    xpGained: (n) => `+${n} XP`,
    level: (n) => `Level ${n}`,
    toNextLevel: (n) => `${n} XP to next level`,
    levelUp: (n) => `You reached level ${n}`,
    achievements: 'Achievements',
    newAchievement: 'New achievement',
    achievementNames: {
      first_page: 'First part',
      ten_pages: '10 parts',
      fifty_pages: '50 parts',
      streak3: '3 days in a row',
      streak7: 'Full week',
      streak30: 'Full month',
      reviews25: '25 reviews',
      reviews100: '100 reviews',
      first_game: 'First round',
      perfect_game: 'Perfect score',
      mastered10: 'Locked in 10 parts',
      level5: 'Level 5',
    },
    combo: (n) => `${n} right in a row`,

    encouragements: [
      '{name}, fifteen minutes today beats two hours the night before the exam.',
      'Keep going, {name}. Every review makes it stick.',
      'Consistency beats talent, {name}.',
      'A small step every day shows on exam day.',
      'Start with just one part, {name}. The rest follows.',
      "Nice work, {name}. You're on track.",
      profile === 'university'
        ? "The lecture you review today is one you won't have to relearn before the exam."
        : profile === 'school'
          ? 'The lesson you lock in today makes exam night easier.'
          : 'What you learn little by little stays longer.',
    ],
    praise: ['Well done on this, {name}', 'Clean work, {name}', "Excellent, {name}. That's how it sticks", "You're on track, {name}"],
    reminderTitle: (name) => (name ? `${name}, time to study` : 'Time to study'),
    reminders: [
      "It won't take long, just 10 to 15 minutes.",
      'Your review is ready. Just open the app.',
      'A little every day beats a lot at once.',
      'Lock in what you studied before it slips away.',
      'Fifteen minutes today saves hours before the exam.',
      "One part today is enough. Just don't stop.",
      'Your short session is waiting: study or review.',
    ],
  };
}

export type Strings = Dict;

export function getStrings(lang: Language, gender: Gender, profile: Profile): Strings {
  return lang === 'en' ? english(profile) : arabic(gender === 'f', profile);
}

/** Fills {name}; when the user gave no name, the phrase is reworded without it. */
export function withName(template: string, name: string): string {
  const n = name.trim();
  if (n) return template.replaceAll('{name}', n);
  return template
    .replace(/\s*يا \{name\}/g, '')
    .replace(/\{name\}[،,]\s*/g, '')
    .replace(/,\s*\{name\}/g, '')
    .replace(/\{name\}/g, '')
    .replace(/^\s*(\p{L})/u, (c) => c.toUpperCase())
    .trim();
}

/** Picks a stable item for the day so the message does not change on every render. */
export function pickForDay<T>(items: readonly T[], day: string, salt = 0): T {
  let h = salt;
  for (const ch of day) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return items[h % items.length];
}

export function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export function relativeDay(date: string, today: string, s: Strings): string {
  const n = daysBetween(today, date);
  if (n < 0) return s.overdue(-n);
  if (n === 0) return s.today;
  if (n === 1) return s.tomorrow;
  return s.inDays(n);
}

export function formatDate(date: string, lang: Language): string {
  const [y, m, d] = date.split('-').map(Number);
  try {
    return new Date(y, m - 1, d, 12).toLocaleDateString(lang === 'ar' ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', {
      weekday: 'short',
      day: 'numeric',
    });
  } catch {
    return date;
  }
}

/**
 * Shown when a newer version went live while the app was open (see app-update.ts).
 * It can appear before the student's language is known, so it carries both.
 */
export const UPDATE_READY = {
  ar: {
    title: 'فيه تحديث جديد',
    body: 'نزلت نسخة أحدث من مذاكرة. اضغط "حدّث" عشان تفتح عليها، ودروسك وتقدّمك محفوظة.',
    button: 'حدّث',
  },
  en: {
    title: 'A new version is ready',
    body: 'A newer version of Muthakara is out. Tap Update to open it. Your lessons and progress are saved.',
    button: 'Update',
  },
} as const;
