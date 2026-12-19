// Interfeys: o'yin HUD (jon, o'q, hisob, taymer, feed) va menyular (asosiy, xarita, sozlamalar, pauza, natija).
import { WEAPONS, MODES, MAX_HP, RANKS, rankFor, QUALITY } from './config.js';

const $ = (id) => document.getElementById(id);

export class HUD {
  constructor() {
    this.hud = $('hud');
    this.touch = $('touch');
    this.hpFill = $('hpFill');
    this.hpText = $('hpText');
    this.ammo = $('ammo');
    this.res = $('res');
    this.wname = $('wname');
    this.sBlue = $('sBlue');
    this.sRed = $('sRed');
    this.timer = $('timer');
    this.target = $('target');
    this.feed = $('feed');
    this.hit = $('hit');
    this.dmg = $('dmg');
    this.center = $('center');
    this.scope = $('scope');
    this.board = $('board');
    this.mapName = $('mapName');
    this.slots = $('slots');
    this.cache = {};
    this.hitT = 0;
    this.dmgT = 0;
    this.centerT = 0;
    this.feedItems = [];
    this.buildSlots();
  }

  buildSlots() {
    const keys = ['1', '2', '3', '4', '5', '6'];
    const names = ['AK', 'SMG', 'SHOT', 'SNAY', 'PIST', 'PICH'];
    this.slots.innerHTML = keys.map((k, i) => `<span data-slot="${i}"><b>${k}</b>${names[i]}</span>`).join('');
  }

  setVisible(on) {
    this.hud.classList.toggle('hide', !on);
  }

  setTouch(on) {
    this.touch.classList.toggle('hide', !on);
  }

  setMapName(n) {
    this.set(this.mapName, 'map', n);
  }

  set(el, key, value) {
    if (this.cache[key] !== value) {
      this.cache[key] = value;
      el.textContent = value;
    }
  }

  setHp(hp) {
    const v = Math.max(0, Math.round(hp));
    this.set(this.hpText, 'hp', v);
    const pct = Math.max(0, Math.min(100, (v / MAX_HP) * 100));
    this.hpFill.style.width = pct + '%';
    this.hpFill.classList.toggle('low', pct < 30);
  }

  setAmmo(mag, reserve, key) {
    const W = WEAPONS[key];
    this.set(this.wname, 'wname', W.name);
    if (W.melee) {
      this.set(this.ammo, 'ammo', '—');
      this.set(this.res, 'res', '');
    } else {
      this.set(this.ammo, 'ammo', mag);
      this.set(this.res, 'res', '/ ' + reserve);
    }
    this.slots.querySelectorAll('span').forEach((el) => el.classList.remove('on'));
    const idx = ['ak', 'smg', 'shotgun', 'sniper', 'pistol', 'knife'].indexOf(key);
    const el = this.slots.querySelector(`[data-slot="${idx}"]`);
    if (el) el.classList.add('on');
  }

  setScore(blue, red, target) {
    this.set(this.sBlue, 'sb', blue);
    this.set(this.sRed, 'sr', red);
    this.set(this.target, 'target', `${target} ta kill — g'alaba`);
  }

  setTimer(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const r = String(s % 60).padStart(2, '0');
    this.set(this.timer, 'timer', `${m}:${r}`);
  }

  pushFeed(f) {
    const div = document.createElement('div');
    div.className = 'fi';
    if (f.killerIsPlayer) div.classList.add('me');
    if (f.victimIsPlayer) div.classList.add('bad');
    const head = f.head ? ' <i>HEADSHOT</i>' : '';
    div.innerHTML = `<span>${f.killer}</span> <small>${f.weapon}</small>${head} <span>${f.victim}</span>`;
    this.feed.prepend(div);
    this.feedItems.push({ el: div, t: 5 });
    while (this.feed.children.length > 5) this.feed.lastChild.remove();
  }

  hitMarker(head, kill) {
    this.hit.className = 'on' + (head ? ' head' : '') + (kill ? ' kill' : '');
    this.hitT = 0.18;
  }

  flashDamage() {
    this.dmgT = 0.35;
    this.dmg.classList.add('on');
  }

  showCenter(text, t = 1.5) {
    this.center.textContent = text;
    this.center.classList.toggle('hide', !text);
    this.centerT = text ? t : 0;
  }

  scopeOn(on) {
    this.scope.classList.toggle('hide', !on);
    this.hud.classList.toggle('ads', !!on);
  }

  showBoard(on, rows) {
    this.board.classList.toggle('hide', !on);
    if (on && rows) {
      this.board.innerHTML =
        '<div class="bh"><span>O\'yinchi</span><span>K</span><span>O</span></div>' +
        rows.map((r) => `<div class="br ${r.team === 0 ? 'blue' : 'red'} ${r.me ? 'me' : ''}"><span>${r.name}</span><span>${r.kills}</span><span>${r.deaths}</span></div>`).join('');
    }
  }

