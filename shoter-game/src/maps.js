// Xaritalar: ikki xil xarita — "Shahar" (shahar) va "Cho'l" (cho'l).
// Har bir to'siq: min/max (AABB), pos (markaz), size, color, kind.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { noiseTexture, pavementTexture, sandTexture, buildingTexture, skyTexture } from './textures.js';
import { QUALITY } from './config.js';

const B = (cx, cz, sx, sy, sz, color, kind = 'wall') => ({
  min: [cx - sx / 2, 0, cz - sz / 2],
  max: [cx + sx / 2, sy, cz + sz / 2],
  pos: [cx, sy / 2, cz],
  size: [sx, sy, sz],
  color,
  kind,
});

// Simmetrik juft: (cx,cz) va (-cx,-cz) — xaritalar adolatli bo'lishi uchun
const P = (cx, cz, sx, sy, sz, color, kind) => [
  B(cx, cz, sx, sy, sz, color, kind),
  B(-cx, -cz, sx, sy, sz, color, kind),
];

const CITY = [
  ...P(-22, -21, 13, 13, 11, 0xbfb49b, 'building'),
  ...P(23, -19, 9, 9, 12, 0xa9b6bf, 'building'),
  ...P(-33, -6, 7, 11, 13, 0xc4b9a4, 'building'),
  ...P(-8, -33, 9, 7, 7, 0xd8cbb0, 'building'),
  ...P(33, 8, 9, 8, 9, 0x9aa3a8, 'building'),
  ...P(14, -30, 5, 5, 10, 0xb0a08a, 'building'),
  ...P(-10, -14, 3, 1.2, 1, 0x7d7f80, 'cover'),
  ...P(10, -14, 1, 1.2, 4, 0x7d7f80, 'cover'),
  ...P(-16, 10, 3.5, 1.6, 3.5, 0xb9975e, 'crate'),
  ...P(4, 4, 2.4, 1.2, 2.4, 0x8d7b5e, 'crate'),
  ...P(24, 28, 4.5, 1.8, 2.2, 0x3b6a8e, 'car'),
  ...P(-26, 30, 4.5, 1.8, 2.2, 0xa33b2f, 'car'),
  ...P(-6, 22, 6, 2.4, 2.4, 0x5b6b75, 'container'),
  ...P(0, -24, 2.2, 1.1, 6, 0x7d7f80, 'cover'),
  ...P(40, -40, 3, 3, 3, 0x9c8e7a, 'building'),
];

const DESERT = [
  ...P(-14, -16, 6, 2.6, 2.5, 0xc2472f, 'container'),
  ...P(15, -9, 2.5, 2.6, 6, 0x2f6e9c, 'container'),
  ...P(-4, -6, 3, 4.5, 3, 0xb8a27a, 'rock'),
  ...P(8, 4, 4, 5.5, 3.5, 0xa88b68, 'rock'),
  ...P(-18, 10, 5, 3.2, 5, 0xd6c29a, 'building'),
  ...P(-26, -24, 2, 3, 2, 0x5a5a5a, 'car'),
  ...P(0, 22, 14, 1.1, 1.2, 0xc9b28a, 'cover'),
  ...P(22, 20, 6, 1.1, 1.2, 0xc9b28a, 'cover'),
  ...P(-24, 2, 1.2, 1.1, 8, 0xc9b28a, 'cover'),
  ...P(10, -26, 4, 2.4, 4, 0xd6c29a, 'building'),
  ...P(30, -6, 2.2, 2.2, 2.2, 0x6b5a48, 'crate'),
];

// Chegara devorlari
function withBounds(list, b) {
  const c = 0x4a4a4a;
  return [
    ...list,
    B(0, -b - 1, b * 2 + 4, 4, 2, c, 'edge'),
    B(0, b + 1, b * 2 + 4, 4, 2, c, 'edge'),
    B(-b - 1, 0, 2, 4, b * 2 + 4, c, 'edge'),
    B(b + 1, 0, 2, 4, b * 2 + 4, c, 'edge'),
  ];
}

export const MAPS = {
  shahar: {
    id: 'shahar',
    name: 'Shahar',
    desc: "Shahar ko'chalari, binolar va to'siqlar. Yaqin masofali jang uchun ideal.",
    style: 'city',
    bounds: 50,
    boxes: withBounds(CITY, 50),
    fog: 0xc3d6e6,
    sky: ['#5f9fd8', '#e6f0f8'],
    sun: 0xfff0d8,
    sunPos: [40, 60, 28],
    hemi: [0xcfe3ff, 0x6a6a5e],
    spawns: { blue: [-12, 12, -47, -41], red: [-12, 12, 41, 47] },
    pickups: [[-20, -12], [20, 12], [0, -36], [0, 36], [-30, 0], [30, 0]],
  },
  cho: {
    id: 'cho',
    name: "Cho'l",
    desc: "Ochiq qum maydoni, konteynerlar va toshlar. Uzoq masofali jang uchun.",
    style: 'desert',
    bounds: 52,
    boxes: withBounds(DESERT, 52),
    fog: 0xe6cca0,
    sky: ['#4a86c8', '#f5dcb0'],
    sun: 0xffe2b0,
    sunPos: [-30, 55, 20],
    hemi: [0xfff2d8, 0x9b7a52],
    spawns: { blue: [-12, 12, -49, -43], red: [-12, 12, 43, 49] },
    pickups: [[-22, -2], [22, 2], [0, -40], [0, 40], [-36, 18], [36, -18]],
  },
};

