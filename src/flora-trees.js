// Процедурные деревья: пальмы, высокое тропическое с лианами, берёза. Отдают то же, что GLB: {trunk, leaves} + карты
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const rng = (seed) => () => (seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296;

function mesh() {
  const pos = [], nor = [], uv = [], idx = [];
  return {
    // ряды точек [{p, n, u, v}] сшиваются в ленту
    strip(rows) {
      const start = pos.length / 3, w = rows[0].length;
      for (const row of rows) for (const { p, n, u, v } of row) { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); uv.push(u, v); }
      for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < w; j++) {
        const a = start + i * w + j, b = a + w;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    },
    // труба по точкам с радиусом от r0 к r1
    tube(points, r0, r1, sides) {
      this.strip(points.map((p, i) => {
        const dir = points[Math.min(i + 1, points.length - 1)].clone().sub(points[Math.max(i - 1, 0)]).normalize();
        const a = V(0, 0, 1).cross(dir);
        if (a.lengthSq() < 1e-4) a.set(1, 0, 0);
        a.normalize();
        const b = dir.clone().cross(a), r = r0 + (r1 - r0) * (i / (points.length - 1));
        return Array.from({ length: sides + 1 }, (_, j) => {
          const t = (j / sides) * Math.PI * 2, n = a.clone().multiplyScalar(Math.cos(t)).addScaledVector(b, Math.sin(t));
          return { p: p.clone().addScaledVector(n, r), n, u: (j / sides) * 2, v: p.y * 0.5 };
        });
      }));
    },
    // плоская карточка листвы; нормаль смотрит от центра кроны, чтобы крона освещалась объёмно
    card(c, size, r, center) {
      const x = V(r() - 0.5, (r() - 0.5) * 0.7, r() - 0.5).normalize();
      const y = V(r() - 0.5, r() * 0.8, r() - 0.5).cross(x).normalize();
      const n = c.clone().sub(center).normalize().add(V(0, 0.6, 0)).normalize();
      this.strip([0, 1].map((v) => [0, 1].map((u) => ({
        p: c.clone().addScaledVector(x, (u - 0.5) * size).addScaledVector(y, (v - 0.5) * size), n, u, v,
      }))));
    },
    build() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      return g;
    },
  };
}

function palm(seed, height, near) {
  const r = rng(seed), trunk = mesh(), leaves = mesh(), lean = 0.5 + r() * 0.5, top = height - 1.4;
  const points = near ? 9 : 4;
  const path = Array.from({ length: points }, (_, i) => {
    const t = i / (points - 1);
    return V(lean * t * t, top * t - (i ? 0 : 0.3), 0);
  });
  trunk.tube(path, 0.27, 0.15, near ? 8 : 5);
  const head = path[path.length - 1], count = near ? 15 : 11, segs = near ? 8 : 4;
  for (let f = 0; f < count; f++) {
    const a = f * 2.4 + r() * 0.5, lift = 1.25 - (f / count) * 1.3 + r() * 0.2, len = 3.2 + r() * 0.9;
    const out = V(Math.cos(a), 0, Math.sin(a)), side = V(-out.z, 0, out.x), p = head.clone();
    const rows = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, pitch = lift - t * t * 1.9;
      const dir = out.clone().multiplyScalar(Math.cos(pitch)).add(V(0, Math.sin(pitch), 0));
      if (s) p.addScaledVector(dir, len / segs);
      const n = side.clone().cross(dir).normalize();
      if (n.y < 0) n.negate();
      const w = 0.85 * (1 - t * t * 0.5);
      rows.push([-1, 0, 1].map((k) => ({
        p: p.clone().addScaledVector(side, k * w).add(V(0, -Math.abs(k) * w * 0.35, 0)), n, u: (k + 1) / 2, v: t,
      })));
    }
    leaves.strip(rows);
  }
  return { trunk: trunk.build(), leaves: leaves.build() };
}

// крона из веток и комков карточек; lianas — свисающие плети
function crowned(seed, o, near) {
  const r = rng(seed), trunk = mesh(), leaves = mesh(), { height, fork, spread, girth, clumps, cards, card, lianas } = o;
  const center = V(0, height - spread * 0.55, 0);
  trunk.tube([V(0, -0.3, 0), V(0, 1.2, 0), V((r() - 0.5) * 0.4, fork, (r() - 0.5) * 0.4), V(0, center.y, 0)], girth, girth * 0.4, near ? 9 : 5);
  const ends = [];
  for (let i = 0; i < clumps; i++) {
    const a = i * 2.4 + r(), d = spread * (i ? 0.35 + r() * 0.65 : 0);
    const end = V(Math.cos(a) * d, center.y + (r() - 0.45) * spread * o.tall, Math.sin(a) * d);
    ends.push(end);
    const from = V(0, fork + r() * (center.y - fork) * 0.7, 0);
    trunk.tube([from, from.clone().lerp(end, 0.55).add(V(0, 0.5, 0)), end], girth * 0.3, 0.04, near ? 5 : 3);
    const n = near ? cards : Math.ceil(cards / 3), size = near ? card : card * 1.6;
    for (let k = 0; k < n; k++) {
      const p = V(r() - 0.5, (r() - 0.5) * 0.65, r() - 0.5).multiplyScalar(spread * 0.75).add(end);
      leaves.card(p, size * (0.8 + r() * 0.4), r, center);
    }
  }
  for (let i = 0; i < lianas; i++) {
    const end = ends[1 + (i % (ends.length - 1))], len = 3 + r() * 5;
    const x = end.x + (r() - 0.5), z = end.z + (r() - 0.5), swing = (r() - 0.5) * 0.9;
    const points = near ? 6 : 3;
    const path = Array.from({ length: points }, (_, k) => {
      const t = k / (points - 1);
      return V(x + Math.sin(t * Math.PI) * swing, end.y - len * t, z + Math.sin(t * 5 + i) * 0.15);
    });
    trunk.tube(path, 0.045, 0.02, 3);
    if (near) for (let k = 1; k < path.length; k++) leaves.card(path[k], 0.55, r, center);
  }
  return { trunk: trunk.build(), leaves: leaves.build() };
}

