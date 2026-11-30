# مذاكرة · Muthakara

تطبيق للدراسة بالمراجعة المتباعدة: ادرس صفحات قليلة كل يوم في جلسة قصيرة (مثل 15 دقيقة)، والتطبيق يذكّرك بمراجعتها بعد يومين ثم 3 ثم 7 ثم 14 ثم 30 ثم 60 يوماً حتى تثبت في ذاكرتك.

A spaced-repetition study app: study a few pages a day in a short session, then review each page after 2, 3, 7, 14, 30 and 60 days.

## المزايا · Features

- **لكل المراحل:** أول شاشة تختار فيها: طالب جامعي، طالب مدرسة، أو تتعلم لنفسك.
- **قراءة النص من الصور:** تصوّر الصفحة والتطبيق يقرأ النص (عربي وإنجليزي) ويقسمه لمقاطع قصيرة. القراءة تشتغل في نسخة الموقع بدون أي خادم خارجي. في الجوال تلصق النص أو تكتبه.
- **ذاكر على راحتك:** ولو نص صفحة، بدون حد يومي.
- **طريقة الحفظ:** التطبيق يقرأ المقطع بصوت مرة أو مرتين، ثم نظرة أخيرة على النص، ثم اختبار سريع.
- **الاختبار:** وقت للإجابة (30 أو 60 أو 90 ثانية)، والتطبيق يقول: صح، أو "قربت"، أو "حاول مرة ثانية" مع فرصة ثانية.
- **ألعاب:** أكمل الفراغ، اكتب من ذاكرتك، رتّب الكلمات، طابق. تختار لعبة لكل مادة وتغيّرها من داخلها.
- **المراجعة المتباعدة:** 2، 3، 7، 14، 30، 60 يوم، والنتيجة تحدد موعد الرجوع.
- **تنبيه يومي** بعبارة تشجيعية مختلفة كل يوم (في تطبيق الجوال).
- **أصوات من الطبيعة** بدون موسيقى، ونقاط ومستويات وإنجازات.
- **لغتان:** العربية (طالب/طالبة) والإنجليزية.
- **خصوصية:** كل البيانات محفوظة على الجهاز فقط. لو استخدمت مساعد Claude، النص اللي تختار ترتيبه بس يُرسل لـ Claude.

## التشغيل · Running it

```bash
npm install
npx expo start          # scan the QR code with Expo Go on your phone
npx expo start --web    # run in the browser
```

## الاختبارات · Checks

```bash
npm test                # scheduling, games, answer checking
npx tsc --noEmit
npx expo lint
```

## نشر الموقع · Web deploy

`netlify.toml` builds the web version with `npx expo export --platform web` and sets the
cross-origin isolation headers that the in-browser SQLite database needs. Connect the
repository in Netlify and it deploys on every push to `main`.

## مساعد Claude · Claude helper

زر **«رتّب بـ Claude»** في شاشة إضافة النص يصحّح أخطاء قراءة الصور، ويقسّم النص لمقاطع، ويكتب لكل مقطع كلمات مفتاحية وسؤال مراجعة. وزر **«اقترح بـ Claude»** في تفاصيل المقطع يكتب الكلمات والسؤال لمقطع موجود.

مفتاح Anthropic **ما يدخل الكود ولا المتصفح أبداً**: التطبيق يكلّم دالة Netlify (`netlify/functions/claude.mts`) وهي اللي تحمل المفتاح.

الذكاء يحتاج تسجيل دخول: كل حساب له **5 استخدامات مجانية** (قراءة صورة، ترتيب نص، كتابة أسئلة أو كلمات). فحص المعنى أثناء الكتابة ما ينحسب. القراءة على الجهاز وقراءة ملفات PDF مجانية دايمًا.

1. في Netlify: **Site configuration → Environment variables** أضف `ANTHROPIC_API_KEY` = مفتاحك من console.anthropic.com (علّم عليه Secret). `MUTHAKARA_ACCESS_CODE` ما عاد له داعي، تقدر تحذفه.
2. في Supabase: **SQL Editor → New query**، الصق ملف `supabase/schema.sql` كامل واضغط **Run** (آمن تشغيله أكثر من مرة).
3. أعد النشر (Deploys → Trigger deploy).

