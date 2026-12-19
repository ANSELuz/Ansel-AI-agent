// Qurollar: birinchi shaxs ko'rinishi (viewmodel), o'q izlari (tracer) va effektlar.
import * as THREE from 'three';
import { WEAPONS } from './config.js';

// Har bir o'yinchi/bot uchun o'q zaxirasi
export function makeArsenal(order) {
  const a = {};
  for (const k of order) {
    const W = WEAPONS[k];
    a[k] = { mag: W.mag || 0, reserve: W.reserve || 0 };
  }
  return a;
}

const lerp = (a, b, t) => a + (b - a) * t;

export class ViewModel {
  constructor(camera) {
    this.camera = camera;
    this.root = new THREE.Group();
    this.root.position.set(0.2, -0.2, -0.42);
    camera.add(this.root);
    this.weapon = null;
    this.gun = null;
    this.flash = null;
    this.flashT = 0;
    this.adsT = 0;
    this.kickZ = 0;
    this.kickRot = 0;
    this.bob = 0;
    this.drawT = 0;
    this.mats = {
      dark: new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.45, metalness: 0.5 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x7a4e2b, roughness: 0.75 }),
      steel: new THREE.MeshStandardMaterial({ color: 0xc9ced6, roughness: 0.25, metalness: 0.9 }),
      accent: new THREE.MeshStandardMaterial({ color: 0xffb347, roughness: 0.6 }),
    };
    this.flashMat = new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95 });
    this.flashGeo = new THREE.SphereGeometry(0.07, 8, 6);
    this.casings = [];
    this.casingGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.022, 6);
    this.casingMat = new THREE.MeshStandardMaterial({ color: 0xc9a53a, metalness: 0.9, roughness: 0.35 });
  }

  // Bo'sh gilza: qurol o'ng tomonidan uchib chiqadi, polga tushib sakraydi, keyin yo'qoladi
  ejectCasing() {
    const W = WEAPONS[this.weapon];
    if (!W || W.melee || !this.camera.parent) return;
    const p = this.root.localToWorld(new THREE.Vector3(0.07, 0.03, -0.14));
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const vel = right.multiplyScalar(1.8 + Math.random() * 0.8);
    vel.y = 1.6 + Math.random() * 0.8;
    const mesh = new THREE.Mesh(this.casingGeo, this.casingMat);
    mesh.position.copy(p);
    this.camera.parent.add(mesh);
    const spin = new THREE.Vector3(Math.random() * 20, Math.random() * 20, Math.random() * 20);
    this.casings.push({ mesh, vel, spin, t: 1.6 });
    if (this.casings.length > 14) this.dropCasing(0);
  }

  updateCasings(dt) {
    for (let i = this.casings.length - 1; i >= 0; i--) {
      const c = this.casings[i];
      c.t -= dt;
      c.vel.y -= 9.8 * dt;
      c.mesh.position.addScaledVector(c.vel, dt);
      if (c.mesh.position.y < 0.012) {
        c.mesh.position.y = 0.012;
        c.vel.y = -c.vel.y * 0.35;
        c.vel.x *= 0.6;
        c.vel.z *= 0.6;
        c.spin.multiplyScalar(0.5);
      }
      c.mesh.rotation.x += c.spin.x * dt;
      c.mesh.rotation.y += c.spin.y * dt;
      c.mesh.rotation.z += c.spin.z * dt;
      if (c.t <= 0) this.dropCasing(i);
    }
  }

  dropCasing(i) {
    const c = this.casings[i];
    c.mesh.parent?.remove(c.mesh);
    this.casings.splice(i, 1);
  }

  setWeapon(key) {
    if (this.weapon === key) return;
    this.weapon = key;
    if (this.gun) this.root.remove(this.gun);
    const W = WEAPONS[key];
    const g = new THREE.Group();
    const m = this.mats;
    const box = (w, h, d, mat, x, y, z) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      mesh.position.set(x, y, z);
      g.add(mesh);
      return mesh;
    };
    if (W.melee) {
      box(0.025, 0.09, 0.42, m.steel, 0, 0, -0.22);
      box(0.04, 0.1, 0.14, m.dark, 0, 0, 0.03);
      box(0.05, 0.02, 0.04, m.accent, 0, 0.05, 0.0);
    } else {
      const L = W.length;
      box(0.075, 0.11, L * 0.6, m.dark, 0, 0, -L * 0.25);
      box(0.035, 0.035, L * 0.5, m.steel, 0, 0.01, -L * 0.6);
      box(0.06, 0.1, 0.2, m.wood, 0, -0.01, L * 0.12 + 0.05);
      box(0.045, 0.14, 0.06, m.dark, 0, -0.13, -L * 0.15);
      if (key === 'shotgun') box(0.05, 0.05, 0.4, m.wood, 0, -0.05, -L * 0.45);
      if (key === 'ak') box(0.05, 0.1, 0.2, m.wood, 0, -0.02, L * 0.1 + 0.2);
      if (W.scope) {
        const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.25, 8), m.dark);
        scope.rotation.x = Math.PI / 2;
        scope.position.set(0, 0.1, -L * 0.25);
        g.add(scope);
      }
    }
    g.position.set(0, 0, 0);
    g.scale.setScalar(0.78);
    this.gun = g;
    this.root.add(g);
    // Og'iz uchqini
    if (!W.melee) {
      this.flash = new THREE.Mesh(this.flashGeo, this.flashMat);
      this.flash.position.set(0, 0, -W.length * 1.1);
      this.flash.visible = false;
      g.add(this.flash);
    } else {
      this.flash = null;
    }
    this.drawT = 0.3;
  }

  // st: { ads, moving, sprint, reloadP (0..1 yoki -1), dt }
  update(dt, st) {
    this.updateCasings(dt);
    this.adsT +=((st.ads ? 1 : 0) - this.adsT) * Math.min(1, dt * 12);
    const t = this.adsT;
    const W = WEAPONS[this.weapon] || {};
    const hipX = 0.2;
    const hipY = -0.2;
    const hipZ = -0.42;
    const adsX = W.melee ? 0.2 : 0;
    const adsY = -0.135;
    const adsZ = -0.32;
    let x = lerp(hipX, adsX, t);
    let y = lerp(hipY, adsY, t);
    const z = lerp(hipZ, adsZ, t);

    if (st.moving) this.bob += dt * (st.sprint ? 13 : 8.5);
    const bobAmp = (1 - t * 0.85) * (st.sprint ? 1.6 : 1);
    x += Math.sin(this.bob) * 0.012 * bobAmp;
    y += Math.abs(Math.cos(this.bob)) * 0.01 * bobAmp;

    // Qayta o'qlash: pastga egilish
    if (st.reloadP >= 0) y -= Math.sin(st.reloadP * Math.PI) * 0.14;
    // Yurish/boshlash animatsiyasi
    if (this.drawT > 0) {
      this.drawT -= dt;
      y -= Math.max(0, this.drawT) * 0.6;
    }

    this.kickZ += (0 - this.kickZ) * Math.min(1, dt * 16);
    this.kickRot += (0 - this.kickRot) * Math.min(1, dt * 14);
    this.root.position.set(x, y, z + this.kickZ);
    this.root.rotation.x = this.kickRot;

    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0 && this.flash) this.flash.visible = false;
    }
  }

  kick(amount) {
    this.kickZ = Math.min(0.09, this.kickZ + 0.035 * amount);
    this.kickRot = Math.min(0.2, this.kickRot + 0.04 * amount);
    if (this.flash) {
      this.flash.visible = true;
      this.flash.rotation.z = Math.random() * Math.PI;
      this.flashT = 0.045;
    }
  }
}

