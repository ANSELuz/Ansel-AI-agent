// Text-to-speech and speech recognition through the Web Speech API.
// Works in Chrome/Edge/Android, and in iOS Safari 14.5+ for recognition.
// Every speaking exercise also has a typed fallback, so these are optional.

const LOCALES = { en: 'en-US', de: 'de-DE', ru: 'ru-RU' };

export function localeFor(language) {
  return LOCALES[language] ?? 'en-US';
}

export function speechOutputAvailable() {
  return typeof globalThis.speechSynthesis !== 'undefined' && typeof globalThis.SpeechSynthesisUtterance !== 'undefined';
}

export function recognitionAvailable() {
  return Boolean(globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition);
}

/** Reads text aloud. Returns false when the browser cannot speak. */
export function speak(text, language, rate = 0.9) {
  if (!speechOutputAvailable() || !text) return false;
  const synth = globalThis.speechSynthesis;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  const locale = localeFor(language);
  utterance.lang = locale;
  utterance.rate = rate;
  const prefix = locale.slice(0, 2).toLowerCase();
  const voice = synth.getVoices().find((item) => item.lang?.toLowerCase().startsWith(prefix));
  if (voice) utterance.voice = voice;
  synth.speak(utterance);
  return true;
}

/**
 * Listens once and resolves with the recognised text ('' when nothing was heard).
 * Rejects when recognition is unavailable, fails, or times out.
 */
export function listenOnce(language, { timeoutMs = 12_000 } = {}) {
  return new Promise((resolve, reject) => {
    const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
    if (!Recognition) {
      reject(new Error('speech recognition is not available'));
      return;
    }
    const recognition = new Recognition();
    recognition.lang = localeFor(language);
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;

    let finished = false;
    const finish = (error, text = '') => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(text);
    };
    const timer = setTimeout(() => {
      try {
        recognition.abort();
      } catch {
        // Ignore: the recognizer may already be stopped.
      }
      finish(new Error('timeout'));
    }, timeoutMs);

    recognition.onresult = (event) => finish(null, event.results?.[0]?.[0]?.transcript ?? '');
    recognition.onerror = (event) => finish(new Error(event.error || 'recognition error'));
    recognition.onend = () => finish(null, '');
    try {
      recognition.start();
    } catch (error) {
      finish(error);
    }
  });
}
