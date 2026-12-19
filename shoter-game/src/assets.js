// Grafika aktivlari: PBR teksturalar (diffuse + normal + roughness), runtime osmon muhiti va Xbot modeli.
// Hammasi APK ichiga kiritilgan (esbuild dataurl/binary) — WebView'da file:// muammosiz ishlaydi, internet kerak emas.
// Manba: Poly Haven (CC0) teksturalari, three.js namunalari (Xbot). Yuklash: tools/fetch-assets.sh
import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import asphaltDiff from './assets/asphalt_02_diff.jpg';
import asphaltNor from './assets/asphalt_02_nor.jpg';
import asphaltRough from './assets/asphalt_02_rough.jpg';
import beigeDiff from './assets/beige_wall_001_diff.jpg';
import beigeNor from './assets/beige_wall_001_nor.jpg';
import beigeRough from './assets/beige_wall_001_rough.jpg';
import concreteDiff from './assets/concrete_wall_008_diff.jpg';
import concreteNor from './assets/concrete_wall_008_nor.jpg';
import concreteRough from './assets/concrete_wall_008_rough.jpg';
import corrDiff from './assets/corrugated_iron_diff.jpg';
import corrNor from './assets/corrugated_iron_nor.jpg';
import corrRough from './assets/corrugated_iron_rough.jpg';
import brickDiff from './assets/red_brick_diff.jpg';
import brickNor from './assets/red_brick_nor.jpg';
import brickRough from './assets/red_brick_rough.jpg';
import rustDiff from './assets/rusty_metal_02_diff.jpg';
import rustNor from './assets/rusty_metal_02_nor.jpg';
import rustRough from './assets/rusty_metal_02_rough.jpg';
import sandDiff from './assets/sand_01_diff.jpg';
import sandNor from './assets/sand_01_nor.jpg';
import sandRough from './assets/sand_01_rough.jpg';
import rockDiff from './assets/rock_08_diff.jpg';
import rockNor from './assets/rock_08_nor.jpg';
import rockRough from './assets/rock_08_rough.jpg';
import xbotBytes from './assets/Xbot.glb';

// [diffuse, normal, roughness, plitka o'lchami metrda]
export const SETS = {
  asphalt: [asphaltDiff, asphaltNor, asphaltRough, 4],
  beige: [beigeDiff, beigeNor, beigeRough, 3],
  concrete: [concreteDiff, concreteNor, concreteRough, 3],
  corrugated: [corrDiff, corrNor, corrRough, 2],
  brick: [brickDiff, brickNor, brickRough, 2.5],
  rust: [rustDiff, rustNor, rustRough, 2],
  sand: [sandDiff, sandNor, sandRough, 6],
  rock: [rockDiff, rockNor, rockRough, 3],
};

let aniso = 4;
let renderer = null;
const texLoader = new THREE.TextureLoader();
const texCache = new Map();
const matCache = new Map();
const envCache = new Map();
let winMat = null;
let xbotPromise = null;

export function initAssets(r) {
  renderer = r;
  aniso = Math.min(8, r.capabilities.getMaxAnisotropy());
}

const texPending = [];

// Barcha teksturalar rasmi yuklanib bo'lguncha kutadi (oldindan ko'rinish uchun: qora kadr chiqmasin)
export function texturesReady() {
  return Promise.all(texPending).then(() => undefined);
}

function loadTex(url, srgb) {
  const key = `${url}|${srgb}`;
  let t = texCache.get(key);
  if (!t) {
    let done;
    texPending.push(new Promise((resolve) => { done = resolve; }));
    t = texLoader.load(url, done, undefined, done);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = aniso;
    texCache.set(key, t);
  }
  return t;
}

// Shu to'plam uchun material (keshlanadi — bir xil material ko'p joyda qayta ishlatiladi).
// Keshlangan materiallar xarita almashganda dispose qilinmaydi.
export function pbrMaterial(set, { tint = 0xffffff, rough = 1, metal = 0, nScale = 1 } = {}) {
  const key = `${set}|${tint}|${rough}|${metal}|${nScale}`;
  let m = matCache.get(key);
  if (m) return m;
  const [d, n, r] = SETS[set];
  m = new THREE.MeshStandardMaterial({
    map: loadTex(d, true),
    normalMap: loadTex(n, false),
    roughnessMap: loadTex(r, false),
    normalScale: new THREE.Vector2(nScale, nScale),
    roughness: rough,
    metalness: metal,
    color: tint,
  });
  m.userData.shared = true; // xaritalar almashganda dispose qilinmaydi
  matCache.set(key, m);
  return m;
}

