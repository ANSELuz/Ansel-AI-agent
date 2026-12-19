// Lenient text comparison for typed and spoken answers.
// Same rules as the Android TextMatching object, so both apps accept the same answers.

const APOSTROPHES = /['’`]/g;
// ASCII punctuation plus typographic quotes, dashes and ellipsis.
const PUNCTUATION = /[!-\/:-@\[-`{-~¡¿“”‘’«»…—–]/g;
const COMBINING_MARKS = /\p{M}+/gu;
const WHITESPACE = /\s+/g;

/** Lower-cases, folds German umlauts and accents, and strips punctuation. */
export function normalize(input) {
  let text = String(input ?? '')
    .toLowerCase()
    .replaceAll('ß', 'ss')
    .replaceAll('ä', 'ae')
    .replaceAll('ö', 'oe')
    .replaceAll('ü', 'ue');
  text = text.normalize('NFD').replace(COMBINING_MARKS, '');
  // Apostrophes are dropped, not spaced: "don't" == "dont".
  text = text.replace(APOSTROPHES, '').replace(PUNCTUATION, ' ');
  return text.replace(WHITESPACE, ' ').trim();
}

export function levenshtein(a, b) {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  let current = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    current[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(current[j - 1] + 1, previous[j] + 1, previous[j - 1] + cost);
    }
    [previous, current] = [current, previous];
  }
  return previous[b.length];
}

/** 1 = identical after normalisation, 0 = nothing in common. */
export function similarity(a, b) {
  const left = normalize(a);
  const right = normalize(b);
  if (!left && !right) return 1;
  const longest = Math.max(left.length, right.length);
  if (longest === 0) return 1;
  return 1 - levenshtein(left, right) / longest;
}

/** True when the answer is close enough to any accepted string. */
export function matchesAny(answer, accepted, threshold = 0.88) {
  return accepted.some((candidate) => similarity(answer, candidate) >= threshold);
}

/** Share of target words that appear in the spoken text (0..1). */
export function wordOverlap(spoken, target) {
  const targetWords = normalize(target).split(' ').filter(Boolean);
  if (targetWords.length === 0) return 1;
  const spokenWords = normalize(spoken).split(' ').filter(Boolean);
  let hits = 0;
  for (const word of targetWords) {
    const index = spokenWords.findIndex((candidate) => similarity(candidate, word) >= 0.8);
    if (index >= 0) {
      hits++;
      spokenWords.splice(index, 1);
    }
  }
  return hits / targetWords.length;
}
