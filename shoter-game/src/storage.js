// O'yinchi profili: reyting, statistika, sozlamalar (localStorage)
import { QUALITY } from './config.js';

const KEY = 'shoter_profile_v1';

function defaults() {
  // Kuchli qurilma (8 yadro + 6 GB+ RAM) bo'lsa "Yuqori", aks holda "O'rta". Foydalanuvchi o'zgartirishi mumkin.
  const strong = (navigator.hardwareConcurrency || 4) >= 8 && (navigator.deviceMemory || 4) >= 6;
  return {
    rp: 0,
    wins: 0,
    losses: 0,
    draws: 0,
    matches: 0,
    kills: 0,
    deaths: 0,
    settings: {
      quality: strong ? 'high' : 'mid',
      sens: 1.0,
      sound: true,
    },
  };
}

export function loadProfile() {
  const d = defaults();
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return d;
    const saved = JSON.parse(raw);
    const merged = { ...d, ...saved, settings: { ...d.settings, ...(saved.settings || {}) } };
    if (!QUALITY[merged.settings.quality]) merged.settings.quality = d.settings.quality;
    return merged;
  } catch (e) {
    return d;
  }
}

export function saveProfile(p) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(p));
  } catch (e) {
    // xotira to'lgan bo'lsa ham o'yin ishlashda davom etadi
  }
}
