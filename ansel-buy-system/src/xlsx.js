// Ansel Buy System — Excel (.xlsx) va CSV jadvallarni o'qish hamda .xlsx yozish.
// Faqat matn va sonlar. Jadval — qatorlar ro'yxati, har bir qator — kataklar ro'yxati.

const Xlsx = (() => {
  'use strict';

  class TableError extends Error {}

  // ---------- ZIP (.xlsx aslida zip ichidagi XML fayllar) ----------

  const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (bytes) => {
    let c = 0xffffffff;
    for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };

  function zip(files) {
    const encoder = new TextEncoder();
    const parts = [];
    const directory = [];
    let offset = 0;
    const header = (signature, fields) => {
      const bytes = new Uint8Array(4 + fields.reduce((n, [size]) => n + size, 0));
      const view = new DataView(bytes.buffer);
      view.setUint32(0, signature, true);
      let at = 4;
      for (const [size, value] of fields) {
        if (size === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true);
        at += size;
      }
      return bytes;
    };
    for (const [path, text] of files) {
      const name = encoder.encode(path);
      const body = encoder.encode(text);
      // versiya, belgi, siqish usuli (0 — siqilmagan), vaqt, sana (1980-01-01), CRC, hajmlar, nom uzunligi, qo'shimcha
      const common = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 33], [4, crc32(body)], [4, body.length], [4, body.length], [2, name.length], [2, 0]];
      const local = header(0x04034b50, common);
      parts.push(local, name, body);
      directory.push(header(0x02014b50, [[2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]), name);
      offset += local.length + name.length + body.length;
    }
    const size = directory.reduce((n, part) => n + part.length, 0);
    const end = header(0x06054b50, [[2, 0], [2, 0], [2, files.length], [2, files.length], [4, size], [4, offset], [2, 0]]);
    return new Blob([...parts, ...directory, end], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  async function unzip(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = bytes.length - 22;
    while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1;
    if (end < 0) throw new TableError('Fayl buzilgan');
    const entries = new Map();
    let at = view.getUint32(end + 16, true);
    for (let i = view.getUint16(end + 10, true); i > 0; i--) {
      const nameLength = view.getUint16(at + 28, true);
      const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
      entries.set(name, { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), offset: view.getUint32(at + 42, true) });
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return {
      has: (name) => entries.has(name),
      async text(name) {
        const entry = entries.get(name);
        if (!entry) throw new TableError('Fayl buzilgan');
        const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
        const body = bytes.subarray(start, start + entry.size);
        if (entry.method === 0) return new TextDecoder().decode(body);
        if (entry.method !== 8) throw new TableError('Fayl buzilgan');
        return new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      },
    };
  }

  // ---------- Yozish ----------

  const escape = (text) => String(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  function columnName(index) {
    let name = '';
    for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
    return name;
  }

  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';

  // head: ustun nomlari, rows: qatorlar. Birinchi qator qalin va joyida qotib turadi.
  function build({ name, head, rows }) {
    const table = [head, ...rows];
    const widths = head.map((_, i) => Math.min(50, Math.max(8, ...table.slice(0, 500).map((row) => String(row[i] ?? '').length + 2))));
    const cell = (value, r, c) => {
      const ref = `r="${columnName(c)}${r + 1}"`;
      if (value === null || value === undefined || value === '') return '';
      if (typeof value === 'number') return `<c ${ref} s="${Number.isInteger(value) ? 2 : 3}"><v>${value}</v></c>`;
      return `<c ${ref} t="inlineStr"${r === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
    };
    const sheet = `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
      + `<sheetData>${table.map((row, r) => `<row r="${r + 1}">${row.map((value, c) => cell(value, r, c)).join('')}</row>`).join('')}</sheetData></worksheet>`;
    const title = escape(name.replace(/[\\/?*[\]:]/g, ' ').replace(/ +/g, ' ').trim().slice(0, 31));
    const xf = (font, format) => `<xf numFmtId="${format}" fontId="${font}" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/>`;
    return zip([
      ['[Content_Types].xml', `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
        + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
      ['_rels/.rels', `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="${title}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${PACKAGE}/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>`
        + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders>'
        + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        + `<cellXfs count="4">${xf(0, 0)}${xf(1, 0)}${xf(0, 3)}${xf(0, 4)}</cellXfs>`
        + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
      ['xl/worksheets/sheet1.xml', sheet],
    ]);
  }

  // ---------- O'qish ----------

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const unescape = (text) => text.replace(/&(#x?[\da-f]+|\w+);/gi, (all, code) => {
    if (code[0] !== '#') return ENTITIES[code] ?? all;
    return String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1)));
  });
  // <si> yoki <is> ichidagi matn bo'laklari (o'qilishi <rPh> hisobga olinmaydi)
  const richText = (xml) => [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => unescape(m[1] || '')).join('');
  const attribute = (tag, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? unescape(m[1]) : ''; };
  const columnIndex = (ref) => [...ref.replace(/\d/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

  async function readXlsx(bytes) {
    const files = await unzip(bytes);
    if (!files.has('xl/workbook.xml')) throw new TableError('Bu Excel fayli emas');
    const strip = (xml) => xml.replace(/<(\/?)[a-z]\w*:(?=[a-z])/gi, '<$1'); // <x:row> → <row>
    const workbook = strip(await files.text('xl/workbook.xml'));
    const links = await files.text('xl/_rels/workbook.xml.rels');
    const sheet = workbook.match(/<sheet\b[^>]*>/g).find((tag) => !/\sstate="(hidden|veryHidden)"/.test(tag));
    const id = /\s\w+:id="([^"]*)"/.exec(sheet)[1];
    const target = attribute(links.match(/<Relationship\b[^>]*>/g).find((tag) => attribute(tag, 'Id') === id), 'Target');
    const xml = strip(await files.text(target.startsWith('/') ? target.slice(1) : `xl/${target}`));
    const strings = files.has('xl/sharedStrings.xml')
      ? [...strip(await files.text('xl/sharedStrings.xml')).matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) => richText(m[1] || ''))
      : [];
    const rows = [];
    let next = 0;
    for (const [, tag, body = ''] of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const row = [];
      const at = Number(attribute(tag, 'r')) - 1;
      const index = at >= 0 ? at : next;
      next = index + 1;
      for (const [, attrs, content = ''] of body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attribute(attrs, 'r');
        const type = attribute(attrs, 't');
        const value = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(content);
        let result = '';
        if (type === 'inlineStr') result = richText(content);
        else if (value && type === 's') result = strings[Number(value[1])] ?? '';
        else if (value && (type === '' || type === 'n')) result = Number(value[1]);
        else if (value && type !== 'e') result = unescape(value[1]);
        row[ref ? columnIndex(ref) : row.length] = result;
      }
      rows[index] = Array.from(row, (value) => value ?? '');
    }
    return Array.from(rows, (row) => row || []);
  }

  // Ajratuvchi belgi birinchi qatordan aniqlanadi. Excel'dan nusxalangan jadval ham shu yerda o'qiladi (tab).
  function readText(text) {
    const clean = text.replace(/^\ufeff/, '');
    const first = clean.split(/\r?\n/, 1)[0];
    const mark = ['\t', ';', ','].reduce((best, m) => (first.split(m).length > first.split(best).length ? m : best), '\t');
    const rows = [[]];
    let cell = '';
    let quoted = false;
    const endCell = () => { rows.at(-1).push(cell); cell = ''; };
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (quoted) {
        if (ch !== '"') cell += ch;
        else if (clean[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
      } else if (ch === '"' && cell === '') quoted = true;
      else if (ch === mark) endCell();
      else if (ch === '\n') { endCell(); rows.push([]); } else if (ch !== '\r') cell += ch;
    }
    endCell();
    return rows;
  }

  async function read(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readXlsx(bytes);
    if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new TableError("Bu eski Excel (.xls) fayli. Uni Excel'da oching va \"Saqlash turi\"da .xlsx ni tanlab qayta saqlang");
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1251').decode(bytes); }
    return readText(text);
  }

  return { build, read, readText, TableError };
})();

if (typeof module === 'object') module.exports = Xlsx;