  update(dt) {
    if (this.hitT > 0) {
      this.hitT -= dt;
      if (this.hitT <= 0) this.hit.className = '';
    }
    if (this.dmgT > 0) {
      this.dmgT -= dt;
      if (this.dmgT <= 0) this.dmg.classList.remove('on');
    }
    if (this.centerT > 0) {
      this.centerT -= dt;
      if (this.centerT <= 0) this.showCenter('', 0);
    }
    for (let i = this.feedItems.length - 1; i >= 0; i--) {
      const it = this.feedItems[i];
      it.t -= dt;
      if (it.t <= 0) {
        it.el.remove();
        this.feedItems.splice(i, 1);
      } else if (it.t < 1) {
        it.el.style.opacity = String(it.t);
      }
    }
  }
}

export class UI {
  constructor(onAction) {
    this.el = $('screen');
    this.current = 'main';
    this.lastData = null;
    this.handler = onAction;
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || b.tagName === 'INPUT') return;
      e.preventDefault();
      this.handler(b.dataset.act, b.dataset);
    });
    // Sichqoncha bilan bosh menyu paneli 3D'da og'adi (sensorli qurilmada o'zgarmaydi)
    this.el.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const panel = this.el.querySelector('.panel.main');
      if (!panel) return;
      const nx = e.clientX / window.innerWidth - 0.5;
      const ny = e.clientY / window.innerHeight - 0.5;
      panel.style.setProperty('--ry', (nx * 10).toFixed(2) + 'deg');
      panel.style.setProperty('--rx', (-ny * 7).toFixed(2) + 'deg');
    });
    this.el.addEventListener('input', (e) => {
      if (e.target.dataset && e.target.dataset.act === 'sens') this.handler('sens', { value: e.target.value });
    });
  }

  show(name, data = {}) {
    this.current = name;
    this.lastData = data;
    this.el.classList.remove('hide');
    this.el.innerHTML = this.render(name, data);
  }

  hide() {
    this.el.classList.add('hide');
    this.el.innerHTML = '';
  }

  render(name, d) {
    switch (name) {
      case 'main': return this.mainHtml(d.profile);
      case 'maps': return this.mapsHtml(d.mode);
      case 'settings': return this.settingsHtml(d.profile, d.from);
      case 'pause': return this.pauseHtml();
      case 'end': return this.endHtml(d);
      case 'help': return this.helpHtml();
      default: return '';
    }
  }

  mainHtml(p) {
    const rank = rankFor(p.rp);
    const idx = RANKS.indexOf(rank);
    const next = RANKS[idx + 1];
    const from = rank.min;
    const to = next ? next.min : rank.min + 500;
    const pct = next ? Math.min(100, ((p.rp - from) / (to - from)) * 100) : 100;
    const kd = p.deaths ? (p.kills / p.deaths).toFixed(2) : p.kills.toFixed(2);
    return `
      <div class="panel main">
        <h1>SHOTER <span>GAME</span></h1>
        <p class="sub">3D jang maydoni · Android</p>
        <div class="card rank">
          <div class="rname" style="color:${rank.color}">${rank.name}</div>
          <div class="rp">${p.rp} RP</div>
          <div class="bar"><i style="width:${pct}%;background:${rank.color}"></i></div>
          <div class="stats">G'alaba: ${p.wins} · Mag'lubiyat: ${p.losses} · K/D: ${kd}</div>
        </div>
        <div class="btns">
          <button class="btn big" data-act="maps" data-mode="casual">Oddiy o'yin</button>
          <button class="btn big gold" data-act="maps" data-mode="ranked">Reytingli o'yin</button>
          <div class="row">
            <button class="btn" data-act="settings" data-from="main">Sozlamalar</button>
            <button class="btn" data-act="help">Boshqaruv</button>
          </div>
        </div>
        <p class="foot">Versiya 1.0 · Botlarga qarshi o'ynang</p>
      </div>`;
  }

  mapsHtml(mode) {
    const m = MODES[mode];
    const maps = [
      { id: 'shahar', name: 'Shahar', desc: 'Shahar ko\'chalari, binolar va to\'siqlar. Yaqin masofali jang.', color: '#5f9fd8' },
      { id: 'cho', name: "Cho'l", desc: 'Ochiq qum maydoni, konteynerlar va toshlar. Uzoq masofali jang.', color: '#d9a35a' },
    ];
    return `
      <div class="panel">
        <h2>${m.name}</h2>
        <p class="sub">${m.desc}</p>
        <p class="sub small">Xaritani tanlang (2 xil xarita)</p>
        <div class="maps">
          ${maps.map((x) => `
            <button class="mapcard" data-act="play" data-mode="${mode}" data-map="${x.id}" style="--c:${x.color}">
              <div class="mimg" data-mimg="${x.id}"></div>
              <b>${x.name}</b>
              <small>${x.desc}</small>
            </button>`).join('')}
        </div>
        <div class="row"><button class="btn" data-act="main">Orqaga</button></div>
      </div>`;
  }

  // Xarita kartochkasiga 3D oldindan ko'rinish (rasm URL)
  setPreview(id, url) {
    const el = this.el.querySelector(`[data-mimg="${id}"]`);
    if (el) el.style.backgroundImage = `url(${url})`;
  }

  settingsHtml(p, from) {
    const s = p.settings;
    const qbtns = Object.keys(QUALITY).map((k) =>
      `<button class="seg ${s.quality === k ? 'on' : ''}" data-act="quality" data-val="${k}">${QUALITY[k].name}</button>`).join('');
    return `
      <div class="panel">
        <h2>Sozlamalar</h2>
        <div class="set">
          <label>Grafika sifati</label>
          <div class="segs">${qbtns}</div>
          <small class="hint">Yuqori sifat — soyalar, muhit aksi va yuqori aniqlik. Past qurilmalarda "Past" tanlang.</small>
        </div>
        <div class="set">
          <label>Sezgirlik: <b id="sensVal">${s.sens.toFixed(1)}</b></label>
          <input type="range" min="0.3" max="2" step="0.1" value="${s.sens}" data-act="sens">
        </div>
        <div class="set">
          <label>Ovoz</label>
          <div class="segs"><button class="seg ${s.sound ? 'on' : ''}" data-act="sound">${s.sound ? 'Yoqilgan' : "O'chirilgan"}</button></div>
        </div>
        <div class="row"><button class="btn" data-act="back" data-from="${from}">Orqaga</button></div>
      </div>`;
  }

  pauseHtml() {
    return `
      <div class="panel">
        <h2>Pauza</h2>
        <div class="btns">
          <button class="btn big" data-act="resume">Davom etish</button>
          <button class="btn" data-act="settings" data-from="pause">Sozlamalar</button>
          <button class="btn" data-act="help">Boshqaruv</button>
          <button class="btn danger" data-act="menu">Menyuga chiqish</button>
        </div>
      </div>`;
  }

  endHtml(d) {
    const r = d.result;
    const title = r.winner === 0 ? "G'alaba!" : r.winner === 1 ? 'Mag\'lubiyat' : 'Durang';
    const cls = r.winner === 0 ? 'win' : r.winner === 1 ? 'lose' : '';
    const kd = r.deaths ? (r.kills / r.deaths).toFixed(2) : r.kills.toFixed(2);
    let rp = '';
    if (d.ranked) {
      const sign = d.delta > 0 ? '+' : '';
      const tier = d.rankChanged ? `<div class="tier">Yangi daraja: <b style="color:${d.rank.color}">${d.rank.name}</b></div>` : '';
      rp = `<div class="rpd ${d.delta >= 0 ? 'up' : 'down'}">${sign}${d.delta} RP</div><div class="sub small">Jami: ${d.rp} RP · ${d.rank.name}</div>${tier}`;
    }
    return `
      <div class="panel end ${cls}">
        <h2>${title}</h2>
        <div class="score"><span class="blue">${r.blue}</span> : <span class="red">${r.red}</span></div>
        <div class="stats2">
          <div><b>${r.kills}</b><small>Kill</small></div>
          <div><b>${r.deaths}</b><small>O'lim</small></div>
          <div><b>${kd}</b><small>K/D</small></div>
        </div>
        ${rp}
        <div class="btns">
          <button class="btn big gold" data-act="again">Qayta o'ynash</button>
          <button class="btn" data-act="menu">Menyu</button>
        </div>
      </div>`;
  }

  helpHtml() {
    return `
      <div class="panel help">
        <h2>Boshqaruv</h2>
        <div class="cols">
          <div>
            <h3>Android (sensorli ekran)</h3>
            <ul>
              <li>Chapda: harakat joystick'i</li>
              <li>O'ngda: ekranni suring — qarash</li>
              <li>OTISH: o'q uzish (ushlab turing)</li>
              <li>ZOOM: nishonga olish (yoqish/o'chirish)</li>
              <li>SAKRASH, O'QLASH, QUROL: tugmalar</li>
              <li>1–6 raqamlar (kompyuterda) — qurol tanlash</li>
            </ul>
          </div>
          <div>
            <h3>Kompyuter</h3>
            <ul>
              <li>W A S D — harakat, Shift — yugurish</li>
              <li>Sichqoncha — qarash, chap tugma — otish</li>
              <li>O'ng tugma — nishon, R — o'qlash, Probel — sakrash</li>
              <li>1–6 — qurol, Q — keyingi qurol, Tab — natijalar</li>
              <li>Esc — pauza</li>
            </ul>
          </div>
        </div>
        <div class="row"><button class="btn" data-act="back" data-from="main">Orqaga</button></div>
      </div>`;
  }
}

export { rankFor, RANKS };
