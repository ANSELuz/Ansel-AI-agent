// Renders one exercise into a container and reports the learner's answer.
// Each mount function sets container.onclick / oninput itself, so nothing piles up
// when the same container is rendered again.
import { t } from './i18n.js';
import { esc } from './ui.js';
import { speak, listenOnce, recognitionAvailable } from './lib/speech.js';

function shuffle(items) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * @param {HTMLElement} container
 * @param {object} exercise
 * @param {{ language: string, rate: number, onChange: (answer: object|null) => void }} options
 */
export function mountExercise(container, exercise, { language, rate, onChange }) {
  const head = `<p class="instruction">${esc(exercise.instruction)}</p>`;
  switch (exercise.type) {
    case 'choice':
      return mountChoice(container, exercise, head, onChange);
    case 'fill':
      return mountFill(container, exercise, head, onChange);
    case 'translate':
      return mountTranslate(container, exercise, head, onChange);
    case 'listen':
      return mountListen(container, exercise, head, language, rate, onChange);
    case 'reorder':
      return mountReorder(container, exercise, head, onChange);
    case 'speak':
      return mountSpeak(container, exercise, head, language, rate, onChange);
    case 'match':
      return mountMatch(container, exercise, head, onChange);
    default:
      container.innerHTML = `<p class="empty">${esc(t('lesson_empty'))}</p>`;
      onChange(null);
  }
}

function mountChoice(container, exercise, head, onChange) {
  container.innerHTML = `
    ${head}
    <h2 class="prompt">${esc(exercise.prompt)}</h2>
    <div class="options">
      ${exercise.options.map((option, i) => `<button class="option" data-i="${i}">${esc(option)}</button>`).join('')}
    </div>`;
  container.onclick = (event) => {
    const button = event.target.closest('.option');
    if (!button) return;
    container.querySelectorAll('.option').forEach((item) => item.classList.toggle('selected', item === button));
    onChange({ kind: 'choice', index: Number(button.dataset.i) });
  };
}

function mountFill(container, exercise, head, onChange) {
  const parts = exercise.sentence.split('___');
  let selected = null;
  const render = () => {
    const blank = selected === null ? '&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;' : esc(exercise.options[selected]);
    container.innerHTML = `
      ${head}
      <p class="hint">${esc(t('lesson_fill_hint'))}</p>
      <p class="sentence">${esc(parts[0])}<span class="blank${selected === null ? '' : ' filled'}">${blank}</span>${esc(parts.slice(1).join('___'))}</p>
      <div class="chips">
        ${exercise.options.map((option, i) => `<button class="chip${i === selected ? ' selected' : ''}" data-i="${i}">${esc(option)}</button>`).join('')}
      </div>`;
  };
  render();
  container.onclick = (event) => {
    const button = event.target.closest('[data-i]');
    if (!button) return;
    selected = Number(button.dataset.i);
    render();
    onChange({ kind: 'choice', index: selected });
  };
}

function mountTranslate(container, exercise, head, onChange) {
  container.innerHTML = `
    ${head}
    <h2 class="prompt">${esc(exercise.prompt)}</h2>
    <input class="text-input" type="text" data-text autocomplete="off" autocorrect="off" autocapitalize="sentences" spellcheck="false" placeholder="${esc(t('lesson_type_answer'))}">`;
  const input = container.querySelector('[data-text]');
  input.oninput = () => onChange(input.value.trim() ? { kind: 'text', value: input.value } : null);
}

function mountListen(container, exercise, head, language, rate, onChange) {
  container.innerHTML = `
    ${head}
    <h2 class="prompt">${esc(t('lesson_listening'))}</h2>
    <button class="btn ghost audio" data-play>🔊 ${esc(t('lesson_play_audio'))}</button>
    <input class="text-input" type="text" data-text autocomplete="off" autocorrect="off" autocapitalize="sentences" spellcheck="false" placeholder="${esc(t('lesson_type_answer'))}">`;
  container.querySelector('[data-play]').onclick = () => speak(exercise.audio, language, rate);
  const input = container.querySelector('[data-text]');
  input.oninput = () => onChange(input.value.trim() ? { kind: 'text', value: input.value } : null);
}

