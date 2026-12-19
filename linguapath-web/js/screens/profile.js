// Profile: language, target level, goals, speech speed, AI model and API key.
import { t } from '../i18n.js';
import { getSettings, updateSettings, completedKeys } from '../lib/store.js';
import { loadCourse } from '../lib/loader.js';
import { learningPath } from '../lib/courses.js';
import { esc, refresh, toast } from '../ui.js';

const LANGUAGES = [
  ['en', 'English'],
  ['de', 'Deutsch'],
  ['ru', 'Русский'],
];
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const GOALS = [5, 10, 15, 30];

export function mountProfile(root) {
  const s = getSettings();

  root.innerHTML = `
    <h1 class="page-title">${esc(t('profile_title'))}</h1>
    <section class="card form">
      <label class="field"><span>${esc(t('profile_language'))}</span>
        <select data-field="language">
          ${LANGUAGES.map(([code, name]) => `<option value="${code}"${code === s.language ? ' selected' : ''}>${esc(name)}</option>`).join('')}
        </select></label>
      <label class="field"><span>${esc(t('profile_target'))}</span>
        <select data-field="targetCefr">
          ${LEVELS.map((level) => `<option value="${level}"${level === s.targetCefr ? ' selected' : ''}>${level}</option>`).join('')}
        </select></label>
      <label class="field"><span>${esc(t('profile_daily_goal', s.dailyGoalMinutes))}</span>
        <select data-field="dailyGoalMinutes">
          ${GOALS.map((goal) => `<option value="${goal}"${goal === s.dailyGoalMinutes ? ' selected' : ''}>${goal}</option>`).join('')}
        </select></label>
      <label class="field"><span>${esc(t('profile_speech_rate'))} · <b data-rate>${s.speechRate.toFixed(1)}</b></span>
        <input type="range" min="0.5" max="1.2" step="0.1" value="${s.speechRate}" data-field="speechRate"></label>
      <label class="field"><span>${esc(t('profile_model'))}</span>
        <input class="text-input" type="text" data-field="tutorModel" value="${esc(s.tutorModel)}"
          autocomplete="off" autocapitalize="off" spellcheck="false">
        <small class="muted">${esc(t('profile_model_hint'))}</small></label>
    </section>

    <section class="card form">
      <h2>${esc(t('profile_api_key'))}</h2>
      <p class="muted">${esc(t('profile_api_key_hint'))}</p>
      <input class="text-input" type="password" data-key autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="sk-ant-…">
      <div class="row">
        <button class="btn primary" data-save-key>${esc(t('profile_save'))}</button>
        ${s.apiKey ? `<button class="btn ghost danger" data-clear-key>${esc(t('profile_api_key_clear'))}</button>` : ''}
      </div>
      ${s.apiKey ? `<p class="ok">${esc(t('profile_api_key_saved'))}</p>` : ''}
    </section>

    <section class="card">
      <p><strong>${esc(t('profile_progress_to_target', s.targetCefr))}</strong></p>
      <div class="progress"><span data-target-bar style="width:0%"></span></div>
      <p class="muted" data-target-text></p>
    </section>

    <section class="card">
      <p class="muted">${esc(t('profile_speech_note'))}</p>
      <p class="muted">${esc(t('profile_install'))}</p>
    </section>`;

  root.oninput = (event) => {
    if (event.target.matches('[data-field="speechRate"]')) {
      root.querySelector('[data-rate]').textContent = Number(event.target.value).toFixed(1);
    }
  };

  root.onchange = (event) => {
    const element = event.target;
    const field = element.dataset.field;
    if (!field) return;
    const value = ['dailyGoalMinutes', 'speechRate'].includes(field)
      ? Number(element.value)
      : element.value.trim();
    updateSettings({ [field]: value });
    if (field === 'language' || field === 'targetCefr') {
      refresh();
    } else {
      toast(t('common_saved'));
    }
  };

  root.onclick = (event) => {
    if (event.target.closest('[data-save-key]')) {
      const key = root.querySelector('[data-key]').value.trim();
      if (!key) return;
      updateSettings({ apiKey: key });
      toast(t('profile_api_key_saved'));
      refresh();
    } else if (event.target.closest('[data-clear-key]')) {
      updateSettings({ apiKey: '' });
      refresh();
    }
  };

  loadCourse(s.language)
    .then((course) => {
      const inLevel = learningPath(course).filter((ref) => ref.cefr === s.targetCefr);
      const done = completedKeys(s.language);
      const count = inLevel.filter((ref) => done.has(ref.key)).length;
      const percent = inLevel.length ? Math.round((count / inLevel.length) * 100) : 0;
      const bar = root.querySelector('[data-target-bar]');
      if (bar) bar.style.width = `${percent}%`;
      const text = root.querySelector('[data-target-text]');
      if (text) text.textContent = t('learn_level_progress', count, inLevel.length);
    })
    .catch(() => {});
}
