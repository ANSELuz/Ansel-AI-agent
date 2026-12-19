// Ovoz effektlari (WebAudio, fayllarsiz — protsedural). Xatolik bo'lsa jim ishlaydi.
let ctx = null;
let master = null;
let noise = null;
let enabled = true;

export function setSoundEnabled(v) {
  enabled = !!v;
}

export function initAudio() {
  if (ctx) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.6;
    master.connect(ctx.destination);
    const len = Math.floor(ctx.sampleRate * 0.5);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  } catch (e) {
    ctx = null;
  }
}

// Foydalanuvchi harakatidan keyin chaqiriladi (brauzer/WebView talabi)
export function resumeAudio() {
  if (ctx && ctx.state === 'suspended') ctx.resume();
}

const SHOT = {
  rifle: { f: 1400, q: 0.9, dur: 0.16, thump: 90, vol: 0.9 },
  smg: { f: 1800, q: 0.8, dur: 0.1, thump: 120, vol: 0.6 },
  shotgun: { f: 700, q: 0.7, dur: 0.3, thump: 60, vol: 1.1 },
  sniper: { f: 900, q: 1.1, dur: 0.35, thump: 50, vol: 1.2 },
  pistol: { f: 2000, q: 0.9, dur: 0.1, thump: 150, vol: 0.7 },
};

function noiseBurst(freq, q, dur, vol, when = 0) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = q;
  const g = ctx.createGain();
  const t = ctx.currentTime + when;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(bp).connect(g).connect(master);
  src.start(t, Math.random() * 0.3, dur + 0.05);
}

function tone(f0, f1, dur, vol, type = 'sine', when = 0) {
  const o = ctx.createOscillator();
  o.type = type;
  const g = ctx.createGain();
  const t = ctx.currentTime + when;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

// dist — masofa (metr), uzoqlashgan sari past ovoz
export function playSound(name, dist = 0, pitch = 1) {
  if (!enabled || !ctx) return;
  const att = Math.max(0, 1 - dist / 90);
  if (att <= 0.02) return;
  try {
    if (SHOT[name]) {
      const s = SHOT[name];
      noiseBurst(s.f * pitch, s.q, s.dur, s.vol * att);
      tone(s.thump, s.thump * 0.4, 0.15, 0.8 * att);
    } else if (name === 'hit') {
      tone(900, 400, 0.07, 0.25);
    } else if (name === 'headshot') {
      tone(1400, 700, 0.09, 0.35);
    } else if (name === 'reload') {
      noiseBurst(2500, 2, 0.03, 0.25 * att, 0);
      noiseBurst(1800, 2, 0.04, 0.3 * att, 0.45);
    } else if (name === 'empty') {
      noiseBurst(3000, 3, 0.02, 0.25 * att);
    } else if (name === 'heal') {
      tone(520, 980, 0.25, 0.25);
    } else if (name === 'hurt') {
      tone(180, 90, 0.2, 0.4, 'sawtooth');
    } else if (name === 'knife') {
      noiseBurst(4000, 1.5, 0.06, 0.4);
    }
  } catch (e) {
    // ovoz xatoligi o'yinni to'xtatmasin
  }
}
