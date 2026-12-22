# Ansel Buy System

Do'kon uchun sotuv dasturi: sotuv, ombor, mijozlar bazasi, qarzlar, kassa va hisobotlar. Dastur bitta fayldan iborat: `Ansel-Buy-System.html`. Internet, server va o'rnatish kerak emas.

## Ishga tushirish

1. `Ansel-Buy-System.html` faylini kompyuterga saqlang (masalan, ish stoliga).
2. Uni Google Chrome yoki Microsoft Edge'da oching.
3. **Ishni boshlash**ni bosing. Avval ko'rib chiqmoqchi bo'lsangiz, **Avval namuna bilan ko'rish**ni tanlang.

Har doim **bitta kompyuterda, bitta brauzerda** oching. Ma'lumot shu brauzerda turadi, boshqa brauzerda dastur bo'sh ochiladi. Maxfiy (incognito) oynada ochmang.

## Birinchi kun

Bosh sahifadagi "Ishni boshlash" ro'yxati bo'yicha:

1. Do'kon nomi va telefonini yozing (chekda chiqadi).
2. Kassada hozir turgan pulni kiriting.
3. Tovarlarni qo'shing: nomi, kelish narxi, sotuv narxi, nechta borligi, rasmi. Ro'yxat Excel'da bo'lsa, faylni yuklang yoki jadvaldan nusxalab qo'ying.
4. Daftardagi eski qarzlarni ko'chiring: kim, nima olgan, qancha qarzi bor.
5. Do'konda bir necha kishi ishlasa, ularni Sozlamalar → **Xodimlar**ga qo'shing. Hozir kim ishlayotgani chap pastda tanlanadi, savdo shu odam nomiga yoziladi.

## Har kuni

| Nima qilasiz | Qayerda |
| --- | --- |
| Tovar sotish: naqd, karta, o'tkazma, qarzga yoki aralash | Sotuv |
| Eski sotuvni topish, mijoz qaytargan tovarni qabul qilish, chekni qayta chiqarish | Tranzaksiyalar |
| Do'konda nima va qancha borligi, narxlar, narx yorlig'i chiqarish | Tovarlar → Katalog |
| Yangi kelgan tovarni omborga qo'shish | Tovarlar → Kirim |
| Tovarni sanab, dasturdagi son bilan solishtirish | Tovarlar → Inventarizatsiya |
| Ko'p tovar narxini birdaniga o'zgartirish | Tovarlar → Qayta baholash |
| Singan, yo'qolgan yoki qaytarib yuborilgan tovar | Tovarlar → Hisobdan chiqarish |
| Kimdan tovar olamiz va kimga qancha qarzimiz bor | Tovarlar → Yetkazib beruvchilar |
| Mijozlar bazasi, chegirmali guruhlar, tug'ilgan kunlar, eslatmalar | Mijozlar |
| Kim qancha qarzdor, qarzga nima berilgan, to'lov olish, muddatni surish | Qarzlar |
| Xarajat yozish, kassaga pul qo'shish yoki olish | Kassa |
| Kunlik savdo, foyda, umumiy kassa | Hisobotlar → Kunlik hisobot |
| Qaysi tovar yaxshi sotilyapti, qaysi biri turib qolgan, xodimlar savdosi, oylik foyda | Hisobotlar |

**Kun oxirida** Hisobotlar → Kunlik hisobot → **Kunni yopish**: kassadagi naqd pulni sanab yozasiz, dastur kam yoki ortiq chiqqanini ko'rsatadi, hisobotni tayyorlaydi va zaxira faylini saqlaydi. Hisobotni chop etish yoki Telegramga nusxa olish mumkin.

Pul va tovar yozuvlari o'chirilmaydi, faqat bekor qilinadi. Shuning uchun nima yozilgani tarixda doim ko'rinib turadi.

**Skaner va printer.** USB shtrix-kod skaneri ulansa, sotuvda, kirimda va sanashda o'zi ishlaydi. Shtrix-kodi yo'q tovarga dastur kod beradi va yorlig'ini chiqaradi (58×40, 58×30, 43×25, 30×20 mm yoki A4 qog'oz). Chek 58 va 80 mm printerga mo'ljallangan. Chekdagi kod skaner bilan o'qilsa, o'sha sotuv ochiladi.

**Tez tugmalar.** `F2` yangi sotuv, `F4` to'lovga o'tish.

## Zaxira

Hamma ma'lumot shu kompyuterdagi brauzerda. Kompyuter buzilsa yoki brauzer tozalansa, uni faqat zaxira fayldan qaytarib bo'ladi.

- Kun yopilganda zaxira o'zi "Yuklanmalar" (Downloads) papkasiga saqlanadi. Istalgan payt chap pastdagi **Zaxira olish** bilan ham olinadi.
- Zaxira faylini fleshkaga yoki Telegramga (o'zingizga) ham tashlab qo'ying.
- Tiklash: Sozlamalar → Zaxira nusxa → **Zaxiradan tiklash**. Boshqa kompyuterga ko'chirish ham shu yo'l bilan.

## Server ulanganda bo'ladi

- Bir nechta kompyuter yoki telefondan birga ishlash, uydan turib ko'rish.
- Bir nechta do'kon va ular orasida tovar ko'chirish.
- Hisobotning Telegramga o'zi borishi, mijozlarga SMS.
- Har bir xodim uchun alohida parol va ruxsat. Hozir xodim faqat ro'yxatdan tanlanadi.

Hamma hisob so'mda yuradi, dollar yo'q.

---

## Dasturchi uchun

Tashqi kutubxona yo'q. `src/` dagi fayllar bitta HTML ga yig'iladi:

```sh
node build.js                  # Ansel-Buy-System.html ni yangilaydi
node --test test/*.test.js     # testlar (Playwright bo'lsa, brauzer sinovlari ham)
```

| Fayl | Vazifasi |
| --- | --- |
| `src/core.js` | Hisob-kitob: sotuv, ombor, kassa, qarz, kunlik hisobot. Ekran va xotiradan mustaqil |
| `src/goods.js` | Tovar hujjatlari (kirim, sanash, qayta baholash, chiqim), yetkazib beruvchilar, Excel'dan yuklash |
| `src/stats.js` | Tahliliy hisobotlar: grafik, tovar, xodim, mijoz, pul oqimi, smenalar |
| `src/store.js` | Ma'lumot qayerda turishi (hozir IndexedDB) |
| `src/xlsx.js`, `src/code.js` | Excel fayli va shtrix-kod |
| `src/app.js`, `src/ui.js`, `src/pages/` | Ekranlar |
| `src/print.js` | Chek, yorliq, hujjat va hisobotni chop etish |
| `src/demo.js` | Namuna ma'lumot |

Ombor, kassa va qarz harakatlari faqat qo'shiladi, tahrirlanmaydi. Xato yozuv teskari yozuv (`reversalOf`) bilan bekor qilinadi, qoldiqlar harakatlar yig'indisidan chiqadi. Pul butun so'mda saqlanadi.

**Server ulash.** Dastur ma'lumot bilan faqat `Store` dagi to'rtta funksiya orqali ishlaydi: `load`, `commit`, `replaceAll`, `changedElsewhere`. Shularning server varianti yoziladi, qolgan kodga tegilmaydi. Bu ishda hal qilinadigan narsalar: xodimlar uchun kirish, bir vaqtda ikki joydan sotilganda qoldiq va chek raqamini serverda tekshirish, hozirgi bazani zaxira fayldan serverga ko'chirish.
