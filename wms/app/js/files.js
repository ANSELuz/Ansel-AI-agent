// Saving a file (CSV report, JSON backup). In the Android app the file is written to the cache and offered to the
// share sheet, where the user saves it (Files, Drive, e-mail). In a browser it is downloaded as a normal file.
// The native plugins are read from the Capacitor bridge; the browser build does not need them.

// Bytes to base64 in pieces, so a large file does not overflow the call stack.
function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// text is a string (CSV, JSON) or the bytes of a binary file (Excel).
export async function saveFile(name, text, mime = 'text/csv;charset=utf-8') {
  const bytes = typeof text === 'string' ? new TextEncoder().encode(text) : text;
  const plugins = window.Capacitor?.Plugins;
  if (plugins?.Filesystem && plugins?.Share) {
    const { uri } = await plugins.Filesystem.writeFile({ path: name, data: toBase64(bytes), directory: 'CACHE', recursive: true });
    await plugins.Share.share({ title: name, files: [uri], dialogTitle: name });
    return true;
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

// CSV with a byte-order mark (Excel and Google Sheets open the Uzbek letters correctly) and ';' between cells.
export function csvText(rows) {
  const cell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  return '\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
}
