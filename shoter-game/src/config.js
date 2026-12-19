// Umumiy sozlamalar: o'yinchi, qurollar, reyting darajalari, grafik sifati va rejimlar.

export const EYE_HEIGHT = 1.62;
export const BODY_HEIGHT = 1.8;
export const BODY_RADIUS = 0.4;
export const WALK_SPEED = 6.0;
export const SPRINT_SPEED = 8.6;
export const ADS_MUL = 0.55; // nishonga olganda harakat tezligi
export const JUMP_SPEED = 7.4;
export const GRAVITY = 24;
export const MAX_HP = 100;
export const PLAYER_RESPAWN = 3;
export const INVULN_AFTER_SPAWN = 1.0;
export const PICKUP_HEAL = 35;
export const PICKUP_RESPAWN = 25;
export const HEADSHOT_MUL = 2.0;

export const WEAPON_ORDER = ['ak', 'smg', 'shotgun', 'sniper', 'pistol', 'knife'];

// rate = soniyasiga o'q; spread/adsSpread = gradus; range/falloff = metr
export const WEAPONS = {
  ak: {
    name: 'AK-47', label: 'SHTURM', slot: 1, damage: 30, rate: 9.5, mag: 30, reserve: 150,
    reload: 2.4, spread: 0.9, adsSpread: 0.4, recoil: 1.6, auto: true, range: 250, falloff: 60,
    adsFov: 52, sound: 'rifle', color: 0x3b3a2c, length: 0.95,
  },
  smg: {
    name: 'Vektor SMG', label: 'AVTOMAT', slot: 1, damage: 18, rate: 14, mag: 30, reserve: 180,
    reload: 2.0, spread: 1.5, adsSpread: 0.9, recoil: 0.7, auto: true, range: 90, falloff: 35,
    adsFov: 60, sound: 'smg', color: 0x23272d, length: 0.62,
  },
  shotgun: {
    name: 'Pompa Shotgun', label: 'MILTIQ', slot: 1, damage: 12, pellets: 9, rate: 1.1, mag: 6, reserve: 36,
    reload: 3.0, spread: 4.2, adsSpread: 3.0, recoil: 3.2, auto: false, range: 45, falloff: 15,
    adsFov: 58, sound: 'shotgun', color: 0x4a3a2a, length: 1.05,
  },
  sniper: {
    name: 'Barrett Snayper', label: 'SNAYPER', slot: 1, damage: 115, rate: 0.85, mag: 5, reserve: 25,
    reload: 3.4, spread: 0.12, adsSpread: 0.02, recoil: 4.0, auto: false, range: 500, falloff: 200,
    adsFov: 22, sound: 'sniper', color: 0x1c2a1c, length: 1.3, scope: true,
  },
  pistol: {
    name: 'Pistolet M9', label: 'PISTOLET', slot: 2, damage: 26, rate: 4.2, mag: 12, reserve: 72,
    reload: 1.3, spread: 0.6, adsSpread: 0.3, recoil: 1.2, auto: false, range: 120, falloff: 40,
    adsFov: 55, sound: 'pistol', color: 0x2b2f36, length: 0.3,
  },
  knife: {
    name: 'Pichoq', label: 'PICHOQ', slot: 3, melee: true, damage: 65, rate: 1.7, range: 2.2,
    auto: false, color: 0xbfc5cc, length: 0.3,
  },
};

// Reyting darajalari. skill = shu darajadagi botlarning mahorati (0..1)
export const RANKS = [
  { name: 'Bronza', min: 0, color: '#c07a45', skill: 0.45 },
  { name: 'Kumush', min: 150, color: '#c4cbd3', skill: 0.55 },
  { name: 'Oltin', min: 350, color: '#f2c14e', skill: 0.64 },
  { name: 'Platina', min: 600, color: '#5fd3c4', skill: 0.72 },
  { name: 'Olmos', min: 900, color: '#6fb4ff', skill: 0.8 },
  { name: 'Master', min: 1300, color: '#b57bff', skill: 0.88 },
  { name: 'Afsona', min: 1800, color: '#ff5d73', skill: 0.96 },
];

export function rankFor(rp) {
  let r = RANKS[0];
  for (const t of RANKS) if (rp >= t.min) r = t;
  return r;
}

export const MODES = {
  casual: { name: "Oddiy o'yin", killTarget: 25, time: 360, desc: "Reyting hisobga olinmaydi. Botlarga qarshi mashq va dam olish." },
  ranked: { name: "Reytingli o'yin", killTarget: 30, time: 480, desc: "Har bir o'yin reytingni o'zgartiradi. Botlar darajangizga mos keladi." },
};

// Grafika sifati. Yuqori sifat — kuchli telefon/planshetlar uchun.
export const QUALITY = {
  low: { name: 'Past', pixelRatio: 0.75, shadows: false, shadowMap: 512, envMap: false, fogScale: 0.8 },
  mid: { name: "O'rta", pixelRatio: 1.25, shadows: true, shadowMap: 1024, envMap: true, fogScale: 1 },
  high: { name: 'Yuqori', pixelRatio: 2.0, shadows: true, shadowMap: 2048, envMap: true, fogScale: 1.1, bloom: true },
};
