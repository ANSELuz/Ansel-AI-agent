// Reading: short texts with tap-to-translate words and comprehension questions.
import { t } from '../i18n.js';
import { loadCourse } from '../lib/loader.js';
import { getSettings } from '../lib/store.js';
import { speak } from '../lib/speech.js';
import { esc, go, errorBox, loadingBox } from '../ui.js';

const WORD = /[\p{L}\p{M}\p{N}'’-]+|[^\p{L}\p{M}\p{N}'’-]+/gu;

export async function mountRead(root, storyId) {
  const { language, speechRate } = getSettings();
  loadingBox(root);
  let course;
  try {
    course = await loadCourse(language);
  } catch (error) {
    errorBox(root, error);
    return;
  }
  const stories = course.stories;
  if (!storyId) {
    renderList(root, stories);
    return;
  }
  const story = stories.find((item) => item.id === storyId);
  if (!story) {
    go('#/read');
    return;
  }
  renderStory(root, story, language, speechRate);
}

function renderList(root, stories) {
  if (stories.length === 0) {
    root.innerHTML = `<h1 class="page-title">${esc(t('read_title'))}</h1><p class="empty">${esc(t('read_empty'))}</p>`;
    return;
  }
  root.innerHTML = `<h1 class="page-title">${esc(t('read_title'))}</h1>
    ${stories.map((story) => `
      <button class="card story-card" data-story="${esc(story.id)}">
        <span class="badge">${esc(story.cefr)}</span>
        <strong>${esc(story.title)}</strong>
        <span class="muted">${esc(story.text.slice(0, 90))}…</span>
      </button>`).join('')}`;
  root.onclick = (event) => {
    const card = event.target.closest('[data-story]');
    if (card) go(`#/read/${card.dataset.story}`);
  };
}

function renderStory(root, story, language, rate) {
  const glossary = story.glossary ?? {};
  const textHtml = (story.text.match(WORD) ?? []).map((run) => {
    if (!/[\p{L}\p{N}]/u.test(run)) return esc(run);
    return `<span class="w" data-word="${esc(run)}">${esc(run)}</span>`;
  }).join('');

  root.innerHTML = `
    <button class="back" data-back>← ${esc(t('common_back'))}</button>
    <h1 class="page-title">${esc(story.title)}</h1>
    <span class="badge">${esc(story.cefr)}</span>
    <div class="gloss" data-gloss aria-live="polite"><span class="muted">${esc(t('read_tap_hint'))}</span></div>
    <div class="card story-text">${textHtml}</div>
    <button class="btn ghost" data-listen>🔊 ${esc(t('read_listen'))}</button>
    <h2 class="section-title">${esc(t('read_questions'))}</h2>
    ${story.questions.map((question, qi) => `
      <div class="card question" data-q="${qi}">
        <p><strong>${esc(question.prompt)}</strong></p>
        ${question.options.map((option, oi) => `<button class="option" data-q-option="${oi}">${esc(option)}</button>`).join('')}
      </div>`).join('')}
    <p class="score" data-score></p>`;

  const answered = new Map();
  const total = story.questions.length;

  root.onclick = (event) => {
    const target = event.target;
    if (target.closest('[data-back]')) {
      go('#/read');
      return;
    }
    if (target.closest('[data-listen]')) {
      speak(story.text, language, rate);
      return;
    }
    const word = target.closest('[data-word]');
    if (word) {
      showGloss(root, word.dataset.word, glossary);
      return;
    }
    const option = target.closest('[data-q-option]');
    if (option) {
      const card = option.closest('[data-q]');
      const qi = Number(card.dataset.q);
      if (answered.has(qi)) return;
      const question = story.questions[qi];
      const chosen = Number(option.dataset.qOption);
      answered.set(qi, chosen === question.answer);
      card.querySelectorAll('[data-q-option]').forEach((button) => {
        const index = Number(button.dataset.qOption);
        button.disabled = true;
        if (index === question.answer) button.classList.add('right');
        else if (index === chosen) button.classList.add('wrong');
      });
      if (answered.size === total) {
        const correct = [...answered.values()].filter(Boolean).length;
        root.querySelector('[data-score]').textContent = t('read_score', correct, total);
      }
    }
  };
}

function showGloss(root, rawWord, glossary) {
  const key = rawWord.toLowerCase().replace(/^[-’']+|[-’']+$/g, '');
  const meaning = glossary[key];
  root.querySelector('[data-gloss]').innerHTML = meaning
    ? `<b>${esc(rawWord)}</b> — ${esc(meaning)}`
    : `<span class="muted">${esc(t('read_gloss_none'))}</span>`;
}
