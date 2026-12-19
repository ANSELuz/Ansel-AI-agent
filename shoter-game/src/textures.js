// Protsedural teksturalar (rasmsiz, canvas orqali) — internet kerak emas.
import * as THREE from 'three';

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function speckle(g, w, h, count) {
  for (let i = 0; i < count; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    const s = Math.random() * 2 + 0.5;
    g.fillStyle = Math.random() < 0.5
      ? `rgba(0,0,0,${(Math.random() * 0.12).toFixed(3)})`
      : `rgba(255,255,255,${(Math.random() * 0.1).toFixed(3)})`;
    g.fillRect(x, y, s, s);
  }
}

// Oddiy shovqinli yuza (beton, metall)
export function noiseTexture(color, size = 256) {
  return canvasTexture(size, size, (g, w, h) => {
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 2600);
  });
}

// Yo'l (asfalt/plitka) — chiziqli plitalar
export function pavementTexture() {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#7b7d78';
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 1800);
    g.strokeStyle = 'rgba(40,40,36,0.55)';
    g.lineWidth = 3;
    g.strokeRect(0, 0, w, h);
    g.strokeStyle = 'rgba(230,226,210,0.35)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, h / 2);
    g.lineTo(w, h / 2);
    g.stroke();
  });
}

// Qum — to'lqinli qum
export function sandTexture() {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = '#d9b97f';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = `rgba(150,110,60,${(0.06 + Math.random() * 0.1).toFixed(3)})`;
      g.lineWidth = 2 + Math.random() * 3;
      g.beginPath();
      const y0 = Math.random() * h;
      g.moveTo(0, y0);
      for (let x = 0; x <= w; x += 16) g.lineTo(x, y0 + Math.sin(x * 0.05 + i) * 6);
      g.stroke();
    }
    speckle(g, w, h, 1200);
  });
}

// Bino devori — derazalar bilan
export function buildingTexture(color) {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = color;
    g.fillRect(0, 0, w, h);
    speckle(g, w, h, 900);
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        g.fillStyle = Math.random() < 0.18 ? '#e8c46c' : '#2f4256';
        g.fillRect(14 + col * 60, 16 + row * 60, 34, 34);
        g.fillStyle = 'rgba(255,255,255,0.25)';
        g.fillRect(14 + col * 60, 16 + row * 60, 34, 3);
      }
    }
  });
}

// Osmon gradienti (fon)
export function skyTexture(top, bottom) {
  return canvasTexture(4, 256, (g, w, h) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, top);
    grd.addColorStop(1, bottom);
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
  });
}
