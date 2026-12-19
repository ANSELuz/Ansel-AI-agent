// O'yin qoidalari: jamoalar, jang (hitscan), zarar, o'lim/respawn, resurslar, vaqt va g'alaba.
import { WEAPONS, WEAPON_ORDER, MODES, MAX_HP, GRAVITY, WALK_SPEED, SPRINT_SPEED, JUMP_SPEED, BODY_HEIGHT, BODY_RADIUS, EYE_HEIGHT, PLAYER_RESPAWN, INVULN_AFTER_SPAWN, PICKUP_HEAL, PICKUP_RESPAWN, HEADSHOT_MUL, ADS_MUL } from './config.js';
import { NavGrid } from './nav.js';
import { moveBody, rayBox, dirFromAngles, spreadDir, bodyBox } from './physics.js';
import { buildCharacter } from './models.js';
import { createBrain, updateBot } from './bot.js';
import { makeArsenal, Effects } from './weapons.js';
import { playSound } from './audio.js';
import { makePickupMesh } from './maps.js';

const BOT_NAMES = ['Jasur', 'Bobur', 'Sardor', 'Dilshod', 'Rustam', 'Otabek', 'Sherzod', 'Akmal', 'Sanjar', 'Nodir'];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);

export function createActor(o) {
  return {
    name: o.name,
    team: o.team,
    isBot: !!o.isBot,
    isPlayer: !!o.isPlayer,
    skill: o.skill || 0,
    x: 0, y: 0, z: 0,
    vx: 0, vy: 0, vz: 0,
    r: BODY_RADIUS,
    h: BODY_HEIGHT,
    onGround: true,
    yaw: 0,
    pitch: 0,
    hp: MAX_HP,
    alive: true,
    respawnT: 0,
    invuln: 0,
    weapon: o.weapon || 'ak',
    ammo: makeArsenal(WEAPON_ORDER),
    reloadT: 0,
    fireCd: 0,
    ads: false,
    kills: 0,
    deaths: 0,
    deadT: 0,
    phase: 0,
    view: null,
    brain: o.isBot ? createBrain(o.skill) : null,
  };
}

function falloff(dist, W) {
  if (dist <= W.falloff) return 1;
  const t = clamp((dist - W.falloff) / Math.max(1, W.range - W.falloff), 0, 1);
  return lerp(1, 0.6, t);
}

export class Match {
  // opts: { scene, map, mode, rank, shadows, events }
  constructor(opts) {
    this.scene = opts.scene;
    this.map = opts.map;
    this.mode = opts.mode;
    this.cfg = MODES[opts.mode];
    this.ranked = opts.mode === 'ranked';
    this.shadows = !!opts.shadows;
    this.events = opts.events || {};
    this.boxes = this.map.boxes;
    this.nav = new NavGrid(this.map.bounds, this.boxes);
    this.effects = new Effects(this.scene);
    this.elapsed = 0;
    this.timeLeft = this.cfg.time;
    this.killTarget = this.cfg.killTarget;
    this.teamKills = [0, 0];
    this.intel = [null, null];
    this.actors = [];
    this.pickups = [];
    this.over = false;
    this.result = null;

    this.createActors(opts.rank);
    this.initPickups(this.map.pickups);
    for (const a of this.actors) this.spawn(a);
  }

  createActors(rank) {
    const player = createActor({ name: 'Siz', team: 0, isPlayer: true, weapon: 'ak' });
    this.player = player;
    this.actors.push(player);

    const skillFor = () => {
      if (this.ranked && rank) return clamp(rank.skill + rnd(-0.06, 0.06), 0.3, 0.98);
      return rnd(0.35, 0.55);
    };
    const weapons = ['ak', 'smg', 'pistol', 'shotgun'];
    const spawnBot = (team, i) => {
      const bot = createActor({
        name: 'Bot ' + BOT_NAMES[(team * 5 + i) % BOT_NAMES.length],
        team,
        isBot: true,
        skill: skillFor(),
        weapon: weapons[Math.floor(Math.random() * weapons.length)],
      });
      bot.view = buildCharacter(team, this.shadows);
      this.scene.add(bot.view.root);
      this.actors.push(bot);
    };
    for (let i = 0; i < 4; i++) spawnBot(0, i); // Ko'k jamoa: siz + 4 bot
    for (let i = 0; i < 5; i++) spawnBot(1, i); // Qizil jamoa: 5 bot
  }