حماية الرصيد (اختيارية، ولها قيم افتراضية آمنة): `AI_TOTAL_DAILY` (1000 طلب باليوم للموقع كله)، `AI_USER_DAILY` (50 لكل حساب)، `AI_IP_DAILY` (300 لكل عنوان). وحط حد إنفاق شهري في console.anthropic.com → Limits.

Both AI functions use `claude-haiku-5-5` (about $0.0002 to $0.0015 per request). The key stays in the
Netlify environment; the app sends the person's Supabase sign-in token, and `netlify/lib/allowance.ts`
checks the free uses (`ai_uses_left` / `ai_spend_use` in `supabase/schema.sql`) and the daily limits.
For a phone build, set `EXPO_PUBLIC_AI_URL` to `https://<your-site>.netlify.app/.netlify/functions/claude`.
Locally, run `npx netlify dev` so the functions are served next to the app.

## الصوت الطبيعي · Natural voice

زر الاستماع يقرأ بصوت عربي طبيعي من Azure (حامد)، على كل الأجهزة حتى Chrome على الكمبيوتر. لو الصوت السحابي مو مضبوط أو خلص رصيده، التطبيق يرجع لصوت الجهاز.

1. سوّ حساب مجاني في portal.azure.com، وبعدين **Create a resource → Speech** واختر الخطة **Free F0**. الخطة المجانية تتوقف عند حدها (500 ألف حرف بالشهر) وما تحاسبك.
2. من صفحة المورد ← **Keys and Endpoint** انسخ **KEY 1** و**Location/Region**.
3. في Netlify أضف `AZURE_SPEECH_KEY` (علّم عليه Secret) و`AZURE_SPEECH_REGION`، وبعدين أعد النشر.

كل مقطع ينقرى من السحابة مرة وحدة وينحفظ، فإعادته مجانية. واختياري: `TTS_MONTHLY_CHARS` (افتراضي 450000)، `TTS_IP_DAILY` (200)، `TTS_VOICE_AR` (`ar-SA-HamedNeural`، أو `ar-SA-ZariyahNeural` لصوت أنثى).

## هيكل الكود · Code layout

| Path | What it holds |
| --- | --- |
| `src/app/` | Screens (Expo Router): home, welcome, study, review, subject, page, settings, games |
| `src/components/` | Shared UI, page viewer, points/achievement toasts |
| `src/lib/srs.ts` | Review scheduling (intervals, grades) |
| `src/lib/game.ts` | Points, levels, achievements, puzzle generators |
| `src/lib/db.ts` | SQLite schema and queries |
| `src/lib/i18n.ts` | Arabic (male/female) and English text |
| `src/lib/text.ts` | Splitting text into parts, checking typed answers |
| `src/lib/ai.ts` | Calls the Claude helper (split text, key words, questions) |
| `netlify/functions/claude.mts` | Server side of the Claude helper; holds the API key |
| `src/lib/ocr.web.ts` | Reading text from photos in the browser (Tesseract, self-hosted in `public/ocr`) |
| `src/lib/speech.ts` | Reading passages aloud |
| `scripts/copy-ocr-assets.js` | Copies the OCR engine into `public/ocr` after `npm install` |
| `scripts/make-sounds.py` | Generates the sound effects in `assets/sounds/` |

## Accounts and cloud backup (optional)

Sign-in (Google, or an email code) and sync between devices run on a free Supabase project.
Until it is set up the app works exactly as before, with everything on the device.

1. Create a Supabase project and run `supabase/schema.sql` in its SQL Editor.
2. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_KEY` (the publishable key) in Netlify's environment variables, then redeploy.
3. In Supabase → Authentication → URL Configuration, add the site URL and `muthakara://account` as redirect URLs.
4. For Google: add a Google OAuth client in Supabase → Authentication → Sign In / Providers.
5. For email codes (hidden until `EXPO_PUBLIC_EMAIL_SIGN_IN=1`): put `{{ .Token }}` in the Magic Link email template, and add your own SMTP sender (Supabase's built-in one only mails the project's team).

The device database stays the main copy (`src/lib/sync.ts`): triggers stamp every change, and a sync pushes local changes, pulls the rest, and keeps the newest version of each row.
