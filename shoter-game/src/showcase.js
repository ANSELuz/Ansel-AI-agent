// Menyu fonidagi 3D sahna: ikki jamoa (ko'k va qizil) bir-biriga qarab turadi, uchqunlar uchadi,
// kamera esa sekin aylanadi. Xbot yuklanmaguncha sahna quruvchisi kutadi (zaxira modelsiz qurilmaydi).
import * as THREE from 'three';
import { buildCharacter } from './models.js';
import { xbotReady } from './assets.js';

const TARGET = new THREE.Vector3(0, 1.2, 0);
// Sahna ekran kengligining qanchasiga chapga surilishi (o'ngda bosh menyu paneli turadi)
const SHIFT = 0.4;
const EMBERS = 170;
const CEILING = 6.5;

// [jamoa, x, z] — har bir jamoa o'z qarshisidagi "dushman" tomonga qaraydi
const SQUAD = [
  [0, -2.6, -0.7],
  [0, -1.5, 1.1],
  [1, 2.6, 0.7],
  [1, 1.5, -1.1],
];

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,240,200,1)');
  grd.addColorStop(0.35, 'rgba(255,200,120,0.5)');
  grd.addColorStop(1, 'rgba(255,160,60,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Showcase {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'showcase';
    scene.add(this.group);
    this.views = [];
    this.built = false;
    this.active = true;
    this.camera = null;

    // Uchqunlar (additiv zarrachalar): bitta Points — bitta chizish chaqiruvi
    const pos = new Float32Array(EMBERS * 3);
    this.seed = new Float32Array(EMBERS);
    for (let i = 0; i < EMBERS; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 20;
      pos[i * 3 + 1] = Math.random() * CEILING;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 20;
      this.seed[i] = Math.random() * Math.PI * 2;
    }
    this.embers = new THREE.BufferAttribute(pos, 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.embers);
    const mat = new THREE.PointsMaterial({
      size: 0.11,
      map: glowTexture(),
      color: 0xffe2b0,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, mat);
    this.group.add(this.points);
  }

  setActive(on) {
    this.active = on;
    this.group.visible = on;
    if (!on && this.camera) {
      // O'yin kamerasi o'z proyeksiyasiga qaytsin (menyu siljishi qolmasin)
      this.camera.clearViewOffset();
      this.camera.updateProjectionMatrix();
    }
  }

  build() {
    SQUAD.forEach(([team, x, z], i) => {
      const view = buildCharacter(team, true);
      // Har bir jangchi o'z qarshisidagi dushmanga qaraydi: (i+2) % 4 — ko'k ↔ qizil juftlari
      const [, ox, oz] = SQUAD[(i + 2) % SQUAD.length];
      view.root.position.set(x, 0, z);
      // Model -Z ga qaraydi: yaw shunday tanlanadiki, oldinga yo'nalish dushman tomon bo'lsin
      view.root.rotation.y = Math.atan2(-(ox - x), -(oz - z));
      this.group.add(view.root);
      this.views.push(view);
    });
    this.built = true;
  }

  // Har kadr: kamera, animatsiya va uchqunlar. camera — asosiy kamera.
  update(dt, t, camera) {
    if (!this.active) return;
    if (!this.built && xbotReady()) this.build();
    this.camera = camera;

    // Kamera: jamoalar atrofida sekin va silliq aylanadi
    const a = t * 0.06;
    const r = 8.5 + Math.sin(t * 0.11) * 0.8;
    const h = 2.6 + Math.sin(t * 0.05) * 0.3;
    camera.position.set(Math.cos(a) * r, h, Math.sin(a) * r);
    camera.lookAt(TARGET);
    // Sahnani chapga suramiz: kamera burilmaydi, faqat tasvir siljiydi
    const W = window.innerWidth;
    const H = window.innerHeight;
    camera.setViewOffset(W, H, W * SHIFT, 0, W, H);

    for (const v of this.views) v.animate(dt, 0, true, 0);

    const pos = this.embers.array;
    for (let i = 0; i < EMBERS; i++) {
      const k = i * 3;
      pos[k + 1] += dt * (0.12 + (i % 5) * 0.03);
      pos[k] += Math.sin(t * 0.7 + this.seed[i]) * dt * 0.08;
      if (pos[k + 1] > CEILING) pos[k + 1] = 0;
    }
    this.embers.needsUpdate = true;
  }
}
