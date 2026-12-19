// Loads a course from the static courses/<language>/ folder.
import { buildCourse, CEFR_LEVELS } from './courses.js';

const cache = new Map();

async function fetchJson(path) {
  const response = await fetch(path);
  if (!response.ok) return null;
  return response.json();
}

/** Resolves to a course object; the result is cached for the page session. */
export function loadCourse(language) {
  if (!cache.has(language)) {
    const promise = (async () => {
      const base = `courses/${language}/`;
      const meta = await fetchJson(`${base}meta.json`);
      if (!meta) throw new Error(`Course "${language}" was not found`);
      const levels = (await Promise.all(
        CEFR_LEVELS.map((cefr) => fetchJson(`${base}${cefr.toLowerCase()}.json`)),
      )).filter(Boolean);
      const stories = (await fetchJson(`${base}stories.json`)) ?? [];
      return buildCourse({ meta, levels, stories });
    })();
    cache.set(language, promise);
    // A failed load must not stick around; the next visit retries.
    promise.catch(() => cache.delete(language));
  }
  return cache.get(language);
}
