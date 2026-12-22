// Tayyor fayl src/ dagi kod bilan bir xil bo'lishi kerak: "node build.js" esdan chiqmasin.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { build, OUT } = require('../build.js');

test('Ansel-BUY-SYSTEM.html yangi', () => {
  assert.ok(fs.readFileSync(OUT, 'utf8') === build(), 'node build.js ni ishga tushiring');
});

test("tayyor fayl internetdan hech narsa olmaydi", () => {
  const html = build();
  const links = html.match(/(?:src|href)="(?!data:|#)[^"$]+"|url\((?!["']?data:)[^)]+\)|\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon/g);
  assert.equal(links, null);
});
