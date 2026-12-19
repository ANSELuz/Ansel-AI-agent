// Fizika: AABB to'qnashuvlari, nurlar (ray) va o'q yo'nalishlari.

const BIG = 1e30;

// Nur (ox,oy,oz) + yo'nalish (dx,dy,dz) bilan AABB orasidagi kesishish masofasi (t).
// Yo'nalish normalizatsiya qilinmagan bo'lishi mumkin: t=1 segment oxiri.
export function rayBox(ox, oy, oz, dx, dy, dz, b) {
  const ix = dx !== 0 ? 1 / dx : BIG;
  const iy = dy !== 0 ? 1 / dy : BIG;
  const iz = dz !== 0 ? 1 / dz : BIG;
  const mn = b.min;
  const mx = b.max;
  let t1 = (mn[0] - ox) * ix;
  let t2 = (mx[0] - ox) * ix;
  let tmin = Math.min(t1, t2);
  let tmax = Math.max(t1, t2);
  t1 = (mn[1] - oy) * iy;
  t2 = (mx[1] - oy) * iy;
  tmin = Math.max(tmin, Math.min(t1, t2));
  tmax = Math.min(tmax, Math.max(t1, t2));
  t1 = (mn[2] - oz) * iz;
  t2 = (mx[2] - oz) * iz;
  tmin = Math.max(tmin, Math.min(t1, t2));
  tmax = Math.min(tmax, Math.max(t1, t2));
  if (tmax < tmin || tmax < 0) return Infinity;
  return tmin < 0 ? 0 : tmin;
}

// Ikki nuqta orasida to'siq bormi (ko'rish chizig'i)
export function losClear(boxes, ax, ay, az, bx, by, bz) {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  for (let i = 0; i < boxes.length; i++) {
    const t = rayBox(ax, ay, az, dx, dy, dz, boxes[i]);
    if (t < 0.999) return false;
  }
  return true;
}

// Silindrik tana (x,y,z = oyoq uchi) uchun AABB
export function bodyBox(a) {
  const r = a.r;
  return {
    min: [a.x - r, a.y, a.z - r],
    max: [a.x + r, a.y + a.h, a.z + r],
  };
}

// Tana harakati: har bir o'qda alohida siljitib, to'qnashuvda to'xtatish
export function moveBody(b, dx, dy, dz, boxes) {
  b.x += dx;
  collideAxis(b, boxes, 0, dx);
  b.z += dz;
  collideAxis(b, boxes, 2, dz);
  b.y += dy;
  b.onGround = false;
  collideAxis(b, boxes, 1, dy);
  if (b.y <= 0) {
    b.y = 0;
    if (b.vy < 0) b.vy = 0;
    b.onGround = true;
  }
}

function collideAxis(b, boxes, axis, d) {
  const r = b.r;
  const h = b.h;
  for (let i = 0; i < boxes.length; i++) {
    const bx = boxes[i];
    const mn = bx.min;
    const mx = bx.max;
    if (
      b.x + r <= mn[0] || b.x - r >= mx[0] ||
      b.y + h <= mn[1] || b.y >= mx[1] ||
      b.z + r <= mn[2] || b.z - r >= mx[2]
    ) continue;
    if (axis === 0) {
      if (d > 0) b.x = mn[0] - r;
      else if (d < 0) b.x = mx[0] + r;
    } else if (axis === 2) {
      if (d > 0) b.z = mn[2] - r;
      else if (d < 0) b.z = mx[2] + r;
    } else if (d < 0) {
      b.y = mx[1];
      b.vy = 0;
      b.onGround = true;
    } else if (d > 0) {
      b.y = mn[1] - h;
      b.vy = 0;
    }
  }
}

// Yaw/pitch (radian) bo'yicha birlik yo'nalish vektori. Yaw=0 -> -Z tomon.
export function dirFromAngles(yaw, pitch) {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

// Yo'nalishdan yaw/pitch
export function anglesFromDir(dx, dy, dz) {
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(dy, Math.hypot(dx, dz)),
  };
}

// Yo'nalishga tasodifiy sepilish (gradusda). Tarqalish konusi ichida.
export function spreadDir(d, deg) {
  if (deg <= 0) return d;
  // o'ng tomon = d x up (up = 0,1,0)
  let rx = -d[2];
  let ry = 0;
  let rz = d[0];
  let len = Math.hypot(rx, ry, rz);
  if (len < 1e-6) {
    rx = 1; ry = 0; rz = 0; len = 1;
  }
  rx /= len; ry /= len; rz /= len;
  // yuqoriga vektor = right x d
  const ux = ry * d[2] - rz * d[1];
  const uy = rz * d[0] - rx * d[2];
  const uz = rx * d[1] - ry * d[0];
  const r = Math.tan((deg * Math.PI) / 180) * Math.sqrt(Math.random());
  const t = Math.random() * Math.PI * 2;
  const c = Math.cos(t) * r;
  const s = Math.sin(t) * r;
  const vx = d[0] + rx * c + ux * s;
  const vy = d[1] + ry * c + uy * s;
  const vz = d[2] + rz * c + uz * s;
  const l = Math.hypot(vx, vy, vz) || 1;
  return [vx / l, vy / l, vz / l];
}
