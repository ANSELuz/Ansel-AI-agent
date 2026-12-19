# Shoter Game

Android uchun 3D jang (FPS) o'yini. Call of Duty uslubidagi boshqaruv va jang mexanikasi:
o'q uzish, qayta o'qlash, zoom (nishon), boshsiga zarba (headshot), dorixona, respawn.

- **Rejimlar:** "Oddiy o'yin" (reytingsiz) va "Reytingli o'yin" (RP, 7 ta daraja: Bronza → Afsona).
- **Qurollar (6 ta):** AK-47, Vektor SMG, Pompa Shotgun, Barrett snayper, M9 pistolet, pichoq.
- **Xaritalar (2 ta):** "Shahar" (binolar, ko'chalar) va "Cho'l" (qum, konteynerlar, toshlar).
- **Botlar:** 5 ta-5 ta jamoaviy jang. Botlar devor orqasidagi dushmanni ko'rmaydi, A* yo'l
  bilan devor atrofidan aylanadi, reaksiya vaqtiga ega, qurolni masofaga qarab tanlaydi,
  kam jonda dorixonaga boradi va jamoadoshlariga dushman joyini aytadi.
  Mahorat darajasi reytingingizga qarab oshadi.
- **Grafika:** Three.js (WebGL), soyalar, PBR materiallar, muhit aksi, tumanlik, ACES rang
  xaritalash. Uch sifat darajasi: "Past", "O'rta", "Yuqori".
- **Android:** WebView ichida ishlaydi, internet talab qilinmaydi, Android 7.0 (API 24) va yuqori.

## Tez ishga tushirish

### 1. Tayyor APK
`android/app/build/outputs/apk/debug/app-debug.apk` faylini telefonga ko'chirib o'rnating.
Sozlamalarda "Noma'lum manbalardan o'rnatish"ga ruxsat bering.

### 2. Kompyuterda brauzerda
`www/index.html` faylini Chrome'da oching (WebGL kerak).

## Boshqaruv

**Android (sensorli ekran, gorizontal rejim):**
- Chap tomon: harakat joystick'i (qo'ygan joyda halqa paydo bo'ladi)
- O'ng tomon: ekranni suring — qarash
- OTISH — o'q uzish (ushlab turing) · ZOOM — nishon (yoqish/o'chirish)
- SAKRA — sakrash · O'QLASH — qayta o'qlash · QUROL — keyingi qurol · II — pauza
- Telefondagi "Orqaga" tugmasi — pauza / menyuga qaytish

**Kompyuter:**
- W A S D — harakat, Shift — yugurish, Probel — sakrash
- Sichqoncha — qarash, chap tugma — otish, o'ng tugma — nishon
- R — o'qlash, 1–6 — qurol tanlash, Q — keyingi qurol, Tab — natijalar, Esc — pauza

## Loyihani yig'ish

Talab: Node.js 18+, JDK 17+, Android SDK (platform 35, build-tools 35.0.0), Gradle 8+.

```bash
cd shoter-game
npm install            # three.js va esbuild
npm run build          # src/ -> www/game.js (minifikatsiya)

cd android
ANDROID_HOME=/path/to/android-sdk gradle assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

`copyWeb` vazifasi `www/` papkasini APK ichidagi `assets/www/` ga avtomatik nusxalaydi.

## Loyiha tuzilishi

```
shoter-game/
├── src/                    O'yin kodi (ES modullar)
│   ├── main.js             Kirish nuqtasi, asosiy sikl, menyu oqimi
│   ├── match.js            O'yin qoidalari: jang, zarar, o'lim, respawn, g'alaba
│   ├── bot.js              Botlar AI: ko'rish, reaksiya, nishon, strafe, yo'l, jamoa
│   ├── nav.js              Navigatsiya panjarasi va A* yo'l qidiruvi
│   ├── physics.js          AABB to'qnashuv, nur (ray) kesishish, o'q sepilishi
│   ├── maps.js             "Shahar" va "Cho'l" xaritalari, sahna qurish
│   ├── models.js           Botlar va jangchilar 3D modeli
│   ├── weapons.js          Qurol ko'rinishi (viewmodel), o'q izlari, effektlar
│   ├── config.js           Qurollar, reyting darajalari, rejimlar, sifat sozlamalari
│   ├── input.js            Klaviatura, sichqoncha va sensorli boshqaruv
│   ├── ui.js               HUD va menyular
│   ├── audio.js            Protsedural ovoz effektlari (WebAudio)
│   ├── storage.js          Profil: reyting, statistika, sozlamalar (localStorage)
│   ├── assets.js           PBR teksturalar (asfalt, g'isht, beton, qum, tosh...), osmon muhiti, Xbot modeli
│   ├── assets/             Teksturalar (512px JPG) va Xbot.glb — APK ichiga kiritiladi (internetsiz)
│   ├── showcase.js         Menyu foni: 3D jamoalar sahnasi, uchqunlar, aylanuvchi kamera
│   └── textures.js         Osmon gradienti (sahna foni)
├── tools/
│   └── fetch-assets.sh     Teksturalarni yuklab, 512px ga kichraytiradi (ImageMagick kerak)
├── www/                    Veb-o'yin fayllari (index.html, style.css, game.js)
└── android/                Android (Gradle) loyihasi, MainActivity (WebView)
```

## Keyingi bosqich: onlayn o'yin (dunyo bo'ylab)

Hozirgi versiya oflayn, botlarga qarshi ishlaydi. Dunyo bo'ylab o'ynash uchun quyidagilar kerak:

1. **Server:** WebSocket server (Node.js + `ws`) — o'yinchi holatini sinxronlash, xonalar.
2. **Hisob:** ro'yxatdan o'tish/kirish, reyting serverda saqlanadi (hozir faqat telefonda).
3. **Matchmaking:** o'xshash reytingli o'yinchilarni bir xonaga yig'ish.
4. **Xavfsizlik:** zarar va otishni serverda tekshirish (cheat'ga qarshi).
5. **Tarqatish:** Google Play'ga yuklash (release APK/AAB, imzo kaliti).

## Ma'lum cheklovlar

- Hozircha faqat bitta o'yinchi (siz) + botlar. Onlayn rejim yo'q.
- Xaritalar kvadrat-blok ko'rinishida (sodda geometriya) — yanada batafsil modellar keyinroq qo'shilishi mumkin.
- Yuqori sifat ("Yuqori") kuchli qurilmalar uchun; eski telefonlarda "O'rta" yoki "Past" tanlang.
- Ovoz effektlari protsedural (fayllarsiz) — oddiyroq, lekin yengil.