const JUNGLE = { height: 15, fork: 7, spread: 4.2, girth: 0.45, clumps: 10, cards: 22, card: 1.5, tall: 0.6, lianas: 9 };
const BIRCH = { height: 10, fork: 3.5, spread: 2.3, girth: 0.2, clumps: 9, cards: 20, card: 0.95, tall: 1.9, lianas: 0 };
const BUILD = {
  palm1: (near) => palm(5, 11, near),
  palm2: (near) => palm(17, 8, near),
  jungle1: (near) => crowned(31, JUNGLE, near),
  birch1: (near) => crowned(47, BIRCH, near),
};

function canvas(w, h, draw, color = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), rng(w + h * 7));
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const bark = (base, marks) => {
  const t = canvas(256, 256, (g, r) => {
    g.fillStyle = base;
    g.fillRect(0, 0, 256, 256);
    marks(g, r);
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
};

function leaf(g, x, y, angle, len, width, color) {
  g.save();
  g.translate(x, y);
  g.rotate(angle);
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, 0);
  g.quadraticCurveTo(len * 0.45, -width, len, 0);
  g.quadraticCurveTo(len * 0.45, width, 0, 0);
  g.fill();
  g.strokeStyle = 'rgba(210,235,120,0.55)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(len * 0.85, 0);
  g.stroke();
  g.restore();
}

const cluster = (count, len, width, hue) => canvas(512, 512, (g, r) => {
  for (let i = 0; i < count; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * (250 - len);
    leaf(g, 256 + Math.cos(a) * d, 256 + Math.sin(a) * d, a + (r() - 0.5) * 2, len * (0.7 + r() * 0.3), width,
      `hsl(${hue + r() * 22}, ${48 + r() * 20}%, ${18 + r() * 20}%)`);
  }
});

// вайя: ось посередине, листочки косо к вершине (v = 1 — верх холста)
const frond = () => canvas(256, 512, (g, r) => {
  for (let y = 500; y > 20; y -= 13) for (const side of [-1, 1]) {
    const reach = 150 * Math.min(1, 0.35 + y / 260) * (y > 450 ? 0.6 : 1);
    leaf(g, 128, y, side > 0 ? -0.65 : Math.PI + 0.65, reach * (0.85 + r() * 0.2), 11, `hsl(${78 + r() * 26}, 58%, ${22 + r() * 16}%)`);
  }
  g.strokeStyle = '#8c8a3a';
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(128, 512);
  g.lineTo(128, 15);
  g.stroke();
});

function textures() {
  const flat = canvas(4, 4, (g) => { g.fillStyle = 'rgb(128,128,255)'; g.fillRect(0, 0, 4, 4); }, false);
  const speckle = (g, r, n, w, h, colors) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = colors[i % colors.length];
      g.fillRect(r() * 256, r() * 256, w * (0.4 + r()), h * (0.4 + r()));
    }
  };
  return {
    palm: {
      normal: flat, leaves: frond(),
      bark: bark('#8a7150', (g, r) => {
        for (let y = 0; y < 256; y += 32) { g.fillStyle = '#4e3d27'; g.fillRect(0, y, 256, 7); }
        speckle(g, r, 900, 3, 14, ['#6b5538', '#a38a64']);
      }),
    },
    jungle: {
      normal: flat, leaves: cluster(75, 105, 36, 88),
      bark: bark('#6e6552', (g, r) => speckle(g, r, 1400, 5, 22, ['#4a4233', '#8b8269', '#56603a'])),
    },
    birch: {
      normal: flat, leaves: cluster(170, 52, 19, 68),
      bark: bark('#e4e2d8', (g, r) => {
        speckle(g, r, 220, 26, 4, ['#33302a', '#8a867a']);
        speckle(g, r, 500, 6, 2, ['#b9b6aa']);
      }),
    },
  };
}

export function proceduralTrees() {
  const geo = {};
  for (const [name, make] of Object.entries(BUILD)) {
    geo[`${name}_near`] = make(true);
    geo[`${name}_far`] = make(false);
  }
  return { maps: textures(), geo };
}
