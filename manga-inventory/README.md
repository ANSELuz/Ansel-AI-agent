# Manga ombori

Manga do'koni uchun ombor hisobi dasturi. Ikkita sklad bor (`1-sklad`, `2-sklad`).
Har bir skladda to'rtburchak **qatorlar** bo'ladi, har bir qatorda **tovarlar** (manga jildlari) saqlanadi.
Dastur onlayn ishlaydi: bir necha kishi bir vaqtda foydalanishi mumkin, o'zgarishlar hammaga ko'rinadi.

## Imkoniyatlar

- **Skladlar** — bosh sahifada ikkala skladning qisqacha holati (qatorlar soni, jami dona, tugagan tovarlar).
- **Qatorlar** — skladga kirganda yangi qator qo'shish, qator nomini o'zgartirish, qatorni o'chirish.
  Qator kartochkasida jami dona va ichidagi tovarlar ko'rinadi.
- **Tovarlar** — qatorni ochib, tovar qo'shish (nomi + miqdor), **+ Kirim** / **− Chiqim** tugmalari bilan miqdorni o'zgartirish,
  tovarni o'chirish. Omborda yetmasa, chiqim qilinmaydi.
  Bir qatorga bir xil nomli tovar ikkinchi marta qo'shilsa, yangi yozuv emas, miqdor qo'shiladi.
- **Tugagan tovarlar** — miqdori 0 bo'lgan tovar o'chirilmaydi, qizil rang bilan "tugagan" deb ko'rsatiladi.
- **Qidiruv** — skladga kirgach, tovar nomini yozing. Natijada tovarning **jami qoldig'i** va qaysi qatorlarda turgani ko'rinadi;
  qatorni bosib, o'sha tovarga o'tish mumkin.
- **Onlayn sinxron** — sahifa har 7 soniyada yangilanadi. Boshqa odam o'zgartirgan ma'lumot ham ko'rinadi.

## Ishga tushirish

Talab: **Node.js 22.13 yoki yangiroq**. Tashqi kutubxona o'rnatish shart emas.

```bash
cd manga-inventory
npm start
```

Brauzerda oching: http://localhost:3000

Lokal tarmoqdagi boshqa qurilmadan (telefon, boshqa kompyuter) kirish uchun server kompyuterining IP manzilidan foydalaning:
`http://192.168.x.x:3000`.

## Internetga joylash va parol

Dastur hammaga onlayn ishlashi uchun Node.js ishlaydigan serverga joylanadi (masalan, VPS yoki doimiy disk beradigan hosting).
Ma'lumotlar `data/inventory.db` faylida saqlanadi, shuning uchun hostingda **doimiy disk** bo'lishi shart
(yoki `DB_PATH` bilan doimiy papkani ko'rsating). Bepul tariflarda disk har qayta ishga tushirishda tozalanishi mumkin.

**Parol qo'yish majburiy.** Serverga `APP_PASSWORD` o'zgaruvchisini bering. Shunda hamma kirish uchun shu parolni kiritadi.
Parol bo'lmasa, dastur parolsiz ochiq bo'ladi (server logida ogohlantirish chiqadi).

Sozlamalar:

| O'zgaruvchi | Standart qiymat | Vazifasi |
| --- | --- | --- |
| `APP_PASSWORD` | bo'sh | Jamoa uchun umumiy kirish paroli (tavsiya etiladi) |
| `PORT` | `3000` | Server porti |
| `HOST` | `0.0.0.0` | Qaysi manzilda tinglashi |
| `DB_PATH` | `data/inventory.db` | Ma'lumotlar bazasi fayli |
| `COOKIE_SECURE` | bo'sh | `1` qilsangiz, sessiya cookie faqat HTTPS orqali yuboriladi |

Misol: `APP_PASSWORD=kuchli-parol-2026 DB_PATH=/data/inventory.db npm start`

Eslatma: server qayta ishga tushsa, hamma qayta kirishi kerak bo'ladi. Parolni o'zgartirish uchun `APP_PASSWORD` ni yangilab, serverni qayta ishga tushiring.

## Telefonga o'rnatish

Dastur App Store yoki Play Store'ga kiritilmagan. Uni brauzerdan telefon ekraniga qo'shasiz (u ilova kabi ochiladi):

- **Android (Chrome):** saytni oching, menyu (⋮) → **"Ilovani o'rnatish"** yoki **"Bosh ekranga qo'shish"**.
- **iPhone (Safari):** saytni oching, **Ulashish** (□↑) tugmasi → **"Bosh ekranga qo'shish"**.

Dastur HTTPS orqali ochilishi kerak (hosting shunday beradi). Lokal tarmoqda HTTP ishlaydi, lekin o'rnatish uchun odatda HTTPS talab qilinadi.

Xodimlar uchun: havolani bering va parolni ayting. Har bir xodim o'z telefonida bir marta o'rnatadi.

## Muhim eslatmalar

- Parol bitta umumiy parol. Har bir xodim alohida login emas. Kim nima o'zgartirganini hozircha kuzatmaydi.
- **Zaxira nusxa.** `data/inventory.db` faylini muntazam nusxalab turing.
- Git'ga `data/` papkasi kiritilmaydi (`.gitignore`da yozilgan).

## Fayllar

```
manga-inventory/
├── server.js        # API, kirish (parol) va SQLite bazasi
├── package.json
├── public/
│   ├── index.html   # sahifa tuzilishi
│   ├── style.css    # ko'rinish
│   ├── app.js       # interfeys mantiqi
│   ├── login.html   # kirish sahifasi
│   ├── manifest.webmanifest, sw.js, icons/   # telefonga o'rnatish (PWA)
└── data/            # ma'lumotlar bazasi (avtomatik yaratiladi)
```