function mountReorder(container, exercise, head, onChange) {
  const pool = shuffle(exercise.words);
  let chosen = []; // positions in pool, in the order the learner tapped them
  const emit = () => onChange(chosen.length === pool.length ? { kind: 'words', words: chosen.map((p) => pool[p]) } : null);
  const render = () => {
    container.innerHTML = `
      ${head}
      <p class="hint">${esc(t('lesson_reorder_hint'))}</p>
      <div class="answer-line">
        ${chosen.map((p) => `<button class="chip used" data-take="${p}">${esc(pool[p])}</button>`).join('')}
      </div>
      <div class="chips">
        ${pool.map((word, p) => (chosen.includes(p) ? '' : `<button class="chip" data-add="${p}">${esc(word)}</button>`)).join('')}
      </div>`;
  };
  render();
  container.onclick = (event) => {
    const add = event.target.closest('[data-add]');
    const take = event.target.closest('[data-take]');
    if (add) {
      chosen.push(Number(add.dataset.add));
    } else if (take) {
      const position = Number(take.dataset.take);
      chosen = chosen.filter((p) => p !== position);
    } else {
      return;
    }
    render();
    emit();
  };
}

function mountSpeak(container, exercise, head, language, rate, onChange) {
  const canListen = recognitionAvailable();
  container.innerHTML = `
    ${head}
    <h2 class="prompt">${esc(exercise.target)}</h2>
    <p class="muted">${esc(exercise.translation)}</p>
    <div class="row">
      <button class="btn ghost" data-play>🔊 ${esc(t('lesson_play_audio'))}</button>
      ${canListen ? `<button class="btn primary mic" data-mic>🎤 ${esc(t('lesson_tap_speak'))}</button>` : ''}
    </div>
    ${canListen ? '' : `<p class="hint">${esc(t('lesson_speech_unavailable'))}</p>`}
    <p class="heard" data-heard aria-live="polite"></p>
    <input class="text-input" type="text" data-text autocomplete="off" autocorrect="off" spellcheck="false" placeholder="${esc(t('lesson_type_answer'))}">`;

  let spoken = '';
  let typed = '';
  const heardEl = container.querySelector('[data-heard]');
  const emit = () => {
    const heard = typed.trim() || spoken.trim();
    onChange(heard ? { kind: 'speech', heard } : null);
  };

  container.querySelector('[data-play]').onclick = () => speak(exercise.target, language, rate);

  const mic = container.querySelector('[data-mic]');
  if (mic) {
    const label = mic.textContent;
    mic.onclick = async () => {
      mic.disabled = true;
      mic.classList.add('listening');
      mic.textContent = t('lesson_listening_now');
      try {
        spoken = await listenOnce(language);
        heardEl.textContent = spoken ? t('lesson_heard', spoken) : '';
      } catch {
        heardEl.textContent = t('lesson_retry_speak');
      } finally {
        mic.disabled = false;
        mic.classList.remove('listening');
        mic.textContent = label;
      }
      emit();
    };
  }

  const input = container.querySelector('[data-text]');
  input.oninput = () => {
    typed = input.value;
    emit();
  };
}

function mountMatch(container, exercise, head, onChange) {
  const lefts = exercise.pairs.map((pair) => pair.left);
  const rights = shuffle(exercise.pairs.map((pair) => pair.right));
  const map = {}; // left index -> right index
  let selectedLeft = null;

  const emit = () => {
    const keys = Object.keys(map);
    if (keys.length !== lefts.length) {
      onChange(null);
      return;
    }
    const pairs = {};
    for (const key of keys) pairs[lefts[key]] = rights[map[key]];
    onChange({ kind: 'pairs', map: pairs });
  };

  const render = () => {
    const usedRights = new Set(Object.values(map));
    container.innerHTML = `
      ${head}
      <p class="hint">${esc(t('lesson_match_hint'))}</p>
      <div class="match-grid">
        <div class="col">
          ${lefts.map((left, i) => {
            const pairedWith = map[i] === undefined ? '' : `<small>→ ${esc(rights[map[i]])}</small>`;
            const classes = `${selectedLeft === i ? ' selected' : ''}${map[i] === undefined ? '' : ' paired'}`;
            return `<button class="match-item${classes}" data-left="${i}">${esc(left)}${pairedWith}</button>`;
          }).join('')}
        </div>
        <div class="col">
          ${rights.map((right, i) => `<button class="match-item${usedRights.has(i) ? ' paired' : ''}" data-right="${i}">${esc(right)}</button>`).join('')}
        </div>
      </div>`;
  };

  render();
  container.onclick = (event) => {
    const leftButton = event.target.closest('[data-left]');
    const rightButton = event.target.closest('[data-right]');
    if (leftButton) {
      const i = Number(leftButton.dataset.left);
      if (map[i] !== undefined) delete map[i];
      else selectedLeft = selectedLeft === i ? null : i;
    } else if (rightButton) {
      const r = Number(rightButton.dataset.right);
      if (selectedLeft !== null && !Object.values(map).includes(r)) {
        map[selectedLeft] = r;
        selectedLeft = null;
      }
    } else {
      return;
    }
    render();
    emit();
  };
}
