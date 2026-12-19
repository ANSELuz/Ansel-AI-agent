// Learning path: units, zig-zag lesson nodes, stars and sequential unlocking.
import { t } from '../i18n.js';
import { loadCourse } from '../lib/loader.js';
import { learningPath, unlockedKeys, nextLesson } from '../lib/courses.js';
import {
  getSettings,
  completedKeys,
  lessonProgress,
  streakDays,
  totalXp,
  totalGems,
} from '../lib/store.js';
import { esc, go, toast, errorBox, loadingBox, starsHtml } from '../ui.js';

// Horizontal offsets that make the nodes zig-zag like the reference design.
const ZIGZAG = [0, -48, -72, -48, 0, 48, 72, 48];

export async function mountLearn(root) {
  const { language } = getSettings();
  loadingBox(root);
  let course;
  try {
    course = await loadCourse(language);
  } catch (error) {
    errorBox(root, error);
    return;
  }

  const path = learningPath(course);
  if (path.length === 0) {
    root.innerHTML = `<p class="empty">${esc(t('common_course_missing'))}</p>`;
    return;
  }

  const done = completedKeys(language);
  const unlocked = unlockedKeys(path, done);
  const next = nextLesson(path, done);
  const levelTitles = new Map(course.levels.map((level) => [level.cefr, level.title]));
  const levelTotals = new Map();
  const levelDone = new Map();
  for (const ref of path) {
    levelTotals.set(ref.cefr, (levelTotals.get(ref.cefr) ?? 0) + 1);
    if (done.has(ref.key)) levelDone.set(ref.cefr, (levelDone.get(ref.cefr) ?? 0) + 1);
  }

  let html = `
    <header class="page-head"><h1>${esc(course.displayName)}</h1></header>
    <section class="stats">
      <div class="stat"><span>🔥</span><b>${streakDays()}</b><small>${esc(t('stat_streak'))}</small></div>
      <div class="stat"><span>⭐</span><b>${totalXp()}</b><small>${esc(t('stat_xp'))}</small></div>
      <div class="stat"><span>💎</span><b>${totalGems()}</b><small>${esc(t('stat_gems'))}</small></div>
      <div class="stat"><span>🎯</span><b>${esc(next?.cefr ?? path[path.length - 1].cefr)}</b><small>${esc(t('stat_level'))}</small></div>
    </section>
    <section class="path">`;

  let currentLevel = null;
  let currentUnit = null;
  for (const ref of path) {
    if (ref.cefr !== currentLevel) {
      currentLevel = ref.cefr;
      currentUnit = null;
      html += `
        <div class="level-head">
          <span class="badge">${esc(ref.cefr)}</span>
          <h2>${esc(levelTitles.get(ref.cefr) ?? '')}</h2>
          <p class="muted">${esc(t('learn_level_progress', levelDone.get(ref.cefr) ?? 0, levelTotals.get(ref.cefr)))}</p>
        </div>`;
    }
    if (ref.unitId !== currentUnit) {
      currentUnit = ref.unitId;
      html += `<div class="unit-head"><h3>${esc(ref.unitTitle)}</h3></div>`;
    }

    const isDone = done.has(ref.key);
    const isOpen = unlocked.has(ref.key);
    const state = isDone ? 'done' : !isOpen ? 'locked' : next?.key === ref.key ? 'current' : 'open';
    const stars = lessonProgress(ref.key)?.stars ?? 0;
    html += `
      <div class="node-row" style="--x:${ZIGZAG[ref.globalIndex % ZIGZAG.length]}px">
        <button class="node ${state}" data-key="${esc(ref.key)}" data-locked="${!isOpen}"
          aria-label="${esc(ref.lesson.title)}">${isDone ? '✓' : ref.globalIndex + 1}</button>
        <span class="node-title">${esc(ref.lesson.title)}</span>
        <span class="stars">${starsHtml(stars)}</span>
      </div>`;
  }

  html += `</section>
    <div class="learn-footer">
      ${next
        ? `<button class="btn primary" data-go="#/lesson/${esc(next.key)}">${esc(t('learn_continue'))}</button>`
        : `<p class="done-banner">${esc(t('learn_course_done'))}</p>`}
    </div>`;

  root.innerHTML = html;
  root.onclick = (event) => {
    const node = event.target.closest('[data-key]');
    if (node) {
      if (node.dataset.locked === 'true') toast(t('learn_unit_locked'));
      else go(`#/lesson/${node.dataset.key}`);
      return;
    }
    const link = event.target.closest('[data-go]');
    if (link) go(link.dataset.go);
  };
}
