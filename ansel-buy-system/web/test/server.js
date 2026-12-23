// Sinov uchun kichik sayt serveri: node web/test/server.js <papka> <port> <belgi fayli>
// Belgi fayli paydo bo'lsa, server javob bermay qo'yadi: telefonda "internet yo'q" holati.

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const [folder, port, offline] = process.argv.slice(2);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

http.createServer((request, response) => {
  if (offline && fs.existsSync(offline)) { request.socket.destroy(); return; }
  const { pathname } = new URL(request.url, 'http://sayt');
  const file = path.join(folder, path.normalize(pathname.endsWith('/') ? `${pathname}index.html` : pathname));
  if (!fs.existsSync(file)) { response.writeHead(404).end(); return; }
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'max-age=600' }).end(fs.readFileSync(file));
}).listen(Number(port), () => console.log(`http://localhost:${port}`));
