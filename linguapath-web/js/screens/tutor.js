// AI tutor chat. The conversation lives in memory for the page session.
import { t } from '../i18n.js';
import { getSettings } from '../lib/store.js';
import { chat, tutorSystem, languageName } from '../lib/tutor.js';
import { esc, go } from '../ui.js';

// Prompts are sent in English, as the Android app does; the language name is filled in.
const QUICK = [
  { key: 'tutor_quick_correct', prompt: (name) => `Please correct my next ${name} sentence and briefly explain each mistake.` },
  { key: 'tutor_quick_explain', prompt: (name) => `Explain the most important ${name} grammar point for my level.` },
  { key: 'tutor_quick_roleplay', prompt: (name) => `Let's roleplay a short everyday dialogue in ${name}. Start with one line.` },
];

const history = []; // { role: 'user' | 'assistant', content }
let busy = false;
let lastError = '';

export function mountTutor(root) {
  const settings = getSettings();
  const hasKey = Boolean(settings.apiKey);

  const render = () => {
    const messages = history.map((m) => `<div class="bubble ${m.role}">${esc(m.content)}</div>`).join('');
    root.innerHTML = `
      <h1 class="page-title">${esc(t('tutor_title'))}</h1>
      ${hasKey ? '' : `<div class="card">
        <p>${esc(t('tutor_no_key'))}</p>
        <button class="btn primary" data-go="#/profile">${esc(t('tutor_open_profile'))}</button>
      </div>`}
      <div class="chat" data-log aria-live="polite">
        ${history.length === 0 ? `<div class="bubble assistant">${esc(t('tutor_greeting'))}</div>` : messages}
        ${busy ? `<div class="bubble assistant pending">${esc(t('tutor_thinking'))}</div>` : ''}
        ${lastError ? `<div class="bubble error">${esc(lastError)}</div>` : ''}
      </div>
      ${hasKey ? `
        <div class="quick">
          ${QUICK.map((item, i) => `<button class="chip" data-quick="${i}">${esc(t(item.key))}</button>`).join('')}
        </div>
        <form class="composer" data-form>
          <input class="text-input" data-input type="text" autocomplete="off" autocorrect="on" placeholder="${esc(t('tutor_hint'))}">
          <button class="btn primary" type="submit"${busy ? ' disabled' : ''}>${esc(t('tutor_send'))}</button>
        </form>` : ''}`;
    const log = root.querySelector('[data-log]');
    if (log) log.scrollTop = log.scrollHeight;
  };

  const send = async (text) => {
    const content = text.trim();
    if (!content || busy) return;
    const current = getSettings();
    if (!current.tutorModel) {
      lastError = t('tutor_model_missing');
      render();
      return;
    }
    lastError = '';
    busy = true;
    history.push({ role: 'user', content });
    render();

    // The API expects the conversation to start with a user message.
    const recent = history.slice(-12);
    while (recent.length && recent[0].role !== 'user') recent.shift();
    try {
      const reply = await chat({
        apiKey: current.apiKey,
        model: current.tutorModel,
        system: tutorSystem(current.language, current.targetCefr),
        messages: recent.map(({ role, content }) => ({ role, content })),
      });
      history.push({ role: 'assistant', content: reply });
    } catch (error) {
      // Drop the unanswered message so the next try starts from a valid conversation.
      history.pop();
      lastError = t('tutor_error', error.message);
    } finally {
      busy = false;
      render();
    }
  };

  root.onsubmit = (event) => {
    event.preventDefault();
    const input = root.querySelector('[data-input]');
    const text = input.value;
    input.value = '';
    send(text);
  };

  root.onclick = (event) => {
    const target = event.target;
    const link = target.closest('[data-go]');
    if (link) {
      go(link.dataset.go);
      return;
    }
    const quick = target.closest('[data-quick]');
    if (quick) {
      const item = QUICK[Number(quick.dataset.quick)];
      send(item.prompt(languageName(getSettings().language)));
    }
  };

  render();
}
