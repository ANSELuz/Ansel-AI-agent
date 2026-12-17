# ANSEL Skladi

ANSEL uchun ombor hisobi dasturi. Ikkita sklad bor (`1-sklad`, `2-sklad`; nomini o'zgartirish mumkin).
Har bir skladda to'rtburchak **qatorlar** bo'ladi, har bir qatorda **tovarlar** saqlanadi.
Dastur onlayn ishlaydi: bir necha xodim bir vaqtda foydalanadi, har bir o'zgarish hammaga ko'rinadi.

## Imkoniyatlar

- **Har bir xodim o'z logini va parolini bilan kiradi.** Administrator xodimlarni qo'shadi, parolini almashtiradi, kirishini yopadi.
- **Tarix — kim nima qildi.** Har bir sklad sahifasida pastda tarix bor: kim tovar qo'shdi, kim qancha chiqim qildi,
  qator yaratdi yoki o'chirdi, qoldiq qancha bo'ldi. Xodim bo'yicha filtr bor.
- **Skladlar** — bosh sahifada ikkala skladning qisqacha holati (qatorlar soni, jami dona, tugagan tovarlar).
- **Qatorlar** — skladga kirganda yangi qator qo'shish, qator nomini o'zgartirish, qatorni o'chirish.
  Qator kartochkasida jami dona va ichidagi tovarlar ko'rinadi.
- **Tovarlar** — qatorni ochib, tovar qo'shish (nomi + miqdor), **+ Kirim** / **− Chiqim** tugmalari bilan miqdorni o'zgartirish,
  tovarni o'chirish. Omborda yetmasa, chiqim qilinmaydi. Har bir tovarda "Oxirgi: ism · vaqt" ko'rinadi.
  Bir qatorga bir xil nomli tovar ikkinchi marta qo'shilsa, yangi yozuv emas, miqdor qo'shiladi.
- **Tugagan tovarlar** — miqdori 0 bo'lgan tovar o'chirilmaydi, "tugagan" deb ko'rsatiladi.
- **Qidiruv** — skladga kirgach, tovar nomini yozing. Natijada tovarning **jami qoldig'i** va qaysi qatorlarda turgani ko'rinadi.
- **Onlayn sinxron** — sahifa har 7 soniyada yangilanadi. Boshqa xodim o'zgartirgan ma'lumot ham ko'rinadi.

## Ishga tushirish

Talab: **Node.js 22.13 yoki yangiroq**. Tashqi kutubxona o'rnatish shart emas.

```bash
cd manga-inventory
ADMIN_PASSWORD=kuchli-parol npm start
```

Brauzerda oching: http://localhost:3000

Birinchi ishga tushirishda administrator hisobi yaratiladi: login `admin` (yoki `ADMIN_USERNAME`), parol `ADMIN_PASSWORD`.
`ADMIN_PASSWORD` berilmasa, server parolni o'zi yaratadi va uni server logiga chiqaradi — shu parol bilan kirib, darhol o'zgartiring.

Lokal tarmoqdagi boshqa qurilmadan (telefon, boshqa kompyuter) kirish uchun server kompyuterining IP manzilidan foydalaning:
`http://192.168.x.x:3000`.

## Xodimlarni qo'shish

1. Administrator sifatida kiring. Yuqoridagi menyudan **Foydalanuvchilar** bo'limini oching.
2. Login (lotin harf, raqam, `_ . -`), ism va kamida 6 belgili parolni kiriting, **Qo'shish** ni bosing.
3. Xodimga login va parolni ayting. Xodim o'zi **Mening hisobim** bo'limidan parolni o'zgartirishi mumkin.

Administrator xodim parolini almashtirishi, xodimni **admin** qilishi yoki kirishini yopishi (o'chirish emas, tarix saqlanadi) mumkin.
Kirishi yopilgan xodim darhol tizimdan chiqariladi. Eng kamida bitta faol administrator bo'lishi shart.

## Internetga joylash

Dastur hammaga onlayn ishlashi uchun Node.js ishlaydigan serverga joylanadi (masalan, VPS yoki doimiy disk beradigan hosting).
Ma'lumotlar `data/inventory.db` faylida saqlanadi, shuning uchun hostingda **doimiy disk** bo'lishi shart
(yoki `DB_PATH` bilan doimiy papkani ko'rsating). Bepul tariflarda disk qayta ishga tushganda tozalanishi mumkin.

Sozlamalar:

| O'zgaruvchi | Standart qiymat | Vazifasi |
| --- | --- | --- |
| `ADMIN_USERNAME` | `admin` | Birinchi administrator logini (faqat baza bo'sh bo'lganda ishlaydi) |
| `ADMIN_PASSWORD` | bo'sh | Birinchi administrator paroli (faqat baza bo'sh bo'lganda ishlaydi) |
| `PORT` | `3000` | Server porti |
| `HOST` | `0.0.0.0` | Qaysi manzilda tinglashi |
| `DB_PATH` | `data/inventory.db` | Ma'lumotlar bazasi fayli |
| `COOKIE_SECURE` | bo'sh | `1` qilsangiz, sessiya cookie faqat HTTPS orqali yuboriladi |

Eslatma: `ADMIN_PASSWORD` faqat birinchi ishga tushirishda ishlatiladi. Keyin parolni **Foydalanuvchilar** yoki **Mening hisobim** bo'limidan o'zgartiring.

Misol: `ADMIN_PASSWORD=kuchli-parol-2026 DB_PATH=/data/inventory.db COOKIE_SECURE=1 npm start`

Xavfsizlik: parollar xeshlanib saqlanadi. Bir IP manzildan bir login bo'yicha 15 daqiqada 5 marta noto'g'ri parol kiritilsa, urinishlar vaqtincha bloklanadi.

## Telefonga o'rnatish

Dastur App Store yoki Play Store'ga kiritilmagan. Uni brauzerdan telefon ekraniga qo'shasiz (u ilova kabi ochiladi):

- **Android (Chrome):** saytni oching, menyu (⋮) → **"Ilovani o'rnatish"** yoki **"Bosh ekranga qo'shish"**.
- **iPhone (Safari):** saytni oching, **Ulashish** (□↑) tugmasi → **"Bosh ekranga qo'shish"**.

Dastur HTTPS orqali ochilishi kerak (hosting shunday beradi). Har bir xodim o'z telefonida bir marta o'rnatadi va o'z loginiga kiradi.

## Muhim eslatmalar

- **Zaxira nusxa.** `data/inventory.db` faylini muntazam nusxalab turing. Tarix ham shu faylda.
- Git'ga `data/` papkasi kiritilmaydi (`.gitignore`da yozilgan).
- Tarix o'chirilmaydi: har bir o'zgarish yozuvi saqlanadi. Xodim o'chirilsa ham, uning yozuvlari qoladi.

## Fayllar

```
manga-inventory/
├── server.js        # API, kirish, foydalanuvchilar, tarix va SQLite bazasi
├── package.json
├── public/
│   ├── index.html   # sahifa tuzilishi (logotip, menyu, qator oynasi)
│   ├── style.css    # ko'rinish
│   ├── app.js       # interfeys mantiqi
│   ├── login.html   # kirish sahifasi
│   ├── logo.png     # ANSEL logotipi
│   ├── manifest.webmanifest, sw.js, icons/   # telefonga o'rnatish (PWA)
└── data/            # ma'lumotlar bazasi (avtomatik yaratiladi)
```
