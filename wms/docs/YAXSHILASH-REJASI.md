# ANSEL UZ ombor ilovasi: yaxshilash rejasi

Sana: 2026-12-20. Ilova: `wms/app` (veb-ilova, Android va iOS ilovalari shu manzildan ochiladi).

Bu hujjat uch narsani o‘z ichiga oladi: tezlik bo‘yicha qilingan va qilinadigan ishlar, dizayn bo‘yicha yo‘l xaritasi, va tasdiq kerak bo‘lgan ma’lumotlar bazasi o‘zgarishlari.

## 1. Tezlik: o‘lchov natijalari

Sharoit (`tests/e2e/perf-check.mjs`): 1 500 tovar, 12 joy, 18 000 qoldiq qatori, 300 ta rasm. Kompyuter ekrani 1280×860. Telefon: 390×844, 4G ga o‘xshash aloqa (100 ms kechikish, 1 MB/s yuklash). Har bir ekran birinchi marta ochilganda (va qayta ochilganda) o‘lchanadi. Natijalar bir necha marta o‘lchangan; bir xil kodda ham farq ±30% bo‘lishi mumkin.

| Ekran | Kompyuter oldin | Kompyuter hozir | Telefon oldin | Telefon hozir |
|---|---|---|---|---|
| Kirish → Qatorlar | 5,2 s (44 so‘rov, 19,7 MB) | 1,9 s (34 so‘rov, 8,2 MB) | 26,5 s | 10,5 s |
| Ostatka | 7,1 s (25 so‘rov, 8,2 MB) | 1,7 s (24 so‘rov, 7,6 MB) | 15,5 s | 9,6 s |
| Katalog | 5,3 s (27 so‘rov, 19,7 MB) | 1,6 s (24 so‘rov, 1,1 MB) | 26,8 s | 3,0 s |
| Tovar kartochkasi | 0,36 s | 0,35 s | 0,5 s | 0,6 s |
| Tarix | 5,5 s (26 so‘rov, 8,4 MB) | 0,7 s (2 so‘rov, 0,15 MB) | 15,0 s | 1,0 s |
| Haftalik hisobot | 4,8 s (26 so‘rov, 8,2 MB) | 0,3 s (2 so‘rov) | 13,8 s | 0,5 s |
| Server hajmi | 0,35 s | 0,35 s | 0,4 s | 0,4 s |
| Katalog (qayta ochilganda) | 4,7 s | 1,5 s | 25,3 s | 2,8 s |
| Qatorlar (qayta ochilganda) | 4,6 s | 1,7 s | 26,9 s | 9,5 s |
| Birinchi yuklash: JS va CSS | 801 KB | 502 KB | | |

Nima o‘zgardi (1-bosqich, kodda bajarilgan):

- Rasmlar faqat ko‘rinadigan joyda yuklanadi. Oldin 300 ta rasm (taxminan 11 MB) har bir ro‘yxatda o‘qilardi.
- Qoldiq qatorlari va joylar faqat «Qatorlar» va «Ostatka» ekranlarida o‘qiladi. Boshqa bo‘limlar (Tarix, Haftalik, AI, Zaxira) faqat skladlar va odamlar ro‘yxatini o‘qiydi.
- Tovar ro‘yxati bir daqiqa xotirada turadi; har bir yozuvdan keyin (va chiqishda) tozalanadi. Tovarni tahrirlash oldidan tovar qayta o‘qiladi, shuning uchun saqlash versiyasi doim joriy bo‘ladi.
- Katalogning jami hisobi faqat tovar va miqdorni o‘qiydi.
- Jadvallar 4 sahifadan parallel o‘qiladi.
- QR kutubxonalari (320 KB) faqat yorliq yoki kamera kerak bo‘lganda yuklanadi.
- Uzun ro‘yxatlar (qidiruv, Ostatka, «Hammasi») 400 qatorgacha chiziladi, qolgani haqida xabar chiqadi. CSV fayllar har doim to‘liq.

Sinov: UI to‘plami 86/86 o‘tdi; tarjima tekshiruvi 524 matn, hammasi tarjima qilingan.

## 2. Tezlik: keyingi bosqich (ma’lumotlar bazasi, tasdiq kerak)

Telefonda «Qatorlar» va «Ostatka» hali 9–10 soniya. Sabab: skladdagi barcha qoldiq qatorlari (18 000 ta) telefonga yuboriladi. Serverda so‘rovning o‘zi tez (18 000 qatorda 70–100 ms), asosiy vaqt ma’lumot yuborish va chizishda ketadi.

