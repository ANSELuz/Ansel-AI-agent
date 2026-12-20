// QR labels: the code format, the label pictures, and reading a code from the camera.
// Both libraries are vendored in app/vendor and load as plain scripts (window.qrcode, window.jsQR). They are loaded
// the first time a label or the camera is needed, not when the app starts.
import { t } from './i18n.js';

// A label code is "ANS-" and ten upper-case hexadecimal characters, the same rule as the database.
const CODE = /ANS-[0-9A-F]{10}/;
export const CODE_HINT = 'ANS-XXXXXXXXXX';

// The label code found in a text (typed in or read from a picture); null when there is none.
export function codeFrom(text) {
  const m = String(text || '').toUpperCase().match(CODE);
  return m ? m[0] : null;
}

const loads = new Map();
function loadScript(src) {
  if (!loads.has(src)) {
    loads.set(src, new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = src;
      script.onload = () => resolve();
      script.onerror = () => { loads.delete(src); script.remove(); reject(new Error(t('QR kutubxonasi yuklanmadi'))); };
      document.head.append(script);
    }));
  }
  return loads.get(src);
}

// Makes the label library (window.qrcode) ready. Await it before qrImage or qrSvgDocument.
export function ensureLabelLibrary() {
  return typeof window.qrcode === 'function' ? Promise.resolve() : loadScript('vendor/qrcode-generator.js');
}

// Makes the camera reader (window.jsQR) ready. startScanner awaits it itself.
export function ensureReaderLibrary() {
  return typeof window.jsQR === 'function' ? Promise.resolve() : loadScript('vendor/jsqr.js');
}

function makeQr(text) {
  if (typeof window.qrcode !== 'function') throw new Error(t('QR kutubxonasi yuklanmadi'));
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr;
}

// A picture of the label for the screen.
export function qrImage(text) {
  return makeQr(text).createDataURL(5, 4);
}

// The label as an SVG document, for saving and printing.
export function qrSvgDocument(text) {
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + makeQr(text).createSvgTag({ cellSize: 8, margin: 4, scalable: true });
}

// Starts the camera and looks for a label in each picture. Calls onCode(code) once and stops.
// The camera also stops when the screen that started it is replaced. Throws when there is no camera.
export async function startScanner(video, onCode) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error(t("Kamera bu qurilmada ochilmaydi. Kodni qo‘lda kiriting."));
  await ensureReaderLibrary();
  if (typeof window.jsQR !== 'function') throw new Error(t('QR o‘qish kutubxonasi yuklanmadi'));
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let stopped = false;
  let timer = null;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    stream.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
  };
  video.setAttribute('playsinline', '');
  video.muted = true;
  video.srcObject = stream;
  await video.play().catch(() => {});
  const frame = () => {
    if (stopped) return;
    if (!video.isConnected) { stop(); return; }
    if (video.readyState >= 2 && video.videoWidth) {
      const scale = Math.min(1, 640 / video.videoWidth);
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const hit = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
      const code = hit ? codeFrom(hit.data) : null;
      if (code) { stop(); onCode(code); return; }
    }
    timer = setTimeout(frame, 120);
  };
  frame();
  return { stop };
}
