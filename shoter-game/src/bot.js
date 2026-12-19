// Botlar (sun'iy intellekt). Har bir bot:
//  - dushmanni ko'radi (devor orqasidagi dushmanni ko'rmaydi), FOV va masofani hisobga oladi;
//  - reaksiya vaqti bor (mahoratga qarab: yangi botlar sekin, professionallar tez);
//  - nishonni "to'liq" emas — mahoratga qarab xato bilan oladi (sochilish/aim error);
//  - qurolni masofaga qarab tanlaydi (yaqin — shotgun/SMG, uzoq — snayper);
//  - yaqin masofada masofani saqlaydi, yon tomonga strafe qiladi, kam jonda dorixonaga boradi;
//  - A* yo'l bilan devor atrofidan aylanib yuradi; jamoadoshlari bilan dushman joyini ulashadi.
import { WEAPONS, WALK_SPEED, EYE_HEIGHT } from './config.js';
import { losClear, dirFromAngles, anglesFromDir } from './physics.js';

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const wrap = (a) => {
  let x = (a + Math.PI) % TAU;
  if (x < 0) x += TAU;
  return x - Math.PI;
};
const angDiff = (a, b) => Math.abs(wrap(a - b));

// Masofa bo'yicha ideal oraliq
const IDEAL = { shotgun: 6, smg: 11, pistol: 12, ak: 20, sniper: 38, knife: 1.5 };
const PREF = {
  near: ['shotgun', 'smg', 'pistol', 'ak', 'knife'],
  mid: ['ak', 'smg', 'pistol', 'shotgun', 'sniper'],
  far: ['sniper', 'ak', 'smg', 'pistol'],
};

export function createBrain(skill) {
  return {
    skill,
    target: null,
    reactT: 0,
    lastSeen: null,
    goal: null,
    goalKind: 'none',
    path: null,
    pathI: 0,
    repathT: 0,
    sampleT: 1,
    sampleX: 0,
    sampleZ: 0,
    stuckCount: 0,
    idleT: 0,
    strafeT: 0,
    strafeDir: 1,
    aimT: 0,
    errYaw: 0,
    errPitch: 0,
    burst: 0,
    burstLen: 6,
    weaponT: 0,
    pushPref: Math.random() < 0.4 + skill * 0.5,
    patrolPause: 0,
  };
}

function reactionTime(skill) {
  return lerp(0.65, 0.14, skill) + Math.random() * 0.12;
}

// Ko'rinadigan eng yaqin dushman (yoki null)
function findEnemy(bot, match) {
  let best = null;
  let bestD = Infinity;
  const ex = bot.x;
  const ey = bot.y + EYE_HEIGHT;
  const ez = bot.z;
  const [fx, fy, fz] = dirFromAngles(bot.yaw, bot.pitch);
  for (const a of match.actors) {
    if (a === bot || a.team === bot.team || !a.alive) continue;
    const tx = a.x;
    const ty = a.y + 1.3;
    const tz = a.z;
    const dx = tx - ex;
    const dy = ty - ey;
    const dz = tz - ez;
    const d = Math.hypot(dx, dy, dz);
    if (d > 80 || d >= bestD) continue;
    // Yaqin masofada orqadan ham "eshitiladi"; uzoqda faqat oldidagi sektor ko'rinadi
    if (d > 12) {
      const dot = (dx * fx + dy * fy + dz * fz) / d;
      if (dot < -0.1) continue;
    }
    if (!losClear(match.boxes, ex, ey, ez, tx, ty, tz)) continue;
    best = a;
    bestD = d;
  }
  return best;
}

function hasAmmo(bot, key) {
  if (WEAPONS[key].melee) return true;
  const s = bot.ammo[key];
  return s.mag + s.reserve > 0;
}

function pickWeapon(bot, dist, skill) {
  const band = dist < 12 ? 'near' : dist < 35 ? 'mid' : 'far';
  for (const k of PREF[band]) {
    if (k === 'sniper' && skill < 0.5) continue;
    if (hasAmmo(bot, k)) return k;
  }
  return bot.weapon;
}

