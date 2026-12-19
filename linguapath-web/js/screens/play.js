// Play hub: spaced-repetition flashcards, listening dictation and AI practice.
import { t } from '../i18n.js';
import { loadCourse } from '../lib/loader.js';
import { getSettings, dueCards, reviewCard } from '../lib/store.js';
import { generateExercises } from '../lib/tutor.js';
import { startSession } from './session.js';
import { esc, go, errorBox, loadingBox } from '../ui.js';

// Topic names sent to the AI in English; the buttons show the translated labels.
const TOPICS_EN = ['Daily life', 'Travel', 'Food and cooking', 'Work', 'Shopping', 'Feelings'];

const backBar = () => `<button class="back" data-back>← ${esc(t('play_back'))}</button>`;

export async function mountPlay(root, mode) {
  if (mode === 'flash') return mountFlashcards(root);
  if (mode === 'dictation') return startDictation(root);
  if (mode === 'ai') return mountAiPractice(root);
  return mountMenu(root);
}

function mountMenu(root) {
  const { language } = getSettings();
  const due = dueCards(language, Infinity).length;
  root.innerHTML = `
    <h1 class="page-title">${esc(t('play_title'))}</h1>
    <button class="card game" data-go="#/play/flash">
      <span class="game-icon">🃏</span>
      <span><strong>${esc(t('play_review'))}</strong><span class="muted">${esc(t('play_review_due', due))}</span></span>
    </button>
    <button class="card game" data-go="#/play/dictation">
      <span class="game-icon">🎧</span>
      <span><strong>${esc(t('play_dictation'))}</strong><span class="muted">${esc(t('play_dictation_hint'))}</span></span>
    </button>
    <button class="card game" data-go="#/play/ai">
      <span class="game-icon">🤖</span>
      <span><strong>${esc(t('play_ai_practice'))}</strong></span>
    </button>
    <button class="card game" data-go="#/play/clips">
      <span class="game-icon">🎬</span>
      <span><strong>${esc(t('play_clips'))}</strong></span>
    </button>`;
  root.onclick = (event) => {
    const link = event.target.closest('[data-go]');
    if (link) go(link.dataset.go);
  };
}

function mountFlashcards(root) {
  const { language } = getSettings();
  const queue = dueCards(language, 20);
  let index = 0;
  let revealed = false;

  const draw = () => {
    const heading = `<h1 class="page-title">${esc(t('play_review'))}</h1>`;
    if (queue.length === 0) {
      root.innerHTML = `${backBar()}${heading}<p class="empty">${esc(t('play_no_cards'))}</p>`;
      return;
    }
    if (index >= queue.length) {
      root.innerHTML = `${backBar()}${heading}<p class="empty">${esc(t('play_done'))}</p>`;
      return;
    }
    const card = queue[index];
    root.innerHTML = `
      ${backBar()}${heading}
      <p class="muted">${index + 1} / ${queue.length}</p>
      <div class="card flashcard">
        <p class="front">${esc(card.front)}</p>
        ${revealed ? `<p class="back">${esc(card.back)}</p>` : ''}
      </div>
      ${revealed
        ? `<div class="grades">
            <button class="btn ghost" data-grade="AGAIN">${esc(t('play_again'))}</button>
            <button class="btn ghost" data-grade="HARD">${esc(t('play_hard'))}</button>
            <button class="btn ghost" data-grade="GOOD">${esc(t('play_good'))}</button>
            <button class="btn primary" data-grade="EASY">${esc(t('play_easy'))}</button>
          </div>`
        : `<button class="btn primary" data-reveal>${esc(t('play_show_answer'))}</button>`}`;
  };

  root.onclick = (event) => {
    const target = event.target;
    if (target.closest('[data-back]')) {
      go('#/play');
    } else if (target.closest('[data-reveal]')) {
      revealed = true;
      draw();
    } else if (target.closest('[data-grade]')) {
      reviewCard(queue[index].id, target.closest('[data-grade]').dataset.grade);
      index++;
      revealed = false;
      draw();
    }
  };
  draw();
}