// Sahnadagi tracer (o'q izi), zarba effekti
export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.puffGeo = new THREE.SphereGeometry(0.1, 7, 5); // zarba nuqtasidagi chang bulutchasi (umumiy geometriya)
    this.dustMat = new THREE.MeshBasicMaterial({ color: 0xd7c7a0, transparent: true, opacity: 0.6 });
  }

  tracer(a, b, color = 0xffe6a0) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(a[0], a[1], a[2]),
      new THREE.Vector3(b[0], b[1], b[2]),
    ]);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 });
    const line = new THREE.Line(geo, mat);
    this.scene.add(line);
    this.items.push({ obj: line, life: 0.07, t: 0.07, kind: 'line' });
  }

  // Zarba nuqtasida chang bulutchasi: kengayadi va so'nadi
  impact(p) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xd7c7a0, transparent: true, opacity: 0.6, depthWrite: false });
    const mesh = new THREE.Mesh(this.puffGeo, mat);
    mesh.position.set(p[0], p[1], p[2]);
    this.scene.add(mesh);
    this.items.push({ obj: mesh, life: 0.45, t: 0.45, kind: 'puff' });
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t -= dt;
      if (it.t <= 0) {
        this.drop(it);
        this.items.splice(i, 1);
      } else if (it.kind === 'line') {
        it.obj.material.opacity = (it.t / it.life) * 0.85;
      } else if (it.kind === 'puff') {
        const k = 1 - it.t / it.life;
        it.obj.scale.setScalar(1 + k * 2.4);
        it.obj.material.opacity = 0.6 * (1 - k);
      }
    }
  }

  clear() {
    for (const it of this.items) this.drop(it);
    this.items = [];
  }

  // Effektni sahnadan olib tashlash va o'ziga xos materialini bo'shatish (umumiy geometriya tegilmaydi)
  drop(it) {
    this.scene.remove(it.obj);
    if (it.kind === 'line') it.obj.geometry.dispose();
    if (it.kind === 'line' || it.kind === 'puff') it.obj.material.dispose();
  }
}