// Maqsad nuqtasiga yo'nalish (A* yo'li bo'yicha). Qaytaradi: {dx, dz} yoki {arrived:true}
function steer(bot, br, gx, gz, nav) {
  const dGoal = Math.hypot(gx - bot.x, gz - bot.z);
  if (dGoal < 1.1) return { arrived: true };
  const moved = !br.goal || Math.hypot(br.goal[0] - gx, br.goal[1] - gz) > 2.5;
  if (!br.path || moved || br.repathT <= 0) {
    br.path = nav.findPath(bot.x, bot.z, gx, gz);
    br.pathI = 0;
    br.repathT = 1.2;
    br.goal = [gx, gz];
    if (!br.path) return { blocked: true };
  }
  while (br.pathI < br.path.length) {
    const p = br.path[br.pathI];
    if (Math.hypot(p[0] - bot.x, p[1] - bot.z) < 0.7) br.pathI++;
    else break;
  }
  const wp = br.pathI < br.path.length ? br.path[br.pathI] : [gx, gz];
  return { dx: wp[0] - bot.x, dz: wp[1] - bot.z };
}

// Har kadr: botning mantig'i. match — Match obyekti (actors, boxes, nav, ...)
export function updateBot(bot, dt, match) {
  const br = bot.brain;
  const skill = br.skill;
  const nav = match.nav;

  br.reactT -= dt;
  br.repathT -= dt;
  br.weaponT -= dt;
  br.aimT -= dt;
  br.strafeT -= dt;
  br.idleT -= dt;

  // 1) Ko'rish
  const enemy = findEnemy(bot, match);
  if (enemy !== br.target) {
    br.target = enemy;
    if (enemy) br.reactT = reactionTime(skill);
  }
  if (enemy) {
    br.lastSeen = { x: enemy.x, z: enemy.z, t: match.elapsed };
    match.shareIntel(bot.team, enemy.x, enemy.z);
  }
  const dist = enemy ? Math.hypot(enemy.x - bot.x, enemy.z - bot.z) : 0;

  // 2) Vaziyat va harakat maqsadi
  const hpLow = bot.hp < 35;
  const pickup = hpLow ? match.nearestPickup(bot.x, bot.z, 45) : null;
  let mode;
  if (pickup && hpLow && (!enemy || dist > 6)) mode = 'heal';
  else if (enemy) mode = 'combat';
  else if (br.lastSeen && match.elapsed - br.lastSeen.t < 5) mode = 'search';
  else mode = 'patrol';

  let mvX = 0;
  let mvZ = 0;
  let speed = WALK_SPEED * 0.92;

  if (mode === 'combat') {
    const ux = (enemy.x - bot.x) / (dist || 1);
    const uz = (enemy.z - bot.z) / (dist || 1);
    const ideal = IDEAL[bot.weapon] || 12;
    let fwd = 0;
    if (dist > ideal + 3) fwd = 1;
    else if (dist < ideal - 3) fwd = -1;
    if (hpLow) fwd = dist < 22 ? -1 : 0; // kam jon: orqaga chekinish
    if (br.strafeT <= 0) {
      br.strafeDir = Math.random() < 0.5 ? -1 : 1;
      br.strafeT = rnd(0.7, 1.6) - skill * 0.4;
    }
    const strafe = br.strafeDir * (0.3 + 0.55 * skill);
    mvX = ux * fwd - uz * strafe;
    mvZ = uz * fwd + ux * strafe;
    speed = WALK_SPEED * 0.9;
  } else if (mode === 'heal') {
    const s = steer(bot, br, pickup.x, pickup.z, nav);
    if (s.dx !== undefined) {
      const l = Math.hypot(s.dx, s.dz) || 1;
      mvX = s.dx / l;
      mvZ = s.dz / l;
    }
  } else if (mode === 'search') {
    const ls = br.lastSeen;
    const dd = Math.hypot(ls.x - bot.x, ls.z - bot.z);
    if (dd < 2) {
      if (br.idleT <= 0) br.idleT = 1.2; // burchakda kutib turish
    } else {
      const s = steer(bot, br, ls.x, ls.z, nav);
      if (s.dx !== undefined) {
        const l = Math.hypot(s.dx, s.dz) || 1;
        mvX = s.dx / l;
        mvZ = s.dz / l;
      }
    }
  } else {
    // patrul: jamoa xabari bo'lsa va bot shunga moyil bo'lsa, o'sha tomonga bosadi
    const intel = match.intelFor(bot.team);
    if (!br.goal || br.goalKind === 'none' || br.patrolPause > 0) {
      if (br.patrolPause > 0) {
        br.patrolPause -= dt;
      } else if (intel && br.pushPref) {
        br.goal = [intel.x, intel.z];
        br.goalKind = 'push';
      } else {
        const g = nav.randomFree();
        br.goal = g;
        br.goalKind = 'patrol';
      }
    }
    if (br.goal && br.patrolPause <= 0) {
      const s = steer(bot, br, br.goal[0], br.goal[1], nav);
      if (s.arrived || s.blocked) {
        br.goalKind = 'none';
        br.goal = null;
        br.path = null;
        br.patrolPause = rnd(0.5, 2.5); // to'xtab qarash
      } else {
        const l = Math.hypot(s.dx, s.dz) || 1;
        mvX = s.dx / l;
        mvZ = s.dz / l;
      }
    }
  }

  // Tiqilib qolish nazorati (har 1 soniyada)
  br.sampleT -= dt;
  if (br.sampleT <= 0) {
    const moved = Math.hypot(bot.x - br.sampleX, bot.z - br.sampleZ);
    const wantMove = mvX !== 0 || mvZ !== 0;
    if (wantMove && moved < 0.25) {
      br.stuckCount++;
      br.goal = null;
      br.goalKind = 'none';
      br.path = null;
    }
    br.sampleX = bot.x;
    br.sampleZ = bot.z;
    br.sampleT = 1;
  }

  // Harakat (gravitatsiya ham shu yerda)
  let vx = 0;
  let vz = 0;
  if (mvX !== 0 || mvZ !== 0) {
    const l = Math.hypot(mvX, mvZ) || 1;
    vx = (mvX / l) * speed;
    vz = (mvZ / l) * speed;
  }
  match.stepActor(bot, vx, vz, dt);

  // 3) Qurol tanlash va qayta o'qlash
  if (enemy && br.weaponT <= 0 && bot.reloadT <= 0) {
    br.weaponT = 1.2;
    const k = pickWeapon(bot, dist, skill);
    if (k !== bot.weapon) match.equip(bot, k);
  }
  const W = WEAPONS[bot.weapon];
  if (!W.melee && !enemy && bot.reloadT <= 0 && bot.ammo[bot.weapon].mag < W.mag && bot.ammo[bot.weapon].reserve > 0) {
    match.startReload(bot);
  }

  // 4) Nishon olish (aim) — xato bilan
  let desYaw = bot.yaw;
  let desPitch = bot.pitch;
  if (enemy) {
    const ey = bot.y + EYE_HEIGHT;
    const aim = anglesFromDir(enemy.x - bot.x, enemy.y + 1.3 - ey, enemy.z - bot.z);
    if (br.aimT <= 0) {
      br.aimT = rnd(0.22, 0.4);
      const moving = Math.hypot(bot.vx || 0, bot.vz || 0) > 2;
      const errDeg = lerp(4.5, 0.5, skill) * (moving ? 1.6 : 1);
      const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 0.8;
      br.errYaw = gauss() * errDeg * DEG;
      br.errPitch = gauss() * errDeg * 0.6 * DEG;
    }
    desYaw = aim.yaw + br.errYaw;
    desPitch = aim.pitch + br.errPitch;
  } else if (mvX !== 0 || mvZ !== 0) {
    desYaw = Math.atan2(-mvX, -mvZ);
    desPitch = 0;
  }
  const turn = (140 + 420 * skill) * DEG * dt;
  bot.yaw += clamp(wrap(desYaw - bot.yaw), -turn, turn);
  bot.pitch += clamp(desPitch - bot.pitch, -turn, turn);

  // 5) O'q otish
  if (enemy && br.reactT <= 0 && bot.fireCd <= 0 && bot.reloadT <= 0 && bot.alive) {
    const tol = (W.melee ? 14 : 3.2 + (1 - skill) * 2) * DEG;
    if (W.melee ? dist <= W.range : dist <= W.range) {
      if (angDiff(bot.yaw, desYaw) < tol && angDiff(bot.pitch, desPitch) < tol * 1.4) {
        const fired = match.tryFire(bot);
        if (fired && W.auto) {
          br.burst++;
          if (br.burst >= br.burstLen) {
            br.burst = 0;
            br.burstLen = Math.floor(rnd(4, 9));
            bot.fireCd = Math.max(bot.fireCd, rnd(0.18, 0.45) * (1.15 - skill));
          }
        }
      }
    }
  }
}
