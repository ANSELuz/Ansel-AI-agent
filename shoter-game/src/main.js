// Shoter Game — kirish nuqtasi: sahna, asosiy sikl, menyu oqimi va o'yin holati.
import * as THREE from 'three';
import { MAPS, buildMap, disposeMap, renderMapPreview } from './maps.js';
import { Showcase } from './showcase.js';
import { Match } from './match.js';
import { ViewModel } from './weapons.js';
import { Input } from './input.js';
import { HUD, UI } from './ui.js';
import { loadProfile, saveProfile } from './storage.js';
import { initAudio, resumeAudio, setSoundEnabled } from './audio.js';
import { QUALITY, WEAPONS, MODES, EYE_HEIGHT, rankFor } from './config.js';
import { initAssets, loadXbot } from './assets.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

const BASE_FOV = 75;
const canvas = document.getElementById('c');
const errBox = document.getElementById('error');
const touchMode = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function fail(msg) {
  errBox.textContent = msg;
  errBox.classList.remove('hide');
}

function boot() {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    fail("3D grafika (WebGL) ishga tushmadi. Qurilmangizda WebGL yoqilganini tekshiring.");
    return;
  }

  initAssets(renderer);
  loadXbot().catch((e) => console.warn('Xbot yuklanmadi, zaxira model ishlatiladi', e));

  const profile = loadProfile();
  setSoundEnabled(profile.settings.sound);

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.05, 400);
  camera.rotation.order = 'YXZ';
  scene.add(camera);
  const viewmodel = new ViewModel(camera);
  viewmodel.root.visible = false;
  const showcase = new Showcase(scene); // menyu foni: 3D jamoalar va uchqunlar

  const input = new Input();
  input.bindKeyboardMouse(canvas);
  if (touchMode) input.bindTouch(document.getElementById('touch'));
  const hud = new HUD();

  let ui = null;
  let state = 'menu'; // menu | playing | paused | ended
  let match = null;
  let mapInfo = null;
  let lastMode = 'casual';
  let lastMap = 'shahar';
  let settingsFrom = 'main';
  let fovCur = BASE_FOV;
  let last = performance.now();

  // ---- Grafika / o'lcham ----
  let composer = null; // yuqori sifatda: bloom + tone mapping (EffectComposer); boshqalarda to'g'ridan-to'g'ri chizish

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    if (composer) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
    }
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function setupComposer(on) {
    if (composer) {
      composer.dispose?.();
      composer = null;
    }
    if (!on) return;
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(4, 4), 0.18, 0.4, 0.95));
    composer.addPass(new OutputPass());
  }

  function applyQuality() {
    const q = QUALITY[profile.settings.quality] || QUALITY.mid;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.pixelRatio));
    renderer.shadowMap.enabled = q.shadows;
    setupComposer(!!q.bloom);
    resize();
  }

  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 150));

  // ---- Sichqoncha qulfi (kompyuter) ----
  function lockPointer() {
    if (touchMode) return;
    try {
      if (!document.pointerLockElement) canvas.requestPointerLock();
    } catch (e) { /* ruxsat yo'q bo'lsa — jim */ }
  }

  function unlockPointer() {
    try {
      if (document.pointerLockElement) document.exitPointerLock();
    } catch (e) { /* jim */ }
  }

  document.addEventListener('pointerlockchange', () => {
    if (!document.pointerLockElement && state === 'playing') pause();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state === 'playing') pause();
  });
  input.on('lock', () => {
    if (state === 'playing') lockPointer();
  });

  // ---- O'yin oqimi ----
  function startMatch(mode, mapId) {
    initAudio();
    resumeAudio();
    lastMode = mode;
    lastMap = mapId;
    showcase.setActive(false);
    if (match) {
      match.dispose();
      match = null;
    }
    if (mapInfo) {
      disposeMap(scene, mapInfo);
      mapInfo = null;
    }
    const map = MAPS[mapId] || MAPS.shahar;
    const q = QUALITY[profile.settings.quality] || QUALITY.mid;
    mapInfo = buildMap(scene, renderer, map, profile.settings.quality);
    const rank = rankFor(profile.rp);

    match = new Match({
      scene,
      map,
      mode,
      rank,
      shadows: q.shadows,
      events: {
        feed: (f) => hud.pushFeed(f),
        hit: (head, kill) => hud.hitMarker(head, kill),
        damaged: () => hud.flashDamage(),
        died: () => hud.showCenter('Siz o\'ldingiz', 1.2),
        respawnTick: (s) => hud.showCenter(`Qayta tirilish: ${s}`, 0.2),
        respawned: () => hud.showCenter('', 0),
        heal: () => hud.showCenter('+35 jon', 1),
        shot: (W) => {
          viewmodel.kick(W.recoil);
          viewmodel.ejectCasing();
        },
        end: (res) => onEnd(res),
      },
    });

    viewmodel.root.visible = true;
    viewmodel.setWeapon(match.player.weapon);
    fovCur = BASE_FOV;
    hud.setMapName(`${map.name} · ${MODES[mode].name}`);
    hud.setTouch(touchMode);
    hud.setVisible(true);
    hud.showCenter('');
    ui.hide();
    state = 'playing';
    lockPointer();
  }

  function onEnd(res) {
    state = 'ended';
    unlockPointer();
    const beforeRank = rankFor(profile.rp);
    let delta = 0;
    profile.matches += 1;
    profile.kills += res.kills;
    profile.deaths += res.deaths;
    if (res.winner === 0) profile.wins += 1;
    else if (res.winner === 1) profile.losses += 1;
    else profile.draws += 1;
    if (res.mode === 'ranked') {
      const kd = res.kills - res.deaths;
      if (res.winner === 0) delta = 20 + clamp(kd, 0, 10);
      else if (res.winner === 1) delta = -Math.max(6, 16 - res.kills);
      profile.rp = Math.max(0, profile.rp + delta);
    }
    saveProfile(profile);
    const rank = rankFor(profile.rp);
    hud.setVisible(false);
    hud.setTouch(false);
    hud.showBoard(false);
    ui.show('end', {
      result: res,
      ranked: res.mode === 'ranked',
      delta,
      rp: profile.rp,
      rank,
      rankChanged: rank !== beforeRank,
    });
  }

  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    unlockPointer();
    hud.setVisible(false);
    hud.setTouch(false);
    ui.show('pause');
  }

  function resume() {
    if (state !== 'paused') return;
    state = 'playing';
    ui.hide();
    hud.setVisible(true);
    hud.setTouch(touchMode);
    lockPointer();
  }

  function toMenu() {
    if (match) {
      match.dispose();
      match = null;
    }
    state = 'menu';
    unlockPointer();
    viewmodel.root.visible = false;
    hud.setVisible(false);
    hud.setTouch(false);
    hud.showBoard(false);
    // Menyu foni: "Shahar" xaritasi va 3D jamoalar sahnasi
    if (mapInfo) disposeMap(scene, mapInfo);
    mapInfo = buildMap(scene, renderer, MAPS.shahar, profile.settings.quality);
    showcase.setActive(true);
    ui.show('main', { profile });
  }

  // ---- Menyu harakatlari ----
  ui = new UI((act, d) => {
    initAudio();
    resumeAudio();
    switch (act) {
      case 'main':
        ui.show('main', { profile });
        break;
      case 'maps':
        ui.show('maps', { mode: d.mode });
        renderPreviews();
        break;
      case 'play':
        startMatch(d.mode, d.map);
        break;
      case 'help':
        ui.show('help');
        break;
      case 'settings':
        settingsFrom = d.from || 'main';
        ui.show('settings', { profile, from: settingsFrom });
        break;
      case 'back':
        if (d.from === 'pause') ui.show('pause');
        else ui.show('main', { profile });
        break;
      case 'quality':
        profile.settings.quality = d.val;
        saveProfile(profile);
        applyQuality();
        ui.show('settings', { profile, from: settingsFrom });
        break;
      case 'sound':
        profile.settings.sound = !profile.settings.sound;
        setSoundEnabled(profile.settings.sound);
        saveProfile(profile);
        ui.show('settings', { profile, from: settingsFrom });
        break;
      case 'sens': {
        if (d.value === undefined) break;
        profile.settings.sens = parseFloat(d.value);
        saveProfile(profile);
        const lbl = document.getElementById('sensVal');
        if (lbl) lbl.textContent = profile.settings.sens.toFixed(1);
        break;
      }
      case 'resume':
        resume();
        break;
      case 'menu':
        toMenu();
        break;
      case 'again':
        startMatch(lastMode, lastMap);
        break;
      default:
        break;
    }
  });

  // Android "Orqaga" tugmasi (MainActivity chaqiradi)
  window.handleBack = () => {
    if (state === 'playing') {
      pause();
      return 'ok';
    }
    if (state === 'paused' || state === 'ended') {
      toMenu();
      return 'ok';
    }
    if (ui.current !== 'main') {
      ui.show('main', { profile });
      return 'ok';
    }
    return 'exit';
  };

  // ---- Har kadr ----
  // Xarita kartochkalari uchun 3D oldindan ko'rinishlar: bir marta yaratiladi va keshlanadi
  const previewCache = new Map();
  function renderPreviews() {
    // Avval menyu chizilsin, keyin renderlansin (interfeys qotib qolmasin)
    setTimeout(async () => {
      for (const id of Object.keys(MAPS)) {
        if (!previewCache.has(id)) previewCache.set(id, renderMapPreview(MAPS[id]));
        ui.setPreview(id, await previewCache.get(id));
      }
    }, 30);
  }

  function boardRows() {
    return match.actors
      .map((a) => ({ name: a.name, team: a.team, kills: a.kills, deaths: a.deaths, me: a.isPlayer }))
      .sort((x, y) => y.kills - x.kills);
  }

  function updateCamera(dt) {
    const p = match.player;
    camera.position.set(p.x, p.y + EYE_HEIGHT, p.z);
    camera.rotation.set(p.pitch, p.yaw, 0);
    const W = WEAPONS[p.weapon];
    const targetFov = p.ads && W.adsFov ? W.adsFov : BASE_FOV;
    fovCur += (targetFov - fovCur) * Math.min(1, dt * 10);
    if (Math.abs(camera.fov - fovCur) > 0.01) {
      camera.fov = fovCur;
      camera.updateProjectionMatrix();
    }
    viewmodel.setWeapon(p.weapon);
    const scoped = p.ads && W.scope;
    viewmodel.root.visible = p.alive && !scoped;
    const sp = Math.hypot(p.vx, p.vz);
    const reloadP = p.reloadT > 0 && W.reload ? 1 - p.reloadT / W.reload : -1;
    viewmodel.update(dt, { ads: p.ads, moving: sp > 1, sprint: sp > 7, reloadP });
    hud.scopeOn(scoped);
  }

  function updateHud() {
    const p = match.player;
    hud.setHp(p.alive ? p.hp : 0);
    const s = p.ammo[p.weapon];
    hud.setAmmo(s.mag, s.reserve, p.weapon);
    hud.setScore(match.teamKills[0], match.teamKills[1], match.killTarget);
    hud.setTimer(match.timeLeft);
  }

  function frame(now) {
    const dt = Math.min(1 / 30, Math.max(0.001, (now - last) / 1000));
    last = now;

    if (match && state === 'playing') {
      const p = match.player;
      const adsMul = p.ads ? 0.55 : 1;
      const inp = input.snapshot(profile.settings.sens * 0.0024 * adsMul);
      if (inp.pause) {
        pause();
      } else {
        p.yaw -= inp.lookX;
        p.pitch = clamp(p.pitch - inp.lookY, -1.45, 1.45);
        match.update(dt, inp);
      }
      hud.showBoard(state === 'playing' && inp.tab, state === 'playing' && inp.tab ? boardRows() : null);
    } else if (match) {
      input.snapshot(0); // pauzada/tugaganda bosilishlarni yig'ib tashlaymiz
    }

    if (match) {
      updateCamera(dt);
      if (state === 'playing' || state === 'paused' || state === 'ended') updateHud();
    } else {
      // Menyu foni: 3D jamoalar sahnasi va aylanuvchi kamera
      showcase.update(dt, now / 1000, camera);
    }

    hud.update(dt);
    if (composer) composer.render();
    else renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }

  // Boshlang'ich holat
  applyQuality();
  mapInfo = buildMap(scene, renderer, MAPS.shahar, profile.settings.quality);
  ui.show('main', { profile });
  requestAnimationFrame(frame);
}

if (!canvas) {
  fail('Canvas topilmadi.');
} else {
  boot();
}
