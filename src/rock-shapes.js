// Геометрия каменных чудес: всё процедурно, нормали плоские, цвет в вершинах
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2, { lerp, clamp } = THREE.MathUtils;
export const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };

function noise(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const f = (t) => t * t * (3 - 2 * t), u = f(x - i), v = f(y - j), w = f(z - k);
  const h = (a, b, c) => hash(a + b * 57 + c * 113);
  return lerp(lerp(lerp(h(i, j, k), h(i + 1, j, k), u), lerp(h(i, j + 1, k), h(i + 1, j + 1, k), u), v),
    lerp(lerp(h(i, j, k + 1), h(i + 1, j, k + 1), u), lerp(h(i, j + 1, k + 1), h(i + 1, j + 1, k + 1), u), v), w);
}
export const fbm = (p, s) => noise(p.x * s, p.y * s, p.z * s) * 0.65 + noise(p.x * s * 2.7, p.y * s * 2.7, p.z * s * 2.7) * 0.35;

const STRATA = [0x8d8276, 0x9a8a74, 0x77706a, 0xa5907a, 0x6e6660, 0x938a80].map((c) => new THREE.Color(c));
export const strata = (p) => STRATA[Math.floor(hash(Math.floor((p.y + fbm(p, 0.08) * 4) / 2.3)) * STRATA.length)];
const col = (c) => { const x = new THREE.Color(c); return () => x; };

// Накопитель треугольников; bob — фаза покачивания, sway — амплитуда колыхания
export class Builder {
  constructor() { this.pos = []; this.color = []; this.aBob = []; this.aSway = []; this.aGlow = []; this.bob = 0; this.glow = null; }
  tri(a, b, c, color, sway = [0, 0, 0]) {
    [a, b, c].forEach((p, i) => {
      const k = color(p), g = this.glow?.(p);
      this.pos.push(p.x, p.y, p.z); this.color.push(k.r, k.g, k.b);
      this.aBob.push(this.bob); this.aSway.push(sway[i]);
      this.aGlow.push(g?.r ?? 0, g?.g ?? 0, g?.b ?? 0);
    });
  }
  quad(a, b, c, d, color) { this.tri(a, b, c, color); this.tri(a, c, d, color); }
  // Сетка nu x nv по P(u, v); skip(i, j) — дыра
  grid(nu, nv, P, color, skip) {
    const pts = Array.from({ length: nu + 1 }, (_, i) => Array.from({ length: nv + 1 }, (_, j) => P(i / nu, j / nv)));
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      if (!skip?.(i, j)) this.quad(pts[i][j], pts[i + 1][j], pts[i + 1][j + 1], pts[i][j + 1], color);
    }
    return pts;
  }
  blob(c, rx, ry, rz, color, rough = 0.6, detail = 2) {
    const src = new THREE.IcosahedronGeometry(1, detail).attributes.position;
    const pts = Array.from({ length: src.count }, (_, i) => {
      const p = V().fromBufferAttribute(src, i), k = 1 + (fbm(p.clone().add(c), 1.7) - 0.5) * rough * 2;
      return p.multiply(V(rx * k, ry * k, rz * k)).add(c);
    });
    for (let i = 0; i < pts.length; i += 3) this.tri(pts[i], pts[i + 1], pts[i + 2], color);
  }
  // Сужающийся ствол по точкам (корни, сталактиты)
  horn(pts, r, color, sides = 5) {
    const ring = (i) => Array.from({ length: sides }, (_, s) => {
      const a = (s / sides) * TAU, k = r * (1 - i / (pts.length - 1)) + 0.03;
      return V(Math.cos(a) * k, 0, Math.sin(a) * k).add(pts[i]);
    });
    for (let i = 0; i < pts.length - 1; i++) {
      const A = ring(i), B = ring(i + 1);
      for (let s = 0; s < sides; s++) this.quad(A[s], A[(s + 1) % sides], B[(s + 1) % sides], B[s], color);
    }
  }
  // Свисающая лиана: лента с листьями
  vine(top, len, seed, color = col(0x3f6b2a)) {
    const n = Math.ceil(len / 1.6), dir = V(Math.cos(seed * 7), 0, Math.sin(seed * 7));
    let prev = top.clone();
    for (let i = 1; i <= n; i++) {
      const p = top.clone().add(V(Math.sin(i * 0.8 + seed) * 0.35, -(i / n) * len, Math.cos(i * 0.6 + seed) * 0.35));
      const s0 = ((i - 1) / n) ** 2 * 1.4, s1 = (i / n) ** 2 * 1.4, w = dir.clone().multiplyScalar(0.12);
      this.tri(prev.clone().sub(w), prev.clone().add(w), p, color, [s0, s0, s1]);
      for (const k of [1, -1]) {
        const tip = p.clone().addScaledVector(dir, k * (0.7 + hash(seed + i) * 0.6)).add(V(0, -0.3, 0));
        this.tri(p, tip, p.clone().add(V(0, 0.55, 0)), color, [s1, s1, s1]);
      }
      prev = p;
    }
  }
  tuft(p, h, color) {
    for (let b = 0; b < 4; b++) {
      const a = hash(p.x * 3 + b) * TAU, d = V(Math.cos(a), 0, Math.sin(a));
      const tip = p.clone().addScaledVector(d, h * 0.6).add(V(0, h, 0));
      this.tri(p.clone().add(V(d.z * 0.2, 0, -d.x * 0.2)), p.clone().add(V(-d.z * 0.2, 0, d.x * 0.2)), tip, color, [0, 0, 0.15]);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    for (const [name, data, n] of [['position', this.pos, 3], ['color', this.color, 3], ['aBob', this.aBob, 1], ['aSway', this.aSway, 1], ['aGlow', this.aGlow, 3]]) {
      g.setAttribute(name, new THREE.Float32BufferAttribute(data, n));
    }
    g.computeVertexNormals();
    return g;
  }
}

