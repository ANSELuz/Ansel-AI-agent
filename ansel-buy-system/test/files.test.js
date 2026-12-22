'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Code = require('../src/code.js');
const Xlsx = require('../src/xlsx.js');

test('EAN-13: tekshiruv raqami va chiziqlari', () => {
  assert.equal(Code.ean13('400638133393'), '4006381333931');
  assert.equal(Code.isEan13('4006381333931'), true);
  assert.equal(Code.isEan13('4006381333932'), false);
  // Ma'lum namuna: 95 ta modul, chetlarida 101, o'rtasida 01010
  const bits = Code.bitsOf('4006381333931');
  assert.equal(bits, '10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101');
});

test('Code 128: har bir belgi 11 modul, tekshiruv belgisi va to\'xtash chizig\'i bilan', () => {
  const bits = Code.bitsOf('PJJ123C'); // B to'plamida tekshiruv belgisi W (55)
  assert.equal(bits.length, 11 * 9 + 13);
  assert.equal(bits.startsWith('11010010000'), true); // Start B
  assert.equal(bits.slice(-24), '11101000110' + '1100011101011'); // W + Stop
  assert.equal(Code.bitsOf('123456').length, 11 * 5 + 13); // faqat raqam: ikkitadan bitta belgiga
  assert.equal(Code.bitsOf('Стол'), null);
  assert.equal(Code.svg('Стол'), '');
  assert.match(Code.svg('STU-0001'), /^<svg class="barcode" viewBox="0 0 \d+ 40"/);
});

test('Excel fayli: yozilgani aynan o\'qiladi', async () => {
  const rows = [['Stul "Milano" <A&B>', 12, 420000, 2.5], ["O'rta stol", 0, 1450000, ''], ['', 3, 1, '  chetida bo\'sh joy ']];
  const file = Xlsx.build({ name: 'Tovarlar: qoldiq/2026', head: ['Nomi', 'Soni', 'Narxi', 'Izoh'], rows });
  const table = await Xlsx.read(file);
  assert.deepEqual(table[0], ['Nomi', 'Soni', 'Narxi', 'Izoh']);
  assert.deepEqual(table.slice(1).map((row) => [0, 1, 2, 3].map((i) => row[i] ?? '')), rows);
});

test('Excel fayli: siqilgan, umumiy matnlar jadvali va bo\'sh kataklar bilan', async () => {
  // Excel o'zi saqlaydigan ko'rinish: matnlar sharedStrings da, bo'sh kataklar tashlab ketilgan
  const { deflateRawSync } = require('node:zlib');
  const parts = {
    'xl/workbook.xml': '<workbook xmlns:r="x"><sheets><sheet name="Yashirin" sheetId="1" state="hidden" r:id="rId1"/><sheet name="Tovar" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Target="/xl/worksheets/sheet2.xml" Id="rId2"/></Relationships>',
    'xl/sharedStrings.xml': '<sst><si><t>Nomi</t></si><si><r><t>Div</t></r><r><rPr><b/></rPr><t xml:space="preserve">an &amp; kreslo</t></r></si><si><t/></si></sst>',
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Narxi</t></is></c></row>'
      + '<row r="3"><c r="A3" s="4" t="s"><v>1</v></c><c r="B3" s="4"/><c r="C3"><f>1+1</f><v>1.5E6</v></c><c r="D3" t="e"><v>#N/A</v></c></row></sheetData></worksheet>',
  };
  const chunks = [];
  const directory = [];
  let offset = 0;
  for (const [name, text] of Object.entries(parts)) {
    const body = deflateRawSync(Buffer.from(text));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(body.length, 20);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt32LE(offset, 42);
    chunks.push(local, Buffer.from(name), body);
    directory.push(entry, Buffer.from(name));
    offset += 30 + name.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(offset, 16);
  const table = await Xlsx.read(new Blob([...chunks, ...directory, end]));
  assert.deepEqual(table, [['Nomi', '', 'Narxi'], [], ['Divan & kreslo', '', 1500000, '']]);
});

test('CSV va nusxalangan jadval: ajratuvchi va kodlash o\'zi aniqlanadi', async () => {
  assert.deepEqual(Xlsx.readText('Nomi;Soni\r\n"Divan; ""Comfort""";2\r\n'), [['Nomi', 'Soni'], ['Divan; "Comfort"', '2'], ['']]);
  assert.deepEqual(Xlsx.readText('Nomi\tSoni\nStol, katta\t1'), [['Nomi', 'Soni'], ['Stol, katta', '1']]);
  const cp1251 = new Uint8Array([0xd1, 0xf2, 0xee, 0xeb, 0x3b, 0x35]); // "Стол;5"
  assert.deepEqual(await Xlsx.read(new Blob([cp1251])), [['Стол', '5']]);
  await assert.rejects(Xlsx.read(new Blob([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])])), /\.xls/);
});
