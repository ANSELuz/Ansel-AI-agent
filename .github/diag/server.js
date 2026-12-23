// Vaqtinchalik: sinov serveri + o'lchovlarni faylga yozish
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const [folder, port, out] = process.argv.slice(2);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
http.createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://sayt');
  if (pathname === '/olchov') {
    let body = '';
    request.on('data', (part) => { body += part; });
    request.on('end', () => { fs.appendFileSync(out, `${new Date().toISOString().slice(11, 23)} ${body}\n`); response.writeHead(204).end(); });
    return;
  }
  const file = path.join(folder, path.normalize(pathname.endsWith('/') ? `${pathname}index.html` : pathname));
  if (!fs.existsSync(file)) { response.writeHead(404).end(); return; }
  response.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(fs.readFileSync(file));
}).listen(Number(port));
