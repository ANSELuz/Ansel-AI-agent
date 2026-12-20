// The garland of lights at the top of the app and of the sign-in screen. It is decoration only: it takes no clicks,
// reads no data, and is drawn to the real width of the screen, so every bulb keeps its round shape. The bulbs shine
// with CSS (css/app.css: .xg is the glow, .xc the bulb); with "reduce motion" on in the phone, they stay lit and still.

const H = 36; // height of the drawing, px
const ROPE_Y = 5; // height where the string is held up, px from the top of the strip
const SAG = 8; // how far each swag hangs below that height, px
const SPAN = 165; // about how wide one swag is, px
const BULB_STEP = 34; // distance between bulbs along the string, px
const LEAF_STEP = 11; // distance between leaves along the string, px
const BULBS = ['#FFD36E', '#FFF1C9', '#FF6B5E', '#FFE08A']; // gold, cream, red, light gold
const ROPE = '#0B3A26';
const LEAVES = ['#1F7A4E', '#2F9664'];
const RIBBON = '#FFD36E';

// Points spaced step px apart along the length of a curve from (x1, ROPE_Y) to (x2, ROPE_Y), with control point (cx, cy).
function pointsAlong(x1, cx, cy, x2, step, start) {
  const N = 60;
  const samples = [];
  let len = 0;
  let px = x1;
  let py = ROPE_Y;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const u = 1 - t;
    const x = u * u * x1 + 2 * u * t * cx + t * t * x2;
    const y = u * u * ROPE_Y + 2 * u * t * cy + t * t * ROPE_Y;
    len += Math.hypot(x - px, y - py);
    samples.push({ x, y, s: len });
    px = x;
    py = y;
  }
  const out = [];
  let j = 1;
  for (let s = start; s < len; s += step) {
    while (j < samples.length - 1 && samples[j].s < s) j++;
    const a = samples[j - 1];
    const b = samples[j];
    out.push({ x: b.x, y: b.y, angle: Math.atan2(b.y - a.y, b.x - a.x) });
  }
  return out;
}

// A ribbon bow, with its tails, at (x, y).
function bow(x, y) {
  return `<g transform="translate(${x.toFixed(1)} ${y}) scale(.34)" fill="${RIBBON}">` +
    '<path d="M0 0C-8-16-30-14-27 1C-25 11-9 8 0 0Z"/><path d="M0 0C8-16 30-14 27 1C25 11 9 8 0 0Z"/>' +
    '<path d="M-3 2L-11 24L-5 22L0 6Z" opacity=".85"/><path d="M3 2L11 24L5 22L0 6Z" opacity=".85"/><circle r="5.5"/></g>';
}

// Draws the garland into one .xmas element, to the element's current width. Hidden elements (width 0) are left empty.
export function drawGarland(host) {
  const width = Math.round(host.clientWidth);
  if (width < 40) {
    host.replaceChildren();
    return;
  }
  const swags = Math.max(2, Math.round((width + 20) / SPAN));
  const step = (width + 20) / swags;
  let rope = '';
  let leaves = '';
  let bows = '';
  let bulbs = '';
  let light = 0;
  for (let i = 0; i < swags; i++) {
    const x1 = -10 + i * step;
    const x2 = x1 + step;
    const cx = (x1 + x2) / 2;
    const cy = ROPE_Y + 2 * SAG;
    rope += `<path d="M${x1} ${ROPE_Y}Q${cx} ${cy} ${x2} ${ROPE_Y}" fill="none" stroke="${ROPE}" stroke-width="2.4" stroke-linecap="round"/>`;
    pointsAlong(x1, cx, cy, x2, LEAF_STEP, LEAF_STEP / 2).forEach((p, k) => {
      const turn = (k % 2 ? 42 : -42) + (p.angle * 180) / Math.PI;
      leaves += `<path d="M0 0Q6 -5 15 0Q6 5 0 0Z" fill="${LEAVES[k % 2]}" ` +
        `transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)}) rotate(${turn.toFixed(1)}) scale(.62)"/>`;
    });
    pointsAlong(x1, cx, cy, x2, BULB_STEP, BULB_STEP / 2).forEach((p) => {
      const v = light++ % BULBS.length; // the colour, and the shine rhythm (css .xd0 to .xd3), of this bulb
      const bx = p.x.toFixed(1);
      const by = (p.y + 7.2).toFixed(1);
      bulbs += `<rect x="${(p.x - 2).toFixed(1)}" y="${(p.y - 0.4).toFixed(1)}" width="4" height="3.6" rx="1" fill="${ROPE}"/>` +
        `<circle class="xg xd${v}" cx="${bx}" cy="${by}" r="7" fill="url(#xm${v})"/>` +
        `<circle class="xc xd${v}" cx="${bx}" cy="${by}" r="3.4" fill="${BULBS[v]}"/>` +
        `<circle cx="${(p.x - 1.1).toFixed(1)}" cy="${(p.y + 6).toFixed(1)}" r="0.9" fill="#FFFFFF" opacity=".85"/>`;
    });
    if (i % 2 === 1) bows += bow(x1, ROPE_Y + 1); // a ribbon at every second joint, so a phone shows one
  }
  const glows = BULBS.map((c, i) => `<radialGradient id="xm${i}"><stop offset="0" stop-color="${c}" stop-opacity=".9"/>` +
    `<stop offset=".4" stop-color="${c}" stop-opacity=".3"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('');
  host.innerHTML = `<svg width="${width}" height="${H}" viewBox="0 0 ${width} ${H}" focusable="false" aria-hidden="true">` +
    `<defs>${glows}</defs>${rope}${leaves}${bows}${bulbs}</svg>`;
}

// Draws the garland in every .xmas element now, and again whenever its width changes (a turned phone, a screen shown).
export function startGarland() {
  const hosts = [...document.querySelectorAll('.xmas')];
  if ('ResizeObserver' in window) {
    const watch = new ResizeObserver((entries) => entries.forEach((entry) => drawGarland(entry.target)));
    hosts.forEach((host) => watch.observe(host));
  } else {
    const drawAll = () => hosts.forEach(drawGarland);
    window.addEventListener('resize', drawAll);
    drawAll();
  }
}