// Арка: центр {x,z} посреди реки, dir — поперёк реки
export function arch(world, c, dir) {
  const rock = new Builder(), green = new Builder(), obstacles = [];
  const side = V(-dir.z, 0, dir.x), HALF = 34, at = (s) => V(c.x + dir.x * s, 0, c.z + dir.z * s);
  const foot = [-HALF, HALF].map((s) => { const p = at(s); return Math.min(world.heightAt(p.x, p.z), 8) - 6; });
  const curve = (u) => {
    const base = lerp(foot[0], foot[1], (u + 1) / 2);
    return at(u * HALF).setY(base + (42 - base) * Math.sqrt(Math.max(0, 1 - u * u)) ** 0.9);
  };
  const size = (u) => ({ w: lerp(5, 9.5, Math.abs(u) ** 3), h: lerp(3.6, 7, Math.abs(u) ** 3) });
  rock.grid(110, 28, (i, j) => {
    const u = i * 2 - 1, a = j * TAU, p = curve(u), { w, h } = size(u);
    const t = curve(clamp(u + 0.01, -1, 1)).sub(curve(clamp(u - 0.01, -1, 1))).normalize();
    const up = V().crossVectors(side, t).normalize();
    if (up.y < 0 && Math.abs(u) < 0.9) up.negate();
    const sq = (x) => Math.sign(x) * Math.abs(x) ** 0.7;
    const q = p.clone().addScaledVector(side, sq(Math.cos(a)) * w).addScaledVector(up, sq(Math.sin(a)) * h);
    const k = 1 + (fbm(q, 0.13) - 0.5) * 0.8 + (hash(Math.floor(q.y / 2.3)) - 0.5) * 0.24;
    return q.sub(p).multiplyScalar(k).add(p);
  }, strata);
  for (let i = 0; i < 26; i++) {
    const end = i % 2, a = hash(i) * TAU, d = 4 + hash(i + 40) * 7;
    const p = at((end ? 1 : -1) * (HALF + Math.cos(a) * d * 0.5)).addScaledVector(side, Math.sin(a) * d);
    const s = 2 + hash(i + 80) * 4;
    p.y = world.heightAt(p.x, p.z) + s * 0.2;
    rock.blob(p, s, s * 1.2, s, strata);
    obstacles.push({ x: p.x, z: p.z, r: s * 0.85, y0: p.y - s * 2, y1: p.y + s });
  }
  for (let i = 0; i <= 40; i++) {
    const u = i / 20 - 1, p = curve(u), { w, h } = size(u);
    // у крутых ног цилиндр вытянут по высоте, чтобы не было щелей
    const dy = Math.max(h, Math.abs(curve(Math.min(1, u + 0.05)).y - curve(Math.max(-1, u - 0.05)).y) / 2);
    obstacles.push({ x: p.x, z: p.z, r: Math.min(w, 7.5) * 0.9, y0: p.y - dy * 0.9, y1: p.y + dy * 0.9 });
  }
  for (let i = 0; i < 70; i++) {
    const u = hash(i + 3) * 1.4 - 0.7, k = i % 2 ? 1 : -1, p = curve(u), { w, h } = size(u);
    p.addScaledVector(side, k * w * (0.75 + hash(i) * 0.25)).y -= h * 0.5;
    green.vine(p, 5 + hash(i + 9) * 15, i);
  }
  for (let i = 0; i < 260; i++) {
    const u = hash(i + 500) * 1.6 - 0.8, p = curve(u), { w, h } = size(u);
    p.addScaledVector(side, (hash(i + 7) - 0.5) * w * 1.6).y += h * 0.95;
    green.tuft(p, 0.8 + hash(i) * 1.4, col(i % 3 ? 0x6f8f35 : 0x94a345));
  }
  return { rock: rock.build(), green: green.build(), obstacles, curve };
}