function splitSentences(text) {
  return (text.match(/[^.!?…]+[.!?…]+|[^.!?…]+$/g) ?? [])
    // Drop speaker names such as "Anna: " at the start of a line.
    .map((sentence) => sentence.replace(/^[^\s:]{1,20}:\s*/, '').trim())
    .filter(Boolean);
}

async function startDictation(root) {
  const { language } = getSettings();
  loadingBox(root);
  try {
    const course = await loadCourse(language);
    const sentences = course.stories
      .flatMap((story) => splitSentences(story.text))
      .filter((sentence) => sentence.length >= 12 && sentence.length <= 120);
    const picked = shuffle(sentences).slice(0, 5);
    if (picked.length === 0) {
      root.innerHTML = `${backBar()}<p class="empty">${esc(t('play_dictation_empty'))}</p>`;
      root.onclick = (event) => {
        if (event.target.closest('[data-back]')) go('#/play');
      };
      return;
    }
    startSession({
      mode: 'dictation',
      title: t('play_dictation'),
      exercises: picked.map((sentence) => ({
        type: 'listen',
        instruction: t('play_dictation_hint'),
        audio: sentence,
        accepted: [sentence],
      })),
      language,
      lessonKey: null,
      nextKey: null,
    });
  } catch (error) {
    errorBox(root, error);
  }
}

function mountAiPractice(root) {
  const settings = getSettings();
  const heading = `<h1 class="page-title">${esc(t('play_ai_practice'))}</h1>`;
  if (!settings.apiKey) {
    root.innerHTML = `${backBar()}${heading}
      <div class="card">
        <p>${esc(t('tutor_no_key'))}</p>
        <button class="btn primary" data-go="#/profile">${esc(t('tutor_open_profile'))}</button>
      </div>`;
  } else {
    root.innerHTML = `${backBar()}${heading}
      <p class="muted">${esc(t('play_ai_topic'))}</p>
      ${TOPICS_EN.map((_, i) => `<button class="card topic" data-topic="${i}">${esc(t(`play_topic_${i}`))}</button>`).join('')}`;
  }
  root.onclick = (event) => {
    const target = event.target;
    if (target.closest('[data-back]')) {
      go('#/play');
      return;
    }
    const link = target.closest('[data-go]');
    if (link) {
      go(link.dataset.go);
      return;
    }
    const topic = target.closest('[data-topic]');
    if (topic) generatePractice(root, Number(topic.dataset.topic));
  };
}

async function generatePractice(root, topicIndex) {
  const settings = getSettings();
  const heading = `<h1 class="page-title">${esc(t('play_ai_practice'))}</h1>`;
  if (!settings.tutorModel) {
    root.innerHTML = `${backBar()}${heading}
      <div class="card"><p>${esc(t('tutor_model_missing'))}</p>
      <button class="btn primary" data-go="#/profile">${esc(t('tutor_open_profile'))}</button></div>`;
    return;
  }
  root.innerHTML = `${backBar()}${heading}
    <div class="loading"><div class="spinner" aria-hidden="true"></div><p>${esc(t('play_ai_generating'))}</p></div>`;
  try {
    const exercises = await generateExercises({
      apiKey: settings.apiKey,
      model: settings.tutorModel,
      language: settings.language,
      cefr: settings.targetCefr,
      topic: TOPICS_EN[topicIndex],
      count: 5,
    });
    startSession({
      mode: 'practice',
      title: t('play_ai_practice'),
      exercises,
      language: settings.language,
      lessonKey: null,
      nextKey: null,
    });
  } catch (error) {
    root.innerHTML = `${backBar()}${heading}
      <div class="card error-card">
        <p class="muted">${esc(t('tutor_error', error.message))}</p>
        <button class="btn ghost" data-topic="${topicIndex}">${esc(t('common_retry'))}</button>
      </div>`;
  }
}

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
