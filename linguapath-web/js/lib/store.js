// Local progress store (localStorage). Mirrors the Android Room and DataStore data.
import { review } from './sm2.js';
import { Rewards } from './grading.js';

const KEY = 'linguapath.v1';

function defaults() {
  return {
    settings: {
      language: 'en',
      targetCefr: 'A1',
      dailyGoalMinutes: 10,
      speechRate: 0.9,
      tutorModel: '',
      apiKey: '',
    },
    progress: {}, // lessonKey -> { language, stars, accuracy, completedAt }
    stats: {}, // epochDay -> { xp, minutes, lessons }
    gems: 0,
    cards: [], // vocabulary cards for spaced repetition
    clips: [], // imported subtitle lines
  };
}

function load() {
  const base = defaults();
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return base;
    const saved = JSON.parse(raw);
    return {
      ...base,
      ...saved,
      settings: { ...base.settings, ...(saved.settings ?? {}) },
    };
  } catch {
    return base;
  }
}

let state = load();

function persist() {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(state));
  } catch (error) {
    console.warn('Progress could not be saved', error);
  }
}

function newId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/** Epoch day for the local calendar date, so streaks follow the learner's day. */
export function todayEpochDay(date = new Date()) {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
}

// ---- settings -------------------------------------------------------------

export function getSettings() {
  return { ...state.settings };
}

export function updateSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  persist();
  return getSettings();
}

// ---- lesson progress and rewards -----------------------------------------

export function completedKeys(language) {
  return new Set(Object.keys(state.progress).filter((key) => key.startsWith(`${language}/`)));
}

export function lessonProgress(key) {
  return state.progress[key] ?? null;
}

/** Saves a finished lesson, keeping the best result, and returns the rewards. */
export function recordLesson(language, lessonKey, { correct, total, minutes }, today = todayEpochDay()) {
  const stars = Rewards.stars(correct, total);
  const accuracy = Rewards.accuracyPercent(correct, total);
  const xp = Rewards.xp(correct, total);
  const gems = Rewards.gems(stars);

  const previous = state.progress[lessonKey];
  state.progress[lessonKey] = {
    language,
    stars: Math.max(stars, previous?.stars ?? 0),
    accuracy: Math.max(accuracy, previous?.accuracy ?? 0),
    completedAt: Date.now(),
  };

  const day = state.stats[today] ?? { xp: 0, minutes: 0, lessons: 0 };
  state.stats[today] = { xp: day.xp + xp, minutes: day.minutes + minutes, lessons: day.lessons + 1 };
  state.gems += gems;
  persist();
  return { stars, accuracy, xp, gems };
}

export function todayStats(today = todayEpochDay()) {
  return state.stats[today] ?? { xp: 0, minutes: 0, lessons: 0 };
}

export function totalXp() {
  return Object.values(state.stats).reduce((sum, day) => sum + day.xp, 0);
}

export function totalGems() {
  return state.gems;
}

/** Consecutive days with XP, counting today or yesterday as the head of the streak. */
export function streakDays(today = todayEpochDay()) {
  const days = new Set(
    Object.entries(state.stats)
      .filter(([, day]) => day.xp > 0)
      .map(([epochDay]) => Number(epochDay)),
  );
  let cursor = days.has(today) ? today : today - 1;
  let count = 0;
  while (days.has(cursor)) {
    count++;
    cursor--;
  }
  return count;
}

// ---- vocabulary cards ----------------------------------------------------

/** Adds [front, back] pairs as cards, skipping duplicates for the same language. */
export function addVocabulary(language, pairs, today = todayEpochDay()) {
  for (const [front, back] of pairs) {
    const cleanFront = String(front ?? '').trim();
    const cleanBack = String(back ?? '').trim();
    if (!cleanFront || !cleanBack) continue;
    if (state.cards.some((card) => card.language === language && card.front === cleanFront)) continue;
    state.cards.push({
      id: newId(),
      language,
      front: cleanFront,
      back: cleanBack,
      ease: 2.5,
      intervalDays: 0,
      repetitions: 0,
      dueDay: today,
    });
  }
  persist();
}

export function dueCards(language, limit = 20, today = todayEpochDay()) {
  return state.cards
    .filter((card) => card.language === language && card.dueDay <= today)
    .sort((a, b) => a.dueDay - b.dueDay)
    .slice(0, limit);
}

export function reviewCard(id, grade, today = todayEpochDay()) {
  const card = state.cards.find((item) => item.id === id);
  if (!card) return null;
  Object.assign(card, review(card, grade, today));
  persist();
  return card;
}

// ---- imported clips ------------------------------------------------------

/** Replaces any earlier import from the same source, like the Android app. */
export function addClips(language, sourceTitle, cues) {
  state.clips = state.clips.filter((clip) => !(clip.language === language && clip.sourceTitle === sourceTitle));
  for (const cue of cues) {
    state.clips.push({
      id: newId(),
      language,
      sourceTitle,
      text: cue.text,
      startMs: cue.startMs,
      endMs: cue.endMs,
    });
  }
  persist();
  return cues.length;
}

export function listClips(language) {
  return state.clips.filter((clip) => clip.language === language);
}
