// Navigatsiya: to'siqlar bo'yicha panjara (grid) va A* yo'l qidiruvi.

export class NavGrid {
  constructor(bounds, boxes, cell = 1.5, margin = 0.6) {
    this.bounds = bounds;
    this.cell = cell;
    this.n = Math.ceil((bounds * 2) / cell);
    const n = this.n;
    this.blocked = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const cx = -bounds + (i + 0.5) * cell;
        const cz = -bounds + (j + 0.5) * cell;
        for (const b of boxes) {
          if (b.max[1] < 0.3) continue;
          if (
            cx >= b.min[0] - margin && cx <= b.max[0] + margin &&
            cz >= b.min[2] - margin && cz <= b.max[2] + margin
          ) {
            this.blocked[j * n + i] = 1;
            break;
          }
        }
      }
    }
  }

  toI(v) {
    const i = Math.floor((v + this.bounds) / this.cell);
    return Math.min(this.n - 1, Math.max(0, i));
  }

  cellToWorld(i) {
    return -this.bounds + (i + 0.5) * this.cell;
  }

  isFree(x, z) {
    return !this.blocked[this.toI(z) * this.n + this.toI(x)];
  }

  // Berilgan to'rtburchak zonada (x0,x1,z0,z1) tasodifiy bo'sh nuqta
  randomFreeIn(zone, rnd = Math.random) {
    const [x0, x1, z0, z1] = zone;
    for (let k = 0; k < 80; k++) {
      const x = x0 + rnd() * (x1 - x0);
      const z = z0 + rnd() * (z1 - z0);
      if (this.isFree(x, z)) return [x, z];
    }
    return this.randomFree(rnd);
  }

  randomFree(rnd = Math.random) {
    for (let k = 0; k < 2000; k++) {
      const i = Math.floor(rnd() * this.n);
      const j = Math.floor(rnd() * this.n);
      if (!this.blocked[j * this.n + i]) return [this.cellToWorld(i), this.cellToWorld(j)];
    }
    return [0, 0];
  }

  // Eng yaqin bo'sh nuqta (kvadrat halqalar bo'yicha)
  nearestFree(x, z) {
    const ci = this.toI(x);
    const cj = this.toI(z);
    for (let r = 0; r < 20; r++) {
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const i = ci + di;
          const j = cj + dj;
          if (i < 0 || j < 0 || i >= this.n || j >= this.n) continue;
          if (!this.blocked[j * this.n + i]) return [this.cellToWorld(i), this.cellToWorld(j)];
        }
      }
    }
    return [x, z];
  }

  // Ikki nuqta orasidagi to'g'ri chiziq bo'sh panjara orqali o'tadimi
  lineFree(x0, z0, x1, z1) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(len / (this.cell * 0.4)));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      if (this.blocked[this.toI(z0 + dz * t) * this.n + this.toI(x0 + dx * t)]) return false;
    }
    return true;
  }

  // A* yo'l. Natija: [[x,z], ...] (silliqlangan) yoki null.
  findPath(sx, sz, gx, gz) {
    const n = this.n;
    const si = this.toI(sx);
    const sj = this.toI(sz);
    let gi = this.toI(gx);
    let gj = this.toI(gz);
    if (this.blocked[gj * n + gi]) {
      const [nx, nz] = this.nearestFree(gx, gz);
      gi = this.toI(nx);
      gj = this.toI(nz);
    }
    const start = sj * n + si;
    const goal = gj * n + gi;
    if (start === goal) return [[gx, gz]];

    const N = n * n;
    const g = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const heap = new MinHeap();
    g[start] = 0;
    heap.push(this.heur(start, goal), start);
    const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    let iter = 0;
    let found = false;
    while (heap.size() > 0 && iter++ < 6000) {
      const cur = heap.pop();
      if (closed[cur]) continue;
      if (cur === goal) { found = true; break; }
      closed[cur] = 1;
      const ci = cur % n;
      const cj = (cur - ci) / n;
      for (const [di, dj, cost] of dirs) {
        const ni = ci + di;
        const nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
        const nidx = nj * n + ni;
        if (this.blocked[nidx] || closed[nidx]) continue;
        // diagonal: ikkala yonbosh to'siq bo'lmasligi kerak
        if (di !== 0 && dj !== 0) {
          if (this.blocked[cj * n + ni] || this.blocked[nj * n + ci]) continue;
        }
        const ng = g[cur] + cost;
        if (ng < g[nidx]) {
          g[nidx] = ng;
          came[nidx] = cur;
          heap.push(ng + this.heur(nidx, goal), nidx);
        }
      }
    }
    if (!found) return null;

    const cells = [];
    for (let c = goal; c !== -1; c = came[c]) {
      const ci = c % n;
      const cj = (c - ci) / n;
      cells.push([this.cellToWorld(ci), this.cellToWorld(cj)]);
      if (c === start) break;
    }
    cells.reverse();
    cells[cells.length - 1] = [gx, gz];
    // silliqlash: ko'rinadigan eng uzoq nuqtaga o'tish
    const out = [];
    let cx = sx;
    let cz = sz;
    let k = 0;
    while (k < cells.length) {
      let far = k;
      for (let m = cells.length - 1; m > k; m--) {
        if (this.lineFree(cx, cz, cells[m][0], cells[m][1])) { far = m; break; }
      }
      out.push(cells[far]);
      cx = cells[far][0];
      cz = cells[far][1];
      k = far + 1;
    }
    return out;
  }

  heur(idx, goal) {
    const n = this.n;
    const ai = idx % n;
    const aj = (idx - ai) / n;
    const bi = goal % n;
    const bj = (goal - bi) / n;
    const dx = Math.abs(ai - bi);
    const dz = Math.abs(aj - bj);
    return (dx + dz) + (1.414 - 2) * Math.min(dx, dz);
  }
}

// Minimal min-heap (f, value)
class MinHeap {
  constructor() {
    this.k = [];
    this.v = [];
  }
  size() {
    return this.k.length;
  }
  push(key, val) {
    const k = this.k;
    const v = this.v;
    k.push(key);
    v.push(val);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop() {
    const k = this.k;
    const v = this.v;
    const top = v[0];
    const lastK = k.pop();
    const lastV = v.pop();
    if (k.length > 0) {
      k[0] = lastK;
      v[0] = lastV;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}
