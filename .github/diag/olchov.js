// Vaqtinchalik: iPhone'da klaviatura ochilganda ekran o'lchamlari qanday o'zgarishini yozib boradi
(() => {
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:0;top:0;width:1px;visibility:hidden;pointer-events:none';
  const edge = document.createElement('div');
  edge.style.cssText = 'position:fixed;left:0;top:0;bottom:0;width:1px;visibility:hidden;pointer-events:none';
  const safe = document.createElement('div');
  safe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
  const r1 = (n) => Math.round(n * 10) / 10;
  const unit = (u) => { probe.style.height = `100${u}`; return r1(probe.getBoundingClientRect().height); };
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(r1).join(' '); };
  let last = '';
  const look = (why) => {
    if (!document.body) return;
    if (!probe.isConnected) document.documentElement.append(probe, edge, safe);
    const v = window.visualViewport;
    const d = document.querySelector('dialog[open]');
    const f = document.activeElement;
    const s = getComputedStyle(safe);
    const now = {
      inner: innerHeight, client: document.documentElement.clientHeight, screen: screen.height, vv: [v.height, v.offsetTop, v.pageTop, v.scale].map(r1).join(' '),
      vh: unit('vh'), dvh: unit('dvh'), svh: unit('svh'), lvh: unit('lvh'), fixed: rect(edge), scrollY: r1(scrollY), doc: document.documentElement.scrollHeight,
      safe: `${s.paddingTop} ${s.paddingBottom}`, dlg: rect(d), body: rect(d && d.querySelector('.dlg-body')), foot: rect(d && d.querySelector('footer')),
      focus: f && (f.name || f.id || f.tagName), at: rect(f), tabs: rect(document.querySelector('#tabs')),
      seen: document.documentElement.getAttribute('style'), cls: document.documentElement.className,
    };
    const text = JSON.stringify(now);
    if (text === last) return;
    last = text;
    fetch('/olchov', { method: 'POST', body: JSON.stringify({ page: location.pathname, why, ...now }) }).catch(() => {});
  };
  setInterval(() => look('vaqt'), 400);
  for (const name of ['resize', 'scroll']) window.visualViewport.addEventListener(name, () => look(`vv ${name}`));
  window.addEventListener('resize', () => look('resize'));
  document.addEventListener('focusin', () => look('focusin'));
})();
