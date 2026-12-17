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

## Internetga joylash

Dasturni hammaga onlayn ko'rsatish uchun Node.js ishlaydigan istalgan hostingga joylang (masalan, VPS, Render, Railway).
Muhim: ma'lumotlar `data/inventory.db` faylida saqlanadi, shuning uchun hosting **doimiy disk** (persistent storage) bera olishi kerak.
Yoki `DB_PATH` o'zgaruvchisi bilan bazaning joyini boshqa, doimiy papkaga ko'rsating.

Sozlamalar (ixtiyoriy):

| O'zgaruvchi | Standart qiymat | Vazifasi |
| --- | --- | --- |
| `PORT` | `3000` | Server porti |
| `HOST` | `0.0.0.0` | Qaysi manzilda tinglashi |
| `DB_PATH` | `data/inventory.db` | Ma'lumotlar bazasi fayli |

## Muhim eslatmalar

- **Kirish paroli yo'q.** Havola kimga ochiq bo'lsa, o'sha odam ma'lumotni o'zgartira oladi.
  Internetga joylaganda havolani faqat ishonchli odamlarga bering yoki keyinroq login qo'shamiz.
- **Zaxira nusxa.** `data/inventory.db` faylini muntazam nusxalab turing (server ishlayotganda ham nusxa olish mumkin, lekin server to'xtatilgan holda aniqroq).
- Git'ga `data/` papkasi kiritilmaydi (`.gitignore`da yozilgan).

## Fayllar

```
manga-inventory/
├── server.js        # API va server (SQLite bazasi bilan)
├── package.json
├── public/
│   ├── index.html   # sahifa tuzilishi
│   ├── style.css    # ko'rinish
│   └── app.js       # interfeys mantiqi
└── data/            # ma'lumotlar bazasi (avtomatik yaratiladi)
```
