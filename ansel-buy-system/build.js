// src/ dagi fayllarni bitta HTML faylga yig'adi: Ansel-Buy-System.html
// Shu fayl dasturning o'zi: internet, server va o'rnatish kerak emas.
//
//   node build.js

const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, 'src');
const OUT = path.join(__dirname, 'Ansel-Buy-System.html');
const { version } = require('./package.json');
const TYPES = { '.png': 'image/png', '.woff2': 'font/woff2' };

function build() {
  const text = (file) => fs.readFileSync(path.join(SRC, file), 'utf8');
  const inline = (file) => `data:${TYPES[path.extname(file)]};base64,${fs.readFileSync(path.join(SRC, file)).toString('base64')}`;
  const css = (file) => text(file).replace(/url\("([\w/-]+\.woff2)"\)/g, (_, font) => `url("${inline(font)}")`);
  return text('index.html')
    .replace('VERSIYA', version)
    .replace(/(src|href)="([\w-]+\.png)"/g, (_, attr, file) => `${attr}="${inline(file)}"`)
    .replace(/<link rel="stylesheet" href="(.+?)">/g, (_, file) => `<style>\n${css(file)}</style>`)
    .replace(/<script src="(.+?)"><\/script>/g, (_, file) => `<script>\n${text(file).replace(/<\/(script)/gi, '<\\/$1')}</script>`);
}

module.exports = { build, OUT };

if (require.main === module) {
  fs.writeFileSync(OUT, build());
  console.log(`${path.basename(OUT)}: ${Math.round(fs.statSync(OUT).size / 1024)} KB`);
}
