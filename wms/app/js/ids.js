// A new random id for one action. The server uses it to recognise a repeated request, so a double tap posts once.
// crypto.randomUUID is missing on iOS before 15.4 and on pages that are not a secure context. Then a version 4 id is
// made from crypto.getRandomValues, which the app's browsers all have.
export function newId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
