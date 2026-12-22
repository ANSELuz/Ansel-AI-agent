// src/ dagi fayllarni bitta HTML faylga yig'adi: Ansel-BUY-SYSTEM.html
// Shu fayl dasturning o'zi: internet, server va o'rnatish kerak emas.
//
//   node build.js

const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, 'src');
const OUT = path.join(__dirname, 'Ansel-BUY-SYSTEM.html');

function build() {
  const text = (file) => fs.readFileSync(path.join(SRC, file), 'utf8');
  const image = (file) => `data:image/png;base64,${fs.readFileSync(path.join(SRC, file)).toString('base64')}`;
  return text('index.html')
    .replace(/(src|href)="([\w-]+\.png)"/g, (_, attr, file) => `${attr}="${image(file)}"`)
    .replace(/<link rel="stylesheet" href="(.+?)">/g, (_, file) => `<style>\n${text(file)}</style>`)
    .replace(/<script src="(.+?)"><\/script>/g, (_, file) => `<script>\n${text(file).replace(/<\/(script)/gi, '<\\/$1')}</script>`);
}

module.exports = { build, OUT };

if (require.main === module) {
  fs.writeFileSync(OUT, build());
  console.log(`${path.basename(OUT)}: ${Math.round(fs.statSync(OUT).size / 1024)} KB`);
}