  initPickups(list) {
    this.pickups = list.map(([x, z]) => {
      const [nx, nz] = this.nav.nearestFree(x, z);
      const mesh = makePickupMesh();
      mesh.position.set(nx, 0, nz);
      this.scene.add(mesh);
      return { x: nx, z: nz, active: true, t: 0, mesh };
    });
  }

  // Jonli o'yinchini zona bo'yicha qayta joylash (dushmandan uzoqroq joy)
  spawn(a) {
    const zone = a.team === 0 ? this.map.spawns.blue : this.map.spawns.red;
    const enemies = this.actors.filter((e) => e.team !== a.team && e.alive);
    let best = null;
    let bestScore = -Infinity;
    for (let k = 0; k < 6; k++) {
      const [x, z] = this.nav.randomFreeIn(zone);
      let minD = Infinity;
      for (const e of enemies) minD = Math.min(minD, Math.hypot(e.x - x, e.z - z));
      const score = enemies.length ? minD + Math.random() : Math.random();
      if (score > bestScore) {
        bestScore = score;
        best = [x, z];
      }
    }
    a.x = best[0];
    a.z = best[1];
    a.y = 0;
    a.vx = 0;
    a.vy = 0;
    a.vz = 0;
    a.onGround = true;
    a.yaw = a.team === 0 ? Math.PI : 0;
    a.pitch = 0;
    a.hp = MAX_HP;
    a.alive = true;
    a.invuln = INVULN_AFTER_SPAWN;
    a.ammo = makeArsenal(WEAPON_ORDER);
    a.reloadT = 0;
    a.fireCd = 0.3;
    a.deadT = 0;
    a.ads = false;
    if (a.brain) {
      a.brain.target = null;
      a.brain.path = null;
      a.brain.goal = null;
      a.brain.goalKind = 'none';
      a.brain.reactT = 0.2;
    }
  }

  shareIntel(team, x, z) {
    this.intel[team] = { x, z, t: this.elapsed };
  }

  intelFor(team) {
    const i = this.intel[team];
    return i && this.elapsed - i.t < 8 ? i : null;
  }