// Xaritani sahnaga quradi. Qaytaradi: {group, floor}
export function buildMap(scene, renderer, map, quality) {
  const q = QUALITY[quality] || QUALITY.mid;
  const root = new THREE.Group();
  root.name = 'map';
  const b = map.bounds;

  scene.background = skyTexture(map.sky[0], map.sky[1]);
  scene.fog = new THREE.Fog(map.fog, 60 * q.fogScale, 240 * q.fogScale);

  const hemi = new THREE.HemisphereLight(map.hemi[0], map.hemi[1], 1.3);
  const sun = new THREE.DirectionalLight(map.sun, 2.4);
  sun.position.set(map.sunPos[0], map.sunPos[1], map.sunPos[2]);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = q.shadows;
  if (q.shadows) {
    sun.shadow.mapSize.set(q.shadowMap, q.shadowMap);
    const s = sun.shadow.camera;
    s.left = -b - 4;
    s.right = b + 4;
    s.top = b + 4;
    s.bottom = -b - 4;
    s.near = 1;
    s.far = 200;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
  }
  root.add(hemi, sun, sun.target);

  // Yer
  const groundTex = map.style === 'city' ? pavementTexture() : sandTexture();
  const size = b * 2 + 60;
  groundTex.repeat.set(size / 8, size / 8);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95, metalness: 0 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  root.add(floor);

  // Materiallar (keshlanadi)
  const matCache = new Map();
  const matFor = (box) => {
    const key = `${box.kind}:${box.color}`;
    if (matCache.has(key)) return matCache.get(key);
    let mat;
    if (box.kind === 'container' || box.kind === 'car') {
      mat = new THREE.MeshStandardMaterial({ color: box.color, roughness: 0.45, metalness: 0.35 });
    } else {
      mat = new THREE.MeshStandardMaterial({
        color: box.color,
        map: noiseTexture('#ffffff', 128),
        roughness: 0.8,
        metalness: 0.05,
      });
    }
    matCache.set(key, mat);
    return mat;
  };

  for (const box of map.boxes) {
    if (box.kind === 'edge') continue; // chegara — faqat to'qnashuv uchun, ko'rinmaydi
    const [sx, sy, sz] = box.size;
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    if (box.kind === 'building') {
      // Har bino o'z teksturasiga ega (derazalar o'lchamga moslashadi)
      const tex = buildingTexture('#' + box.color.toString(16).padStart(6, '0'));
      tex.repeat.set(Math.max(1, sx / 4), Math.max(1, sy / 4));
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.02 });
      placeBox(root, new THREE.Mesh(geo, mat), box);
    } else {
      placeBox(root, new THREE.Mesh(geo, matFor(box)), box);
    }
  }

  // Dekorativ buyumlar (to'qnashuvsiz)
  addDecor(root, map);

  // Muhit akslari (faqat yuqori sifat)
  if (q.envMap && renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.35;
    pmrem.dispose();
  }

  scene.add(root);
  return { group: root, floor };
}

function placeBox(root, mesh, box) {
  mesh.position.set(box.pos[0], box.pos[1], box.pos[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  root.add(mesh);
}

function addDecor(root, map) {
  if (map.style === 'city') {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.6, metalness: 0.6 });
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xfff3c4, emissive: 0xffe3a0, emissiveIntensity: 0.9 });
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.1, 4.5, 6);
    const lampGeo = new THREE.BoxGeometry(0.4, 0.15, 0.3);
    const spots = [[-6, -6], [6, 6], [-6, 6], [6, -6], [-38, 0], [38, 0], [0, -20], [0, 20]];
    for (const [x, z] of spots) {
      const p = new THREE.Mesh(poleGeo, poleMat);
      p.position.set(x, 2.25, z);
      p.castShadow = true;
      root.add(p);
      const l = new THREE.Mesh(lampGeo, lampMat);
      l.position.set(x, 4.5, z);
      root.add(l);
    }
  } else {
    const cactusMat = new THREE.MeshStandardMaterial({ color: 0x4f7a3a, roughness: 0.9 });
    const geo = new THREE.CylinderGeometry(0.35, 0.45, 3.2, 8);
    const spots = [[-40, -40], [40, 40], [-42, 30], [42, -30], [-30, -44], [30, 44], [46, 0], [-46, 0]];
    for (const [x, z] of spots) {
      const c = new THREE.Mesh(geo, cactusMat);
      c.position.set(x, 1.6, z);
      c.castShadow = true;
      root.add(c);
    }
  }
}

// Xaritadagi resurs (dorixona) belgisi
export function makePickupMesh() {
  const g = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(0.9, 0.12, 0.9),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 })
  );
  base.position.y = 0.06;
  const cross1 = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.05, 0.14),
    new THREE.MeshStandardMaterial({ color: 0xd8342f, emissive: 0x7a1510 })
  );
  cross1.position.y = 0.16;
  const cross2 = cross1.clone();
  cross2.rotation.y = Math.PI / 2;
  g.add(base, cross1, cross2);
  return g;
}

// Xaritani sahnadan butunlay o'chirish (xotirani bo'shatish)
export function disposeMap(scene, mapInfo) {
  if (!mapInfo) return;
  scene.remove(mapInfo.group);
  mapInfo.group.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    }
  });
  scene.environment = null;
}
