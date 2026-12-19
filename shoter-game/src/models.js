// Botlar va boshqa o'yinchilar uchun 3D personaj modeli (oddiy, lekin chiroyli).
import * as THREE from 'three';

const TEAM_COLORS = [0x2f63b0, 0xb03434];
const cache = { mats: null, geo: null };

function materials() {
  if (cache.mats) return cache.mats;
  cache.mats = {
    cloth: TEAM_COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 })),
    dark: new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.7 }),
    skin: new THREE.MeshStandardMaterial({ color: 0xd9ad8a, roughness: 0.6 }),
    vest: new THREE.MeshStandardMaterial({ color: 0x3d4a2e, roughness: 0.9 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 0.7, roughness: 0.35 }),
  };
  return cache.mats;
}

function geometries() {
  if (cache.geo) return cache.geo;
  const legGeo = new THREE.BoxGeometry(0.22, 0.85, 0.24);
  legGeo.translate(0, -0.425, 0);
  const armGeo = new THREE.BoxGeometry(0.16, 0.6, 0.16);
  armGeo.translate(0, -0.3, 0);
  cache.geo = {
    leg: legGeo,
    arm: armGeo,
    torso: new THREE.BoxGeometry(0.5, 0.62, 0.3),
    vest: new THREE.BoxGeometry(0.54, 0.4, 0.32),
    head: new THREE.BoxGeometry(0.24, 0.26, 0.26),
    helmet: new THREE.BoxGeometry(0.29, 0.13, 0.29),
    gun: new THREE.BoxGeometry(0.08, 0.12, 0.7),
  };
  return cache.geo;
}

// Qaytaradi: { root, pivot, legL, legR, armR }
// root — pozitsiya va yaw uchun; pivot — o'lganda yiqilish uchun.
export function buildCharacter(team, castShadow = true) {
  const m = materials();
  const g = geometries();
  const root = new THREE.Group();
  const pivot = new THREE.Group();
  root.add(pivot);

  const add = (geo, mat, x, y, z, parent = pivot) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const legL = new THREE.Group();
  legL.position.set(-0.13, 0.85, 0);
  legL.add(new THREE.Mesh(g.leg, m.dark));
  const legR = new THREE.Group();
  legR.position.set(0.13, 0.85, 0);
  legR.add(new THREE.Mesh(g.leg, m.dark));
  for (const l of [legL, legR]) {
    l.traverse((o) => { if (o.isMesh) o.castShadow = castShadow; });
    pivot.add(l);
  }

  add(g.torso, m.cloth[team], 0, 1.16, 0);
  add(g.vest, m.vest, 0, 1.2, 0);
  add(g.head, m.skin, 0, 1.6, 0);
  add(g.helmet, m.dark, 0, 1.72, 0);

  const armL = new THREE.Group();
  armL.position.set(-0.33, 1.42, 0);
  armL.add(new THREE.Mesh(g.arm, m.cloth[team]));
  pivot.add(armL);

  const armR = new THREE.Group();
  armR.position.set(0.33, 1.42, 0);
  armR.rotation.x = -1.2;
  armR.add(new THREE.Mesh(g.arm, m.cloth[team]));
  pivot.add(armR);

  add(g.gun, m.metal, 0.12, 1.3, -0.42);

  root.traverse((o) => { if (o.isMesh) o.castShadow = castShadow; });
  return { root, pivot, legL, legR, armR };
}