// Базальтовые столбы: [{x, z, base, top, r, shade}], ступенями в сторону sea
export function pillars(world, c, sea) {
  const list = [], R = 2, dx = R * Math.sqrt(3), dz = R * 1.5, high = Math.max(8, world.heightAt(c.x - sea.x * 45, c.z - sea.z * 45));
  for (let row = -32; row <= 32; row++) for (let q = -28; q <= 28; q++) {
    const x = q * dx + (row & 1) * dx / 2, z = row * dz, d = Math.hypot(x, z);
    const n = fbm(V(c.x + x, 0, c.z + z), 0.055);
    if (d > 32 + n * 34) continue;
    const t = clamp((x * sea.x + z * sea.z + 45) / 90, 0, 1);
    const step = Math.floor((lerp(high + 16, 2, t) + (n - 0.5) * 22) / 2.6) * 2.6 + hash(q * 91 + row) * 1.6;
    const ground = world.heightAt(c.x + x, c.z + z);
    if (step < ground + 0.6 && hash(q + row * 13) < 0.6) continue;
    list.push({ x: c.x + x, z: c.z + z, base: ground - 5, top: Math.max(step, ground + 0.7), r: R * 1.01, shade: 0.7 + hash(q * 7 + row * 3) * 0.55 });
  }
  return list;
}

// Парящие скалы: общая сетка, каждая качается своей фазой
export function skyland(c, alt) {
  const rock = new Builder(), green = new Builder();
  const isles = [[0, 0, 0, 19], [42, 12, -14, 12], [-38, 24, 9, 13], [8, 50, -6, 10], [-18, -46, 14, 11], [48, -36, 6, 8], [-55, -16, -12, 7]]
    .map(([x, z, y, R], i) => ({ x: c.x + x, z: c.z + z, y: alt + y, R, phase: i * 1.9 }));
  for (const [n, s] of isles.entries()) {
    rock.bob = green.bob = s.phase;
    const depth = s.R * 1.7, edge = (a) => s.R * (0.8 + fbm(V(Math.cos(a) * 2 + n * 9, 0, Math.sin(a) * 2), 1) * 0.45);
    rock.grid(44, 22, (u, v) => {
      const a = u * TAU, cap = v < 0.3, k = cap ? v / 0.3 : (v - 0.3) / 0.7;
      const p = V(Math.cos(a), 0, Math.sin(a));
      const rr = edge(a) * (cap ? k : 1 - k ** 1.2);
      p.multiplyScalar(rr).add(V(s.x, cap ? s.y + (1 - k) * 0.8 : s.y - depth * k, s.z));
      if (!cap) p.x += (fbm(p, 0.2) - 0.5) * s.R * 0.6 * Math.sin(k * 3), p.z += (fbm(p, 0.23) - 0.5) * s.R * 0.6 * Math.sin(k * 3);
      return p;
    }, (p) => (p.y > s.y - 1 ? new THREE.Color(0x6c8a3a) : strata(p)));
    const spot = (i, k) => {
      const a = hash(i + n * 71) * TAU, d = Math.sqrt(hash(i + n * 37 + 5)) * edge(a) * k;
      return V(s.x + Math.cos(a) * d, s.y + (1 - d / edge(a)) * 0.6, s.z + Math.sin(a) * d);
    };
    for (let i = 0; i < s.R * 16; i++) green.tuft(spot(i, 0.95), 0.7 + hash(i) * 1.1, col([0x6f9436, 0x8aa344, 0x557d2e][i % 3]));
    for (let i = 0; i < s.R * 0.6; i++) {
      const p = spot(i + 900, 0.75), r = 1 + hash(i + n) * 1.6;
      green.blob(p.add(V(0, r * 0.5, 0)), r, r * 0.75, r, col(i % 2 ? 0x3f6e2c : 0x55802f), 0.5, 1);
    }
    for (let i = 0; i < 16; i++) {
      const a = hash(i * 3 + n) * TAU, k = 0.15 + hash(i + n * 5) * 0.6, rr = edge(a) * (1 - k ** 1.2) * 0.9;
      const from = V(s.x + Math.cos(a) * rr, s.y - depth * k, s.z + Math.sin(a) * rr), len = 5 + hash(i + 2) * s.R;
      rock.horn(Array.from({ length: 6 }, (_, j) => from.clone().add(V(Math.sin(j + i) * 0.7 + Math.cos(a) * j * 0.3, -len * j / 5, Math.cos(j * 1.4 + i) * 0.7))), 0.45, col(0x5a4432), 4);
    }
    for (let i = 0; i < 14; i++) {
      const a = hash(i * 5 + n) * TAU;
      green.vine(V(s.x + Math.cos(a) * edge(a) * 0.97, s.y - 0.5, s.z + Math.sin(a) * edge(a) * 0.97), 3 + hash(i) * 8, i + n);
    }
  }
  return { rock: rock.build(), green: green.build(), isles };
}
