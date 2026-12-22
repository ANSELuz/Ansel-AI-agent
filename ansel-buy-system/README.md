# Ansel BUY SYSTEM

Do'kon uchun sotuv dasturi: sotuv, ombor, mijozlar bazasi, qarzlar, kassa va kunlik hisobot. Dastur bitta fayldan iborat: `Ansel-BUY-SYSTEM.html`. Internet, server va o'rnatish kerak emas.

## Ishga tushirish

1. `Ansel-BUY-SYSTEM.html` faylini kompyuterga saqlang (masalan, ish stoliga).
2. Uni Google Chrome yoki Microsoft Edge'da oching.
3. **Ishni boshlash**ni bosing. Avval ko'rib chiqmoqchi bo'lsangiz, **Avval namuna bilan ko'rish**ni tanlang.

Har doim **bitta kompyuterda, bitta brauzerda** oching. Ma'lumot shu brauzerda turadi, boshqa brauzerda dastur bo'sh ochiladi. Maxfiy (incognito) oynada ochmang.

## Birinchi kun

Bosh sahifadagi "Ishni boshlash" ro'yxati bo'yicha:

1. Do'kon nomi va telefonini yozing (chekda chiqadi).
2. Kassada hozir turgan pulni kiriting.
3. Tovarlarni qo'shing: nomi, kelish narxi, sotuv narxi, nechta borligi. Ko'p tovar kiritayotganda "Saqlab, yana qo'shish" tugmasi qulay.
4. Daftardagi eski qarzlarni ko'chiring: kim, nima olgan, qancha qarzi bor.

## Har kuni

| Nima qilasiz | Qayerda |
| --- | --- |
| Tovar sotish (naqd, karta, o'tkazma, qarzga yoki aralash) | Sotuv |
| Yangi kelgan tovarni kirim qilish, singan tovarni chiqim qilish, sanash | Tovarlar |
| Kim qancha qarzdorligi va qarzga nima berilgani, qarz to'lovini olish, muddatni surish | Qarzlar |
| Xarajat yozish, kassaga pul qo'shish yoki olish | Kassa |
| Mijoz tovarni qaytarsa yoki sotuv xato urilgan bo'lsa | Sotuv → Sotuvlar tarixi → sotuvni oching |
| Kunlik savdo, foyda va umumiy kassa | Hisobot |

**Kun oxirida** Hisobot → **Kunni yopish**: kassadagi naqd pulni sanab yozasiz, dastur kam yoki ortiq chiqqanini ko'rsatadi, hisobotni tayyorlaydi va zaxira faylini saqlaydi. Hisobotni chop etish yoki Telegramga nusxa olish mumkin.

Yozuvlar o'chirilmaydi, faqat bekor qilinadi. Shuning uchun kim nima yozgani tarixda doim ko'rinib turadi.

Shtrix-kod skaneri (USB) ulansa, Sotuv bo'limida o'zi ishlaydi. Tez tugmalar: `F2` yangi sotuv, `F4` to'lovga o'tish. Chek 58 va 80 mm printerga mo'ljallangan, eni Sozlamalarda tanlanadi.

## Zaxira

Hamma ma'lumot shu kompyuterdagi brauzerda. Kompyuter buzilsa yoki brauzer tozalansa, uni faqat zaxira fayldan qaytarib bo'ladi.

- Kun yopilganda zaxira o'zi "Yuklanmalar" (Downloads) papkasiga saqlanadi. Istalgan payt chap pastdagi **Zaxira olish** bilan ham olinadi.
- Zaxira faylini fleshkaga yoki Telegramga (o'zingizga) ham tashlab qo'ying.
- Tiklash: Sozlamalar → **Zaxiradan tiklash**. Boshqa kompyuterga ko'chirish ham shu yo'l bilan.

## Hozircha yo'q

- Bir nechta kompyuter yoki telefondan birga ishlash: bu server ulanganda bo'ladi.
- Xodimlar uchun alohida kirish (parol).
- Dollar: hamma hisob so'mda.

---

## Dasturchi uchun

Tashqi kutubxona yo'q. `src/` dagi fayllar bitta HTML ga yig'iladi:

```sh
node build.js                  # Ansel-BUY-SYSTEM.html ni yangilaydi
node --test test/*.test.js     # testlar (Playwright bo'lsa, brauzer sinovi ham)
```

| Fayl | Vazifasi |
| --- | --- |
| `src/core.js` | Hisob-kitob: sotuv, ombor, kassa, qarz, hisobot. Ekran va xotiradan mustaqil |
| `src/store.js` | Ma'lumot qayerda turishi (hozir IndexedDB) |
| `src/app.js`, `src/ui.js`, `src/pages/` | Ekranlar |
| `src/print.js` | Chek va hisobotni chop etish |
| `src/demo.js` | Namuna ma'lumot |

Ombor, kassa va qarz harakatlari faqat qo'shiladi, tahrirlanmaydi. Xato yozuv teskari yozuv (`reversalOf`) bilan bekor qilinadi, qoldiqlar harakatlar yig'indisidan chiqadi. Pul butun so'mda saqlanadi.

**Server ulash.** Dastur ma'lumot bilan faqat `Store` dagi to'rtta funksiya orqali ishlaydi: `load`, `commit`, `replaceAll`, `changedElsewhere`. Shularning server varianti yoziladi, qolgan kodga tegilmaydi. Bu ishda hal qilinadigan narsalar: xodimlar uchun kirish, bir vaqtda ikki joydan sotilganda qoldiq va chek raqamini serverda tekshirish, hozirgi bazani zaxira fayldan serverga ko'chirish.