1. **Joylar bo‘yicha jamlama funksiyasi.** Yangi o‘qish funksiyasi (`stock_places`): har bir joy uchun tovar turlari soni, kam qolganlar, tugaganlar va jami miqdor. Natija bir necha qator bo‘ladi. «Qatorlar» ekrani 18 000 qator o‘rniga shu bilan chiziladi. Kutilgan natija: telefonda 2–3 soniya.
2. **Ostatka ro‘yxatini sahifalash.** Qidiruv va «faqat kam qolgan» filtri serverda bajariladi, ro‘yxat 100 talab olinadi. CSV eksport o‘zgarmaydi (to‘liq ro‘yxat).
3. **`v_stock` ko‘rinishidan oyna funksiyasini olib tashlash.** Ko‘rinish har bir qatorda `product_total_qty` (butun jadval bo‘yicha yig‘indi) hisoblaydi. Bu ustun ilovada ishlatilmaydi, faqat SQL testda (`tests/sql/10_security_and_posting.sql`, 385-qator). Lokal o‘lchov: 18 000 qatorli so‘rov 70–100 ms dan 46–50 ms ga tushdi. Ko‘rinishni qayta yaratish kerak (DROP VIEW, CREATE VIEW), ma’lumot o‘zgarmaydi.
4. **Rasmning kichik nusxasi (thumbnail).** Ro‘yxatda 38–190 KB o‘rniga taxminan 6 KB. Yangi ustun va mavjud rasmlar uchun bir martalik to‘ldirish kerak (ma’lumotga yozish).
5. **Keyinroq:** `i18n-ru.js` (46 KB) ni faqat rus tili tanlanganda yuklash; oflayn rejim (service worker), bu xavfli bo‘lgani uchun alohida sinovdan keyin.

Har bir DB o‘zgarishi avval lokal test bazada (SQL to‘plami va UI to‘plami) sinaladi, keyin jonli bazaga faqat aniq tasdiq bilan qo‘llanadi. Ilova o‘zgarishi DB o‘zgarishidan keyin chiqariladi, shunda eski bazada ekran buzilmaydi.

## 3. Dizayn

Dizayn variantlari sahifasi yaratildi (artifakt «ANSEL UZ — Ombor dizayni: 4 ta variant»). To‘rt variant bir xil ekranlarda ko‘rsatilgan: telefondagi «Qatorlar» va kompyuterdagi «Katalog».

1. Klassik ko‘k: hozirgi rang va joylashuv saqlanadi, kartalar yumaloqroq.
2. Tungi pro: zich jadval, mono raqamlar, kompyuterda ko‘proq qator.
3. Yumshoq shisha: gradient fon, shisha kartalar (eski telefonlarda sekinroq).
4. Minimal oq: oq fon, ingichka chiziqlar, rang faqat holat va bitta urg‘u uchun.

Tanlangan variant uch bosqichda qo‘llanadi: (1) ranglar, shrift va burchaklar (tokenlar); (2) kartalar, tugmalar, chiplar va pastki panel; (3) ekranlar. Har bosqichdan keyin UI to‘plami va ekran skrinshotlari tekshiriladi.

Telefonda hozirgi muammolar (skrinshotlardan): sarlavhadagi tugmalar siqilgan, «Operator» yozuvi bo‘linadi; bo‘limlar yorlig‘i ikki qatorga tushadi («Tarix» ikkinchi qatorda); KPI kartalar notekis (2+1); skaner tugmasi pastki panel o‘rtasida. Barcha variantlarda bu hal qilingan.

## 4. Qulaylik (UX)

- Telefon sarlavhasi: rol belgisi va tugmalar yig‘iladigan menyuda.
- Pastki panel: 5 ta bo‘lim, skaner markazda.
- Xato xabarlari: sabab va keyingi qadam bitta joyda ko‘rsatiladi.
- Matn 11 px dan kichik emas; holat faqat rang bilan emas, matn bilan ham ko‘rsatiladi.

## 5. Tasdiq kerak bo‘lgan ishlar

1. Jonli Supabase loyihasiga `stock_places` yangi funksiyasini qo‘shish (ma’lumot o‘zgarmaydi, faqat o‘qish).
2. `v_stock` ko‘rinishini oyna funksiyasisiz qayta yaratish (ma’lumot o‘zgarmaydi).
3. Rasm thumbnail ustunini qo‘shish va mavjud rasmlarni to‘ldirish (ma’lumotga yozish).
4. Dizayn variantini tanlash.

Har bir DB ishi uchun aniq SQL matni tasdiqdan oldin ko‘rsatiladi.
