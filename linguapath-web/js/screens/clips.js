// Clips: practise lines from the learner's own movie or cartoon files.
// The app ships no copyrighted footage. The learner imports an .srt file and the
// matching video or audio file. Media cannot be kept between visits in a browser,
// so each source is attached again once per visit.
import { t } from '../i18n.js';
import { getSettings, listClips, addClips } from '../lib/store.js';
import { parseSrt } from '../lib/srt.js';
import { isSpokenGood } from '../lib/grading.js';
import { listenOnce, recognitionAvailable } from '../lib/speech.js';
import { esc, go, toast } from '../ui.js';

const media = new Map(); // sourceTitle -> { url, isVideo }
let currentClipId = null;

export function mountClips(root) {
  currentClipId = null;
  renderList(root);
}

function renderList(root) {
  const { language } = getSettings();
  const clips = listClips(language);
  const sources = [...new Set(clips.map((clip) => clip.sourceTitle))];

  root.innerHTML = `
    <button class="back" data-back>← ${esc(t('play_back'))}</button>
    <h1 class="page-title">${esc(t('clips_title'))}</h1>
    <p class="muted">${esc(t('clips_import_help'))}</p>
    <section class="card form">
      <label class="field"><span>${esc(t('clips_pick_srt'))}</span>
        <input type="file" accept=".srt,text/plain" data-srt></label>
      <label class="field"><span>${esc(t('clips_pick_media'))}</span>
        <input type="file" accept="video/*,audio/*" data-media></label>
      <button class="btn primary" data-import>${esc(t('clips_import_btn'))}</button>
    </section>
    ${clips.length === 0
      ? `<p class="empty">${esc(t('clips_empty'))}</p>`
      : sources.map((source) => `
          <section class="card">
            <h2>${esc(source)}</h2>
            ${clips.filter((clip) => clip.sourceTitle === source).map((clip) => `
              <button class="line-row" data-clip="${esc(clip.id)}">${esc(clip.text)}</button>`).join('')}
          </section>`).join('')}`;

  root.onclick = (event) => {
    const target = event.target;
    if (target.closest('[data-back]')) {
      go('#/play');
    } else if (target.closest('[data-import]')) {
      importSelected(root);
    } else if (target.closest('[data-clip]')) {
      currentClipId = target.closest('[data-clip]').dataset.clip;
      renderPractice(root);
    }
  };
}

async function importSelected(root) {
  const { language } = getSettings();
  const srt = root.querySelector('[data-srt]').files[0];
  const mediaFile = root.querySelector('[data-media]').files[0];
  if (!srt || !mediaFile) {
    toast(t('clips_need_both'));
    return;
  }
  let cues;
  try {
    cues = parseSrt(await srt.text());
  } catch {
    cues = [];
  }
  if (cues.length === 0) {
    toast(t('clips_parse_error'));
    return;
  }
  const title = mediaFile.name.replace(/\.[^.]+$/, '') || 'Imported clip';
  const count = addClips(language, title, cues);
  attachMedia(title, mediaFile);
  toast(t('clips_imported', count));
  renderList(root);
}

function attachMedia(sourceTitle, file) {
  const isVideo = file.type.startsWith('video') || /\.(mp4|mov|m4v|webm)$/i.test(file.name);
  media.set(sourceTitle, { url: URL.createObjectURL(file), isVideo });
}

function renderPractice(root) {
  const { language } = getSettings();
  const clip = listClips(language).find((item) => item.id === currentClipId);
  if (!clip) {
    renderList(root);
    return;
  }
  const source = media.get(clip.sourceTitle);
  const mediaHtml = source
    ? source.isVideo
      ? `<video class="player" playsinline controls preload="auto" data-media-el src="${esc(source.url)}"></video>`
      : `<audio class="player-audio" controls preload="auto" data-media-el src="${esc(source.url)}"></audio>`
    : `<p class="muted">${esc(t('clips_attach'))}</p>
       <label class="btn ghost">${esc(t('clips_attach_btn'))}
         <input type="file" accept="video/*,audio/*" class="visually-hidden" data-attach>
       </label>`;

  root.innerHTML = `
    <button class="back" data-back>← ${esc(t('clips_back'))}</button>
    <span class="badge">${esc(clip.sourceTitle)}</span>
    <div class="media-box">${mediaHtml}</div>
    <div class="card line" data-line>${esc(t('clips_practice'))}</div>
    <div class="row">
      <button class="btn ghost" data-reveal>${esc(t('clips_reveal'))}</button>
      <button class="btn ghost" data-play-line ${source ? '' : 'disabled'}>▶ ${esc(t('clips_play'))}</button>
      ${recognitionAvailable() ? `<button class="btn primary" data-mic>🎤 ${esc(t('clips_mic'))}</button>` : ''}
    </div>
    <p class="verdict" data-verdict aria-live="polite"></p>`;

  root.onclick = (event) => {
    const target = event.target;
    if (target.closest('[data-back]')) {
      currentClipId = null;
      renderList(root);
    } else if (target.closest('[data-reveal]')) {
      root.querySelector('[data-line]').textContent = clip.text;
    } else if (target.closest('[data-play-line]')) {
      playSegment(root.querySelector('[data-media-el]'), clip.startMs, clip.endMs);
    } else if (target.closest('[data-mic]')) {
      checkSpeech(root, clip, language);
    }
  };

  root.onchange = (event) => {
    if (!event.target.matches('[data-attach]')) return;
    const file = event.target.files[0];
    if (!file) return;
    attachMedia(clip.sourceTitle, file);
    renderPractice(root);
  };
}

async function checkSpeech(root, clip, language) {
  const verdict = root.querySelector('[data-verdict]');
  const mic = root.querySelector('[data-mic]');
  mic.disabled = true;
  try {
    const heard = await listenOnce(language);
    verdict.className = `verdict ${isSpokenGood(heard, clip.text) ? 'ok' : 'bad'}`;
    verdict.textContent = isSpokenGood(heard, clip.text) ? t('clips_good') : t('clips_try');
  } catch {
    verdict.className = 'verdict bad';
    verdict.textContent = t('clips_try');
  } finally {
    mic.disabled = false;
  }
}

/** Plays only the cue's time range, then pauses. */
function playSegment(element, startMs, endMs) {
  if (!element) return;
  if (element.stopSegment) element.removeEventListener('timeupdate', element.stopSegment);
  const start = () => {
    element.currentTime = startMs / 1000;
    element.stopSegment = () => {
      if (element.currentTime * 1000 >= endMs) {
        element.pause();
        element.removeEventListener('timeupdate', element.stopSegment);
      }
    };
    element.addEventListener('timeupdate', element.stopSegment);
    element.play().catch(() => {});
  };
  if (element.readyState >= 1) start();
  else element.addEventListener('loadedmetadata', start, { once: true });
}
