// Ansel Buy System — sana, pul va miqdorni o'qish hamda yozish.
// Brauzerda ham, Node testlarida ham ishlaydi.

const Fmt = (() => {
  'use strict';

  const NBSP = '\u00a0'; // son bo'laklari qatordan qatorga uzilib ketmasin
  const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
  const WEEKDAYS = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];

  const pad = (n) => String(n).padStart(2, '0');
  const group = (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);

  // ---------- Pul va miqdor ----------

  // 1250000 -> "1 250 000"
  function money(value) {
    const n = Math.round(Number(value) || 0);
    return (n < 0 ? '−' : '') + group(String(Math.abs(n)));
  }
  const som = (value) => `${money(value)}${NBSP}so'm`;

  // Grafik uchun qisqa ko'rinish: 1250000 -> "1,3 mln"
  function short(value) {
    const n = Math.abs(value);
    const cut = (x) => String(Math.round(x * 10) / 10).replace('.', ',');
    if (n >= 1e9) return `${cut(value / 1e9)}${NBSP}mlrd`;
    if (n >= 1e6) return `${cut(value / 1e6)}${NBSP}mln`;
    if (n >= 1e3) return `${cut(value / 1e3)}${NBSP}ming`;
    return money(value);
  }

  // 1234.5 -> "1 234,5"
  function qty(value) {
    const [whole, part] = String(Math.abs(value)).split('.');
    return (value < 0 ? '−' : '') + group(whole) + (part ? `,${part}` : '');
  }

  // Yozilgan matndan butun so'm. Bo'sh bo'lsa null.
  function parseMoney(text) {
    const digits = String(text ?? '').replace(/\D/g, '');
    return digits ? Number(digits) : null;
  }

  // "2,5" va "2.5" bir xil. Son bo'lmasa null.
  function parseQty(text) {
    const clean = String(text ?? '').replace(/[\s\u00a0]/g, '').replace(',', '.');
    if (!/^\d*\.?\d*$/.test(clean) || !/\d/.test(clean)) return null;
    return Number(clean);
  }

  // ---------- Sana ----------

  // Mahalliy kun: "2026-12-22" (UTC emas, aks holda kechasi kun almashib ketadi)
  function dayKey(ts = Date.now()) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  const parts = (day) => day.split('-').map(Number);

  function addDays(day, n) {
    const [y, m, d] = parts(day);
    return dayKey(new Date(y, m - 1, d + n, 12).getTime());
  }

  // a dan b gacha necha kun (b keyin bo'lsa musbat)
  function daysBetween(a, b) {
    const utc = (day) => { const [y, m, d] = parts(day); return Date.UTC(y, m - 1, d); };
    return Math.round((utc(b) - utc(a)) / 86400000);
  }

  function isDay(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    return addDays(value, 0) === value;
  }

  const time = (ts) => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

  // "22.12.2026"
  const dateShort = (day) => { const [y, m, d] = parts(day); return `${pad(d)}.${pad(m)}.${y}`; };

  // "22-dekabr", boshqa yil bo'lsa "22-dekabr 2025"
  function dateLong(day, today = dayKey()) {
    const [y, m, d] = parts(day);
    return `${d}-${MONTHS[m - 1]}${y === parts(today)[0] ? '' : ` ${y}`}`;
  }

  // "22-dekabr 2026, seshanba"
  function dateFull(day) {
    const [y, m, d] = parts(day);
    return `${d}-${MONTHS[m - 1]} ${y}, ${weekday(day)}`;
  }

  // "bugun", "kecha" yoki sana
  function dateNear(day, today = dayKey()) {
    if (day === today) return 'bugun';
    if (day === addDays(today, -1)) return 'kecha';
    return dateLong(day, today);
  }

  const monthName = (month) => MONTHS[Number(month.split('-')[1]) - 1];
  const monthShort = (month) => monthName(month).replace(/^(\w{3})\w{2,}$/, '$1'); // "yan", "iyun", "iyul"
  const weekday = (day) => { const [y, m, d] = parts(day); return WEEKDAYS[new Date(y, m - 1, d, 12).getDay()]; };

  // ---------- Qidiruv ----------

  // "Oʻrta Stol" va "orta stol" bir xil topiladi.
  const key = (text) => String(text ?? '')
    .toLowerCase()
    .replace(/['’‘ʻʼ`´]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const phoneDigits = (text) => String(text ?? '').replace(/\D/g, '');

  return {
    NBSP, money, som, short, qty, parseMoney, parseQty,
    dayKey, addDays, daysBetween, isDay, time, dateShort, dateLong, dateFull, dateNear, monthName, monthShort, weekday,
    key, phoneDigits,
  };
})();

if (typeof module === 'object') module.exports = Fmt;
