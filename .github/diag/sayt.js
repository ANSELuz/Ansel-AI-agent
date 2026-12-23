// Vaqtinchalik: node .github/diag/sayt.js <papka> — hozirgi dastur (/buy/) va tuzatish variantlari (/a/, /b/)
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const out = path.resolve(process.argv[2]);
const measure = fs.readFileSync(path.join(__dirname, 'olchov.js'), 'utf8');
const VARIANTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'variantlar.json'), 'utf8'));
for (const [name, { title, css = '', js = '' }] of Object.entries(VARIANTS)) {
  const folder = path.join(out, name);
  execFileSync('node', [path.join(__dirname, '../../ansel-buy-system/web/build.js'), folder], { stdio: 'inherit' });
  const file = path.join(folder, 'index.html');
  const html = fs.readFileSync(file, 'utf8')
    .replace('content="Ansel Buy">', () => `content="${title}">`)
    .replace('\n</head>', () => `\n<style>${css}</style>\n<script>${js}\n${measure}</script>\n</head>`);
  fs.writeFileSync(file, html);
  const manifest = path.join(folder, 'manifest.webmanifest'); // belgi ostidagi nom shundan olinadi
  fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('"Ansel Buy System"', `"${title}"`).replace('"Ansel Buy"', `"${title}"`));
}
