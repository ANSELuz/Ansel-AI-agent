// SubRip (.srt) parser, ported from the Android SrtParser object.

const TIMING = /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{1,3})/;
const HTML_TAGS = /<[^>]+>/g;
const ASS_TAGS = /\{\\[^}]*\}/g;

/**
 * Returns subtitle cues { index, startMs, endMs, text }.
 * Markup such as <i> and {\an8} is removed; overly long cues are skipped
 * because they make poor practice sentences.
 */
export function parseSrt(raw, maxCueChars = 140) {
  const text = String(raw).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const cues = [];
  for (const block of text.split(/\n\s*\n/)) {
    const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
    const timingIndex = lines.findIndex((line) => TIMING.test(line));
    if (timingIndex < 0) continue;
    const match = lines[timingIndex].match(TIMING);
    const startMs = toMillis(match, 1);
    const endMs = toMillis(match, 5);
    const body = lines
      .slice(timingIndex + 1)
      .map(clean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!body || body.length > maxCueChars || endMs <= startMs) continue;
    cues.push({ index: cues.length + 1, startMs, endMs, text: body });
  }
  return cues;
}

function clean(line) {
  return line
    .replace(ASS_TAGS, '')
    .replace(HTML_TAGS, '')
    .replaceAll('&amp;', '&')
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .trim();
}

function toMillis(match, offset) {
  const hours = Number(match[offset]);
  const minutes = Number(match[offset + 1]);
  const seconds = Number(match[offset + 2]);
  // "5" -> 500 ms, "50" -> 500 ms, "500" -> 500 ms.
  const fraction = Number(match[offset + 3].padEnd(3, '0').slice(0, 3));
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + fraction;
}
