// Safari dvigatelida (WebKitGTK) hamma sahifa enini va undagi hamma oynani o'lchaydi: oyna ko'rinishi va ekranga
// sig'ishi kerak. Linux'da ishlaydi: apt-get install webkit2gtk-driver xvfb
//
//   node web/test/webkit.js [eni] [bo'yi] [port] [rasmlar papkasi]
const { spawn } = require('node:child_process'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const [w = '375', h = '647', port = '7001', out = ''] = process.argv.slice(2);
const FRAME = '<!doctype html><body style="margin:0"><iframe id="f" style="border:0"></iframe>';
const site = http.createServer((request, response) => {
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(request.url === '/' ? FRAME : fs.readFileSync(path.join(__dirname, '../../Ansel-Buy-System.html')));
}).listen(Number(port) + 500);
const wd = spawn('xvfb-run', ['-a', '-s', '-screen 0 1200x1000x24', 'WebKitWebDriver', `--port=${port}`], { stdio: 'ignore', detached: true, env: { ...process.env, WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: '1', LIBGL_ALWAYS_SOFTWARE: '1', no_proxy: '*' } });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const d = async (m, u, b) => { const { value } = await (await fetch(`http://127.0.0.1:${port}${u}`, { method: m, body: b && JSON.stringify(b) })).json(); if (value && value.error) throw new Error(`${u} ${value.error} ${value.message}`); return value; };
(async () => {
  let s; for (let i = 0; i < 20 && !s; i++) { await sleep(500); try { s = await d('POST', '/session', { capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary: '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', args: ['--automation'] } } } }); } catch (e) { if (i === 19) throw e; } }
  const at = `/session/${s.sessionId}`; const js = (script, ...args) => d('POST', `${at}/execute/sync`, { script, args });
  console.log(`${w}x${h}`, s.capabilities.browserName, s.capabilities.browserVersion);
  await d('POST', `${at}/url`, { url: `http://127.0.0.1:${+port + 500}/` });
  await js(`f.style.width=arguments[0]+'px';f.style.height=arguments[1]+'px';f.src='/dastur'`, w, h); await sleep(2500);
  const id = await js('return f'); await d('POST', `${at}/frame`, { id });
  await js(`document.documentElement.classList.add('touch');const b=document.querySelector('[data-act="start-demo"]');if(b)b.click();`); await sleep(1500);
  const shot = async (n) => { if (!out) return; await d('POST', `${at}/frame`, { id: null }); fs.writeFileSync(path.join(out, `webkit-${w}-${n}.png`), Buffer.from(await d('GET', `${at}/element/${Object.values(id)[0]}/screenshot`), 'base64')); await d('POST', `${at}/frame`, { id }); };
  const pages = await js(`return Object.keys(App.pages).filter((n)=>!['tovar','hujjat','mijoz','yetkazuvchi'].includes(n)).concat('tovar-'+[...App.state.products.keys()][0],'mijoz-'+[...App.state.customers.keys()][0],'yetkazuvchi-'+[...App.state.suppliers.keys()][0],'hujjat-'+[...App.state.docs.keys()][0])`);
  const seen = new Set(); let n = 0, bad = 0;
  for (const p of pages) {
    await js('App.go(arguments[0])', p); await sleep(150);
    const wide = await js(`const W=innerWidth;const o=document.documentElement.scrollWidth-W;if(o<=0)return '';return o+' '+[...document.querySelectorAll('main *')].filter((el)=>{if(el.getBoundingClientRect().right<=W+1)return false;for(let u=el.parentElement;u&&u!==document.body;u=u.parentElement)if(getComputedStyle(u).overflowX!=='visible')return false;return true}).slice(0,5).map((el)=>el.tagName+'.'+el.className+' '+Math.round(el.getBoundingClientRect().right)+' '+el.textContent.trim().slice(0,30)).join('; ')`);
    if (wide) { bad++; console.log('KENG', p, wide); await shot(`keng-${p.slice(0, 12)}`); }
    const count = await js(`return document.querySelectorAll('main [data-act]').length`);
    for (let i = 0; i < count; i++) {
      const act = await js(`const el=document.querySelectorAll('main [data-act]')[arguments[0]];return el&&el.dataset.act`, i);
      if (!act || seen.has(act) || /demo|exit|install|start/.test(act)) continue; seen.add(act);
      await js(`document.querySelectorAll('main [data-act]')[arguments[0]].click()`, i); await sleep(180);
      const r = await js(`const D=[...document.querySelectorAll('dialog[open]')].pop();if(!D)return null;const q=(e)=>{if(!e)return null;const r=e.getBoundingClientRect();return [r.top,r.bottom,r.height].map(Math.round)};const b=D.querySelector('.dlg-body');return {title:D.querySelector('h2').textContent,cls:D.className,d:q(D),b:q(b),need:b.scrollHeight,foot:q(D.querySelector('footer')),H:innerHeight,wide:b.scrollWidth-b.clientWidth}`);
      if (r) { n++; const ok = r.d[2] > 100 && r.d[0] >= 0 && r.d[1] <= r.H + 1 && r.b[2] >= Math.min(r.need, r.H * 0.5) - 1 && (!r.foot || r.foot[1] <= r.H + 1) && r.wide <= 0; if (!ok) { bad++; console.log('XATO', act, JSON.stringify(r)); } if (!ok || /product-edit|customer-edit|sale/.test(act)) await shot(`oyna-${act}`); }
      await js(`while(UI.topDialog())UI.topDialog().close()`);
      if (await js('return location.hash') !== `#${p}`) { await js('App.go(arguments[0])', p); await sleep(150); }
    }
  }
  process.exitCode = bad ? 1 : 0;
  console.log(`${w}: ${pages.length} sahifa, ${n} oyna, ${bad} xato`);
  await d('DELETE', at);
})()
.catch((e) => { process.exitCode = 1; console.log('YIQILDI', w, e.message); }).finally(() => { site.close(); try { process.kill(-wd.pid); } catch {} process.exit(); });
