// iPhone uchun sayt varianti: xuddi o'sha dastur + bosh ekranga qo'shish va internetsiz ochilish uchun fayllar.
//
//   node web/build.js [papka]        odatda web/out
//
// Papkani https manzilga qo'yish kerak. Saytda faqat dasturning o'zi bor, do'kon yozuvlari har telefonning o'zida qoladi.

const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { build } = require('../build.js');

const HERE = __dirname;
const OUT = path.resolve(process.argv[2] || path.join(HERE, 'out'));

const HEAD = `
  <link rel="manifest" href="manifest.webmanifest">
  <link rel="apple-touch-icon" href="icon-180.png">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="Ansel Buy">
  <meta name="format-detection" content="telephone=no">
  <script>if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});</script>
</head>`;

fs.mkdirSync(OUT, { recursive: true });
const files = { 'index.html': build().replace('\n</head>', () => HEAD) };
for (const name of ['manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png']) files[name] = fs.readFileSync(path.join(HERE, name));
const hash = createHash('sha256');
for (const text of Object.values(files)) hash.update(text);
files['sw.js'] = fs.readFileSync(path.join(HERE, 'sw.js'), 'utf8').replace('VERSIYA', hash.digest('hex').slice(0, 12));
for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(OUT, name), text);
console.log(`${OUT}: ${Object.keys(files).join(', ')}`);
