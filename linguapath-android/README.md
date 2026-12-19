# LinguaPath — Android til o'rganish ilovasi

Ingliz, nemis va rus tillarini **A1 → C2** darajasigacha bosqichma-bosqich o'rgatadigan Android ilovasi.
Dizayn o'quv yo'li (learning path), pastki navigatsiya va "AI o'qituvchi" g'oyasiga asoslangan, lekin
barcha nom, logotip, belgi va matnlar original.

## Imkoniyatlar

| Bo'lim | Nima qiladi |
|---|---|
| **O'rganish (Learn)** | A1→C2 darajalari, unitlar va darslar **ketma-ketlikda** ochiladi. Har bir darsda 1–3 yulduz. Kunlik streak, XP va tangalar. |
| **Mashqlar** | Tanlov, bo'shliqni to'ldirish, tarjima, tinglab yozish, **gapirish** (ovozni tanish), juftlash, so'zlarni tartiblash. |
| **O'qish (Read)** | Har bir daraja uchun qisqa matn. So'zni bossangiz ma'nosi chiqadi, so'ng savollarga javob berasiz. |
| **O'yin (Play)** | Takroriy kartochkalar (SM-2 algoritmi), tinglab yozish (TTS), AI yangi mashqlar yaratadi, kino/multfilm parchalari. |
| **Parchalar (Clips)** | O'zingiz qonuniy olgan video/audio va `.srt` subtitr faylini import qilasiz. Har bir gap alohida gapirish/tinglash mashqiga aylanadi. |
| **AI o'qituvchi** | Anthropic API orqali suhbat: grammatika tushuntirish, gapni to'g'rilash, suhbat o'ynash. |
| **Profil** | Til, maqsadli daraja, kunlik maqsad, nutq tezligi, API kalit. |

## Muhim: mualliflik huquqi

Ilova **hech qanday kino yoki multfilm matnini yoki videosini o'z ichiga olmaydi va yuklab bermaydi**.
Kino/multfilm parchalari uchun faqat siz o'zingiz qonuniy olgan fayllardan foydalaning. Kontentdagi
hikoyalar va mashqlar original matnlar.

## Texnologiyalar

- Kotlin, Jetpack Compose, Material 3, Navigation Compose
- Room (progress, kartochkalar, klipler), DataStore (sozlamalar)
- `EncryptedSharedPreferences` — API kalit qurilmada shifrlangan holda saqlanadi
- Android `TextToSpeech` (tinglash) va `SpeechRecognizer` (gapirish)
- Media3 ExoPlayer (klip segmentlarini ijro etish)
- OkHttp + kotlinx.serialization (AI tutor va kontent)
- minSdk 26, targetSdk 35

## Arxitektura

```
app/src/main/java/com/linguapath/app/
├── data/
│   ├── model/      Kurs modellari, Exercise (sealed), JSON konfiguratsiya
│   ├── db/         Room: lesson_progress, daily_stats, vocab_cards, clips
│   ├── settings/   DataStore sozlamalar, shifrlangan API kalit
│   └── repo/       CourseRepository (kontent + ketma-ketlik), ProgressRepository
├── domain/         Sof Kotlin: Grading, TextMatching, Sm2, SrtParser (unit-testlangan)
├── ai/             TutorApi (Anthropic Messages API), TutorPrompts
├── media/          TtsEngine, listenOnce (SpeechRecognizer), ClipPlayer (ExoPlayer)
└── ui/             learn, lesson, read, play, clips, tutor, profile, components, theme
```

Ketma-ketlik qoidasi: dars `i` faqat dars `i-1` tugallangandan keyin ochiladi
(`CourseRepository.unlockedKeys`).

## Ishga tushirish

Talablar: **JDK 17+**, Android SDK 35 (Android Studio Ladybug yoki yangiroq).

```bash
cd linguapath-android
# local.properties ichida sdk.dir ni o'zingizning SDK yo'lingizga moslang
./gradlew :app:assembleDebug          # debug APK
./gradlew :app:testDebugUnitTest      # unit-testlar (domen + kontent validatsiyasi)
```

Release APK uchun imzo kaliti kerak. Kalitni repozitoriyga qo'shmang.

## AI o'qituvchini yoqish

1. Anthropic konsolidan API kalit oling.
2. Ilovada **Profil → Anthropic API kaliti** maydoniga kiriting va saqlang.
3. Kalit Android Keystore bilan shifrlanadi. So'rovlar qurilmadan to'g'ridan-to'g'ri
   `api.anthropic.com` ga boradi. Ilova o'z serveringizga hech narsa yubormaydi.

Model nomi `data/settings/AppSettings.kt` faylidagi `DEFAULT_TUTOR_MODEL` konstantasida turadi.

## Parchalar (kino/multfilm) qanday ishlaydi

1. **Parchalar** bo'limiga kiring va **Subtitr (.srt) va media import qilish** tugmasini bosing.
2. Avval `.srt` faylni, so'ng o'zingizning video yoki audio faylingizni tanlang.
3. Ilova subtitr qatorlarini vaqtlari bilan o'qiydi va har bir qatorni klip sifatida saqlaydi.
4. Klipni tanlab, segmentni tinglang, gapirib ko'ring va aytilgan gap bilan solishtiring.

Import faqat fayl manzillarini saqlaydi. Media fayl qurilmangizda qoladi.

## Kontentni kengaytirish

Har bir til `app/src/main/assets/courses/<til>/` papkasida joylashadi:

```
meta.json        language, displayName, locale (masalan en-US)
a1.json … c2.json  Har bir daraja: cefr, title, units[ lessons[ exercises[] ] ]
stories.json     O'qish matnlari: id, cefr, title, text, glossary, questions[]
```

Mashq turlari (`type` maydoni):

| type | Maydonlar |
|---|---|
| `choice` | instruction, prompt, options, answer (indeks) |
| `fill` | instruction, sentence (`___` bilan), options, answer |
| `translate` | instruction, prompt, accepted[] |
| `listen` | instruction, audio, accepted[] |
| `speak` | instruction, target, translation |
| `reorder` | instruction, words[], answer (so'zlar javobni aniq hosil qilishi shart) |
| `match` | instruction, pairs[{left, right}] (chap va o'ng qiymatlar takrorlanmasin) |

`CourseContentTest` barcha fayllarni build vaqtida tekshiradi: indekslar, takrorlanuvchi juftliklar,
so'zlar tartibi va dars ID lari. Xato bo'lsa testlar qizaradi.

## Ma'lum cheklovlar

- Ovozni tanish va matnni o'qish Android qurilmasidagi xizmatlarga bog'liq. Qurilmada
  ular bo'lmasa, gapirish mashqlari matnli javobga o'tadi.
- Hozir kontent ingliz, nemis va rus tillarida (`courses/en`, `courses/de`, `courses/ru`), har bir
  darajada 2 ta unit. Yangi til qo'shish uchun papka yarating va `courseLanguages` ro'yxatiga qo'shing
  (`Locales.kt`); `localeFor` va `languageNameFor` ga ham yozuv kerak, aks holda testlar xato beradi.
  Keyingi bosqichda kontentni ko'paytirish va UI tarjimalarini (uz/ru) to'ldirish kerak. Mashq ko'rsatmalari ingliz tilida.
- Ilova ishga tushirilgan emulyatorda sinovdan o'tkazilmagan. Build va unit-testlar muvaffaqiyatli.