  nearestPickup(x, z, radius) {
    let best = null;
    let bd = radius;
    for (const p of this.pickups) {
      if (!p.active) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  // Tana harakati (gravitatsiya + to'qnashuv)
  stepActor(a, vx, vz, dt) {
    a.vx = vx;
    a.vz = vz;
    a.vy = Math.max(a.vy - GRAVITY * dt, -40);
    moveBody(a, vx * dt, a.vy * dt, vz * dt, this.boxes);
    const lim = this.map.bounds - 1.5;
    a.x = clamp(a.x, -lim, lim);
    a.z = clamp(a.z, -lim, lim);
  }

  equip(a, key) {
    if (a.weapon === key) return;
    a.weapon = key;
    a.reloadT = 0;
    a.fireCd = 0.35;
  }

  startReload(a) {
    const W = WEAPONS[a.weapon];
    if (W.melee || a.reloadT > 0 || !a.alive) return;
    const s = a.ammo[a.weapon];
    if (s.mag >= W.mag || s.reserve <= 0) return;
    a.reloadT = W.reload;
    a.ads = a.ads && a.isPlayer;
    if (a.isPlayer) playSound('reload');
  }

  finishReload(a) {
    const W = WEAPONS[a.weapon];
    const s = a.ammo[a.weapon];
    const take = Math.min(W.mag - s.mag, s.reserve);
    s.mag += take;
    s.reserve -= take;
  }

  // Otish. Muvaffaqiyatli bo'lsa true.
  tryFire(a) {
    if (!a.alive || a.fireCd > 0 || a.reloadT > 0) return false;
    const key = a.weapon;
    const W = WEAPONS[key];
    if (W.melee) {
      a.fireCd = 1 / W.rate;
      this.doMelee(a);
      return true;
    }
    const s = a.ammo[key];
    if (s.mag <= 0) {
      a.fireCd = 0.3;
      if (s.reserve > 0) this.startReload(a);
      else if (a.isPlayer) playSound('empty');
      return false;
    }
    s.mag--;
    a.fireCd = 1 / W.rate;
    const eye = [a.x, a.y + EYE_HEIGHT, a.z];
    const dir = dirFromAngles(a.yaw, a.pitch);
    const moving = Math.hypot(a.vx, a.vz) > 3;
    let spread = a.ads ? W.adsSpread : W.spread;
    if (moving) spread *= 1.5;
    this.fireHitscan(a, eye, dir, key, spread);
    const dist = a.isPlayer ? 0 : Math.hypot(a.x - this.player.x, a.z - this.player.z);
    playSound(W.sound, dist);
    if (a.isPlayer) {
      a.pitch += W.recoil * 0.0035;
      a.yaw += (Math.random() - 0.5) * W.recoil * 0.002;
      this.events.shot?.(W);
    }
    return true;
  }

  fireHitscan(shooter, o, dir, key, spreadDeg) {
    const W = WEAPONS[key];
    const pellets = W.pellets || 1;
    for (let p = 0; p < pellets; p++) {
      const [dx, dy, dz] = spreadDir(dir, spreadDeg);
      let tWall = Infinity;
      for (const b of this.boxes) {
        const t = rayBox(o[0], o[1], o[2], dx, dy, dz, b);
        if (t < tWall) tWall = t;
      }
      const maxT = Math.min(tWall, W.range);
      let hitA = null;
      let hitT = Infinity;
      for (const a of this.actors) {
        if (a === shooter || !a.alive || a.team === shooter.team) continue;
        const t = rayBox(o[0], o[1], o[2], dx, dy, dz, bodyBox(a));
        if (t < hitT && t <= maxT) {
          hitT = t;
          hitA = a;
        }
      }
      const endT = hitA ? hitT : maxT;
      const end = [o[0] + dx * endT, o[1] + dy * endT, o[2] + dz * endT];
      if (p < 3) this.effects.tracer(o, end);
      if (hitA) {
        const headY = hitA.y + hitA.h * 0.82;
        const head = o[1] + dy * hitT > headY;
        const dmg = W.damage * (head ? HEADSHOT_MUL : 1) * falloff(hitT, W);
        this.damage(hitA, dmg, shooter, head, key);
      } else if (tWall < W.range) {
        this.effects.impact(end);
      }
    }
  }

  doMelee(a) {
    const W = WEAPONS.knife;
    const [fx, , fz] = dirFromAngles(a.yaw, 0);
    let best = null;
    let bd = W.range;
    for (const e of this.actors) {
      if (e === a || !e.alive || e.team === a.team) continue;
      const dx = e.x - a.x;
      const dz = e.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d > bd) continue;
      if (d > 0.01 && (dx * fx + dz * fz) / d < 0.5) continue;
      bd = d;
      best = e;
    }
    playSound('knife');
    if (best) this.damage(best, W.damage, a, false, 'knife');
  }

  damage(t, dmg, shooter, head, key) {
    if (!t.alive || t.invuln > 0) return;
    t.hp -= dmg;
    if (shooter.isPlayer) {
      this.events.hit?.(head, t.hp <= 0);
      playSound(head ? 'headshot' : 'hit');
    }
    if (t.isPlayer) {
      this.events.damaged?.();
      playSound('hurt');
    }
    if (t.hp <= 0) this.kill(t, shooter, key, head);
  }

  kill(t, k, key, head) {
    t.alive = false;
    t.hp = 0;
    t.deaths++;
    t.deadT = 0;
    t.respawnT = t.isPlayer ? PLAYER_RESPAWN : (this.ranked ? 4.5 : 5.5);
    k.kills++;
    this.teamKills[k.team]++;
    this.events.feed?.({
      killer: k.name,
      victim: t.name,
      weapon: WEAPONS[key].label,
      head,
      killerTeam: k.team,
      killerIsPlayer: k.isPlayer,
      victimIsPlayer: t.isPlayer,
    });
    if (k.isPlayer) this.events.kill?.(head);
    if (t.isPlayer) this.events.died?.(k.name);
  }

  // Har kadr. inp — Input.snapshot() natijasi (faqat o'yinchi uchun)
  update(dt, inp) {
    if (this.over) return;
    this.elapsed += dt;
    this.timeLeft -= dt;
    const p = this.player;

    for (const a of this.actors) {
      a.fireCd -= dt;
      a.invuln -= dt;
      if (a.reloadT > 0) {
        a.reloadT -= dt;
        if (a.reloadT <= 0) this.finishReload(a);
      }
    }

    if (p.alive && inp) this.updatePlayer(dt, inp);

    for (const a of this.actors) {
      if (!a.isBot) continue;
      if (a.alive) {
        updateBot(a, dt, this);
      } else {
        a.deadT = Math.min(1, a.deadT + dt * 3);
        a.respawnT -= dt;
        if (a.respawnT <= 0) this.spawn(a);
      }
    }

    if (!p.alive) {
      p.respawnT -= dt;
      this.events.respawnTick?.(Math.max(0, Math.ceil(p.respawnT)));
      if (p.respawnT <= 0) {
        this.spawn(p);
        this.events.respawned?.();
      }
    }

    this.updatePickups(dt);
    this.syncViews(dt);

    if (this.timeLeft <= 0 || this.teamKills[0] >= this.killTarget || this.teamKills[1] >= this.killTarget) {
      this.finish();
    }
  }

  updatePlayer(dt, inp) {
    const p = this.player;
    if (inp.slot) {
      this.equip(p, WEAPON_ORDER[inp.slot - 1]);
    } else if (inp.weaponStep) {
      const i = WEAPON_ORDER.indexOf(p.weapon);
      this.equip(p, WEAPON_ORDER[(i + inp.weaponStep) % WEAPON_ORDER.length]);
    }
    p.ads = inp.aim && !WEAPONS[p.weapon].melee;

    // Harakat: kamera yo'nalishiga nisbatan
    const yaw = p.yaw;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const rgtX = Math.cos(yaw);
    const rgtZ = -Math.sin(yaw);
    let wx = fwdX * inp.fy + rgtX * inp.fx;
    let wz = fwdZ * inp.fy + rgtZ * inp.fx;
    const len = Math.hypot(wx, wz);
    if (len > 1) {
      wx /= len;
      wz /= len;
    }
    let sp = inp.sprint && inp.fy > 0.3 && !p.ads ? SPRINT_SPEED : WALK_SPEED;
    if (p.ads) sp *= ADS_MUL;
    const k = Math.min(1, dt * 14);
    p.vx += (wx * sp - p.vx) * k;
    p.vz += (wz * sp - p.vz) * k;
    if (inp.jump && p.onGround) p.vy = JUMP_SPEED;
    this.stepActor(p, p.vx, p.vz, dt);

    if (inp.reload) this.startReload(p);
    const W = WEAPONS[p.weapon];
    const want = W.auto ? inp.fire : inp.firePress;
    if (want) this.tryFire(p);
  }

  updatePickups(dt) {
    for (const pk of this.pickups) {
      if (!pk.active) {
        pk.t -= dt;
        if (pk.t <= 0) pk.active = true;
      } else {
        for (const a of this.actors) {
          if (!a.alive || a.hp >= MAX_HP) continue;
          if (Math.hypot(a.x - pk.x, a.z - pk.z) < 1.3) {
            a.hp = Math.min(MAX_HP, a.hp + PICKUP_HEAL);
            pk.active = false;
            pk.t = PICKUP_RESPAWN;
            if (a.isPlayer) {
              playSound('heal');
              this.events.heal?.();
            }
            break;
          }
        }
      }
      pk.mesh.visible = pk.active;
      if (pk.active) pk.mesh.rotation.y += dt * 1.5;
    }
  }

  // Botlar va jonli o'yinchilarning vizual holati
  syncViews(dt) {
    for (const a of this.actors) {
      const v = a.view;
      if (!v) continue;
      v.root.position.set(a.x, a.y, a.z);
      v.root.rotation.y = a.yaw;
      if (v.animate) {
        // Xbot: animatsiya mixer orqali (idle/walk/run) va o'lim tilt'i
        v.animate(dt, a.alive ? Math.hypot(a.vx, a.vz) : 0, a.alive, a.deadT);
        continue;
      }
      if (a.alive) {
        const sp = Math.hypot(a.vx, a.vz);
        a.phase += dt * sp * 1.9;
        const swing = Math.sin(a.phase) * 0.55 * Math.min(1, sp / 3);
        v.legL.rotation.x = swing;
        v.legR.rotation.x = -swing;
        v.pivot.rotation.z = 0;
        v.pivot.position.y = 0;
      } else {
        v.pivot.rotation.z = a.deadT * (Math.PI / 2);
        v.pivot.position.y = 0;
        v.legL.rotation.x = 0;
        v.legR.rotation.x = 0;
      }
    }
  }

  finish() {
    if (this.over) return;
    this.over = true;
    const [b, r] = this.teamKills;
    const winner = b > r ? 0 : r > b ? 1 : -1;
    this.result = {
      winner,
      blue: b,
      red: r,
      kills: this.player.kills,
      deaths: this.player.deaths,
      mode: this.mode,
      elapsed: this.elapsed,
    };
    this.events.end?.(this.result);
  }

  dispose() {
    this.effects.clear();
    for (const a of this.actors) {
      if (a.view) {
        this.scene.remove(a.view.root);
        a.view.dispose?.();
      }
    }
    for (const pk of this.pickups) this.scene.remove(pk.mesh);
  }
}

export { rnd, lerp };