// Teksturani dunyo o'lchamiga moslash: har bir yuz uchun UV ni yuz o'lchamiga ko'paytiradi
export function tiledBox(sx, sy, sz, tile) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  const uv = g.attributes.uv;
  // BoxGeometry yuzlari: +x, -x (zy), +y, -y (xz), +z, -z (xy)
  const dims = [[sz, sy], [sz, sy], [sx, sz], [sx, sz], [sx, sy], [sx, sy]];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const v = f * 4 + i;
      uv.setXY(v, (uv.getX(v) * dims[f][0]) / tile, (uv.getY(v) * dims[f][1]) / tile);
    }
  }
  uv.needsUpdate = true;
  return g;
}

export function tiledPlane(w, h, tile) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let v = 0; v < uv.count; v++) uv.setXY(v, (uv.getX(v) * w) / tile, (uv.getY(v) * h) / tile);
  uv.needsUpdate = true;
  return g;
}

// Oynali deraza materiali (kesilgan kvadrat, alphaTest bilan)
export function windowMaterial() {
  if (winMat) return winMat;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 256);
  const grd = g.createLinearGradient(0, 40, 0, 220);
  grd.addColorStop(0, '#6f93ab');
  grd.addColorStop(0.5, '#2a4054');
  grd.addColorStop(1, '#131d28');
  g.fillStyle = grd;
  g.fillRect(64, 40, 128, 180);
  g.fillStyle = '#d6dde2';
  g.fillRect(62, 38, 132, 5);
  g.fillRect(62, 216, 132, 5);
  g.fillRect(62, 38, 5, 183);
  g.fillRect(189, 38, 5, 183);
  g.fillRect(126, 38, 4, 183);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  winMat = new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, roughness: 0.12, metalness: 0.35 });
  winMat.userData.shared = true;
  return winMat;
}

// Osmon nurlanishidan PMREM muhit xaritasi (metall/shisha aksi). Quyosh yo'nalishiga qarab, bir marta hisoblanadi.
export function skyEnvironment(sunPos) {
  const key = sunPos.join(',');
  if (envCache.has(key)) return envCache.get(key);
  const sky = new Sky();
  sky.scale.setScalar(450000);
  const u = sky.material.uniforms;
  u.turbidity.value = 6;
  u.rayleigh.value = 1.6;
  u.mieCoefficient.value = 0.004;
  u.mieDirectionalG.value = 0.8;
  u.sunPosition.value.set(sunPos[0], sunPos[1], sunPos[2]).normalize();
  const scene = new THREE.Scene();
  scene.add(sky);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(scene, 0, 0.1, 1000);
  pm.dispose();
  sky.geometry.dispose();
  sky.material.dispose();
  envCache.set(key, rt.texture);
  return rt.texture;
}

// Xbot modeli (animatsiyali: idle, walk, run). Bir marta yuklanadi (internetsiz — GLB ichida).
let xbotGltf = null;
export function loadXbot() {
  if (!xbotPromise) {
    xbotPromise = new Promise((resolve, reject) => {
      const buf = xbotBytes.buffer.slice(xbotBytes.byteOffset, xbotBytes.byteOffset + xbotBytes.byteLength);
      new GLTFLoader().parse(
        buf,
        '',
        (gltf) => {
          xbotGltf = gltf;
          resolve(gltf);
        },
        reject
      );
    });
  }
  return xbotPromise;
}

export function xbotReady() {
  return xbotGltf !== null;
}

const TEAM_CLOTH = [0x2f63b0, 0xb03434];
const JOINT_COLOR = 0x23262b;

// Xbot nusxasi: kiyim jamoa rangida, bo'g'inlar (Joints) qora. Har bir bot o'z materiallariga ega.
export function cloneXbot(team, castShadow) {
  const model = SkeletonUtils.clone(xbotGltf.scene);
  const mats = [];
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = castShadow;
    o.receiveShadow = true;
    const m = o.material.clone();
    // glTF standarti: metalness default 1 — bu rangni yuvib yuboradi. Kiyim dielektrik bo'lishi kerak.
    m.metalness = 0;
    m.roughness = 0.6;
    m.color.set(/Joints/.test(m.name) ? JOINT_COLOR : TEAM_CLOTH[team]);
    o.material = m;
    mats.push(m);
  });
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  for (const name of ['idle', 'walk', 'run']) {
    const clip = THREE.AnimationClip.findByName(xbotGltf.animations, name);
    if (clip) actions[name] = mixer.clipAction(clip, model);
  }
  return { model, mixer, actions, mats };
}
