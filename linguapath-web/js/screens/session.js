// Runs a sequence of exercises: lessons, AI practice and dictation all use this.
import { t } from '../i18n.js';
import { loadCourse } from '../lib/loader.js';
import { learningPath, unlockedKeys } from '../lib/courses.js';
import { getSettings, completedKeys, recordLesson, addVocabulary } from '../lib/store.js';
import { isCorrect, correctAnswerText, Rewards } from '../lib/grading.js';
import { mountExercise } from '../exercises.js';
import { esc, go, toast, errorBox, loadingBox } from '../ui.js';

/**
 * @typedef {{ mode: 'lesson'|'practice'|'dictation', title: string, exercises: object[],
 *             language: string, lessonKey: string|null, nextKey: string|null }} Session
 */

let pending = null;

/** Stores a session that is not a lesson (AI practice, dictation) and opens it. */
export function startSession(session) {
  pending = session;
  go('#/session');
}

export function mountSession(root) {
  if (!pending) {
    go('#/play');
    return;
  }
  renderSession(root, pending);
}

/** Opens a lesson from the learning path, if the learner has unlocked it. */
export async function mountLessonRoute(root, key) {
  const [language] = key.split('/');
  loadingBox(root);
  let course;
  try {
    course = await loadCourse(language);
  } catch (error) {
    errorBox(root, error);
    return;
  }
  const path = learningPath(course);
  const index = path.findIndex((ref) => ref.key === key);
  if (index < 0) {
    go('#/learn');
    return;
  }
  const unlocked = unlockedKeys(path, completedKeys(language));
  if (!unlocked.has(key)) {
    toast(t('learn_unit_locked'));
    go('#/learn');
    return;
  }
  const ref = path[index];
  renderSession(root, {
    mode: 'lesson',
    title: ref.lesson.title,
    exercises: ref.lesson.exercises,
    language,
    lessonKey: key,
    nextKey: path[index + 1]?.key ?? null,
  });
}

function vocabularyFrom(exercises) {
  const pairs = [];
  for (const exercise of exercises) {
    if (exercise.type === 'translate') pairs.push([exercise.accepted[0], exercise.prompt]);
    if (exercise.type === 'speak') pairs.push([exercise.target, exercise.translation]);
  }
  return pairs;
}

function renderSession(root, session) {
  const total = session.exercises.length;
  if (total === 0) {
    root.innerHTML = `<div class="summary"><p class="empty">${esc(t('lesson_empty'))}</p>
      <button class="btn primary" data-home>${esc(t('play_back'))}</button></div>`;
    root.onclick = (event) => {
      if (event.target.closest('[data-home]')) go(session.mode === 'lesson' ? '#/learn' : '#/play');
    };
    return;
  }
  const started = Date.now();
  let index = 0;
  let correct = 0;
  let answer = null;
  let checked = false;

  root.innerHTML = `
    <div class="session">
      <header class="session-head">
        <button class="icon-btn" data-exit aria-label="${esc(t('common_close'))}">✕</button>
        <div class="progress" role="progressbar"><span data-bar></span></div>
      </header>
      <div class="session-body" data-body></div>
      <footer class="session-foot">
        <div class="feedback" data-feedback aria-live="polite"></div>
        <button class="btn primary" data-check disabled>${esc(t('lesson_check'))}</button>
      </footer>
    </div>`;

  const body = root.querySelector('[data-body]');
  const checkButton = () => root.querySelector('[data-check]');

  function setCheck(label, disabled) {
    checkButton().textContent = label;
    checkButton().disabled = disabled;
  }

  function feedback(ok, answerText = '') {
    const el = root.querySelector('[data-feedback]');
    if (ok === null) {
      el.className = 'feedback';
      el.innerHTML = '';
      return;
    }
    el.className = `feedback ${ok ? 'ok' : 'bad'}`;
    el.innerHTML = ok
      ? `<b>${esc(t('lesson_correct'))}</b>`
      : `<b>${esc(t('lesson_wrong'))}</b><br>${esc(t('lesson_correct_answer', answerText))}`;
  }

  function showExercise() {
    answer = null;
    checked = false;
    root.querySelector('[data-bar]').style.width = `${(index / total) * 100}%`;
    feedback(null);
    setCheck(t('lesson_check'), true);
    body.className = 'session-body';
    mountExercise(body, session.exercises[index], {
      language: session.language,
      rate: getSettings().speechRate,
      onChange: (value) => {
        answer = value;
        if (!checked) setCheck(t('lesson_check'), value === null);
      },
    });
  }

  function lockAnswer() {
    body.classList.add('locked');
    body.querySelectorAll('button, input').forEach((element) => {
      if (!element.hasAttribute('data-play')) element.disabled = true;
    });
  }

  function check() {
    if (!checked) {
      if (!answer) return;
      const exercise = session.exercises[index];
      const ok = isCorrect(exercise, answer);
      if (ok) correct++;
      checked = true;
      lockAnswer();
      feedback(ok, ok ? '' : correctAnswerText(exercise));
      setCheck(t('lesson_continue'), false);
      return;
    }
    index++;
    if (index >= total) finish();
    else showExercise();
  }

  function finish() {
    const minutes = Math.max(1, Math.round((Date.now() - started) / 60_000));
    const outcome = session.mode === 'lesson'
      ? recordLesson(session.language, session.lessonKey, { correct, total, minutes })
      : {
          stars: Rewards.stars(correct, total),
          accuracy: Rewards.accuracyPercent(correct, total),
          xp: 0,
          gems: 0,
        };
    const pairs = vocabularyFrom(session.exercises);
    if (pairs.length) addVocabulary(session.language, pairs);
    renderSummary(outcome);
  }

  function renderSummary(outcome) {
    const isLesson = session.mode === 'lesson';
    root.querySelector('.session').outerHTML = `
      <div class="summary">
        <div class="trophy">${Array.from({ length: 3 }, (_, i) => `<span class="star${i < outcome.stars ? ' on' : ''}">★</span>`).join('')}</div>
        <h1>${esc(t('lesson_done_title'))}</h1>
        <p class="muted">${esc(session.title)}</p>
        <p>${esc(t('lesson_done_accuracy', outcome.accuracy))}</p>
        <div class="summary-stats">
          <div><b>${correct}/${total}</b><span>${esc(t('summary_correct'))}</span></div>
          ${isLesson ? `<div><b>+${outcome.xp}</b><span>${esc(t('summary_xp'))}</span></div>
          <div><b>+${outcome.gems}</b><span>${esc(t('stat_gems'))}</span></div>` : ''}
        </div>
        ${isLesson && session.nextKey
          ? `<button class="btn primary" data-next="${esc(session.nextKey)}">${esc(t('lesson_done_next'))}</button>`
          : ''}
        <button class="btn ${isLesson && session.nextKey ? 'ghost' : 'primary'}" data-home>
          ${esc(isLesson ? t('lesson_done_back') : t('play_back'))}
        </button>
      </div>`;
  }

  root.onclick = (event) => {
    const target = event.target;
    if (target.closest('[data-exit]')) {
      const inProgress = checked || index > 0 || answer !== null;
      if (inProgress && !confirm(t('lesson_exit'))) return;
      go(session.mode === 'lesson' ? '#/learn' : '#/play');
    } else if (target.closest('[data-check]')) {
      check();
    } else if (target.closest('[data-next]')) {
      go(`#/lesson/${target.closest('[data-next]').dataset.next}`);
    } else if (target.closest('[data-home]')) {
      go(session.mode === 'lesson' ? '#/learn' : '#/play');
    }
  };

  showExercise();
}
