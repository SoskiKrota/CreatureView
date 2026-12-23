// Геометрия живых чудес суши: Древо-мать, гигантские грибы, скелет кита.
// Все функции детерминированы; координаты локальные, y = 0 — уровень земли.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Труба вдоль кривой с переменным радиусом. opt: twist (рад), ridge (глубина борозд), hole(t, a) -> true: дыра
export function tube(points, radius, segs, sides, opt = {}) {
  const curve = new THREE.CatmullRomCurve3(points);
  const frames = curve.computeFrenetFrames(segs, false);
  const len = curve.getLength();
  const pos = [], uv = [], idx = [];
  const p = V(0, 0, 0), n = V(0, 0, 0);
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, p);
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const tw = a + (opt.twist ?? 0) * t;
      let r = radius(t, a);
      if (opt.ridge) r *= 1 + opt.ridge * (Math.sin(tw * 7) * 0.6 + Math.sin(tw * 13 + t * 9) * 0.4);
      n.copy(frames.normals[i]).multiplyScalar(Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a));
      pos.push(p.x + n.x * r, p.y + n.y * r, p.z + n.z * r);
      uv.push((tw / (Math.PI * 2)) * (opt.uRep ?? 3), (t * len) / (opt.vLen ?? 6));
    }
  }
  for (let i = 0; i < segs; i++) for (let j = 0; j < sides; j++) {
    const a = i * (sides + 1) + j, b = a + sides + 1;
    if (opt.hole?.((i + 0.5) / segs, ((j + 0.5) / sides) * Math.PI * 2, curve)) continue;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------- Древо-мать ----------
export const HOLLOW = { y: 25, dir: 0.9 }; // высота дупла и азимут входа

const trunkPts = [V(0, -4, 0), V(0.4, 6, -0.3), V(-0.6, 16, 0.5), V(0, 26, 0), V(1.6, 37, -1), V(0.4, 47, 0.8), V(-1, 55, 0)];
export const trunkRadius = (y) => y < 8 ? 6.4 - (y + 4) * 0.2 : y < 30 ? 4 + 0.6 * Math.exp(-(((y - 25) / 4) ** 2)) : Math.max(1.3, 4.1 - (y - 30) * 0.11);

// ground(x, z) -> высота земли относительно основания дерева
export function motherTree(ground, seed = 7) {
  const rand = rng(seed);
  const parts = [], leaves = [], vines = [], obstacles = [];
  const curve = new THREE.CatmullRomCurve3(trunkPts);
  const len = curve.getLength();
  const yAt = (t) => curve.getPointAt(t).y;
  const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

  // Ствол с дуплом: дыра там, где точка поверхности смотрит в сторону HOLLOW.dir
  const trunk = tube(trunkPts, (t, a) => {
    const y = yAt(t);
    return trunkRadius(y) * (1 + (y < 6 ? 0.35 * Math.max(0, Math.sin(a * 5)) * (1 - y / 6) : 0));
  }, 56, 30, { twist: 2.6, ridge: 0.13, uRep: 6, vLen: 7 });
  // вырез дупла по положению вершин
  {
    const p = trunk.attributes.position, idx = trunk.index.array, keep = [];
    for (let i = 0; i < idx.length; i += 3) {
      let x = 0, y = 0, z = 0;
      for (let k = 0; k < 3; k++) { x += p.getX(idx[i + k]) / 3; y += p.getY(idx[i + k]) / 3; z += p.getZ(idx[i + k]) / 3; }
      const c = curve.getPointAt(THREE.MathUtils.clamp((y + 4) / len, 0, 1));
      const d = angDiff(Math.atan2(z - c.z, x - c.x), HOLLOW.dir);
      if ((d / 0.62) ** 2 + ((y - HOLLOW.y) / 3) ** 2 < 1) continue;
      keep.push(idx[i], idx[i + 1], idx[i + 2]);
    }
    trunk.setIndex(keep);
  }
  parts.push(trunk);

  // Внутренность дупла: тёмная полость и валик коры вокруг входа
  const hollow = new THREE.SphereGeometry(1, 20, 14);
  hollow.scale(3.2, 3.4, 3.2).translate(0, HOLLOW.y, 0);
  const rim = [];
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * Math.PI * 2, d = HOLLOW.dir + Math.cos(a) * 0.64, y = HOLLOW.y + Math.sin(a) * 3.1;
    const r = trunkRadius(y) * 1.03;
    rim.push(V(Math.cos(d) * r, y, Math.sin(d) * r));
  }
  parts.push(tube(rim, () => 0.55, 40, 8, { uRep: 1 }));

  // Корни-арки: от ствола высоко вверх и обратно в землю, под ними проход
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rand() * 0.35;
    const reach = 15 + rand() * 8, top = 5 + rand() * 4, bend = (rand() - 0.5) * 0.5;
    const at = (r, y, da) => V(Math.cos(a + da) * r, y, Math.sin(a + da) * r);
    const end = at(reach, 0, bend);
    const gy = ground(end.x, end.z);
    const pts = [at(2.5, top + 4, 0), at(reach * 0.42, top + 1.2, bend * 0.3), at(reach * 0.72, top * 0.75 + gy * 0.6, bend * 0.8),
      at(reach * 0.95, gy + 1.2, bend), V(end.x, gy - 3, end.z)];
    pts[4].x *= 1.08; pts[4].z *= 1.08;
    parts.push(tube(pts, (t) => 2.1 * (1 - t) + 0.75, 30, 10, { twist: 4, ridge: 0.16, uRep: 2, vLen: 5 }));
    for (let k = 0; k < 2; k++) {
      const q = at(reach * (1 + k * 0.035), gy, bend);
      obstacles.push({ x: q.x, z: q.z, r: 1.1, y0: gy - 2, y1: gy + 2.5 });
    }
  }

  // Ветви-дороги: пологие, широкие, с подъёмом на концах; на них и на кроне кисти листвы
  const clump = (p, s) => leaves.push({ p: p.clone(), s, ry: rand() * 6.3, c: rand() });
  const branch = (a, y, reach, r0, rise) => {
    const at = (r, h, da = 0) => V(Math.cos(a + da) * r, h, Math.sin(a + da) * r);
    const bend = (rand() - 0.5) * 0.55;
    const pts = [at(0.8, y - 1.5), at(reach * 0.3, y + rise * 0.12, bend * 0.3), at(reach * 0.65, y + rise * 0.25, bend),
      at(reach, y + rise, bend * 0.7)];
    parts.push(tube(pts, (t) => r0 * (1 - t * 0.82), 28, 10, { twist: 2, ridge: 0.09, uRep: 2, vLen: 5 }));
    const c = new THREE.CatmullRomCurve3(pts);
    const end = c.getPoint(1);
    for (let k = 0; k < 9; k++) {
      clump(end.clone().add(V((rand() - 0.5) * 11, (rand() - 0.3) * 6, (rand() - 0.5) * 11)), 4.2 + rand() * 3);
    }
    for (let k = 0; k < 3; k++) {
      const p = c.getPoint(0.55 + k * 0.14).add(V((rand() - 0.5) * 4, 3 + rand() * 2, (rand() - 0.5) * 4));
      clump(p, 3 + rand() * 2);
    }
    for (let k = 0; k < 7; k++) {
      const t = 0.3 + rand() * 0.6, p = c.getPoint(t);
      p.y -= r0 * (1 - t * 0.82) * 0.8;
      vines.push({ p, len: 4 + rand() * 11, ry: rand() * 3.14 });
    }
  };
  [[0.0, 20, 27], [2.3, 25, 30], [4.4, 31, 28], [1.3, 36, 25], [3.4, 40, 24], [5.4, 44, 21]]
    .forEach(([a, y, r], i) => branch(a, y, r, 2.3 - i * 0.18, 6 + i * 1.2));
  for (let i = 0; i < 6; i++) branch(i * 1.07 + 0.5, 47 + (i % 3) * 3, 9 + rand() * 9, 1.3, 9 + rand() * 6);
  for (let i = 0; i < 46; i++) {
    const a = rand() * 6.283, r = Math.sqrt(rand()) * 17;
    clump(V(Math.cos(a) * r, 58 + rand() * 11 - r * 0.45, Math.sin(a) * r), 4.5 + rand() * 3);
  }

  // Столкновения ствола: кольцо цилиндров, в уровне дупла вход и середина свободны
  const ring = (rr, r, y0, y1, gap) => {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      if (gap && Math.abs(angDiff(a, HOLLOW.dir)) < 0.8) continue;
      obstacles.push({ x: Math.cos(a) * rr, z: Math.sin(a) * rr, r, y0, y1 });
    }
  };
  obstacles.push({ x: 0, z: 0, r: 5, y0: -4, y1: HOLLOW.y - 3 });
  ring(3.4, 0.9, HOLLOW.y - 3, HOLLOW.y + 3, true);
  obstacles.push({ x: 0.8, z: -0.5, r: 3.4, y0: HOLLOW.y + 3, y1: 46 });

  return { bark: mergeGeometries(parts), hollow, leaves, vines, obstacles };
}

// Кисть листвы: три слоя скрещённых карточек, нормали — от центра шара (мягкий объёмный свет)
export function leafClump(seed = 3) {
  const rand = rng(seed);
  const parts = [];
  for (let i = 0; i < 16; i++) {
    const g = new THREE.PlaneGeometry(1.05, 1.05);
    g.rotateX((rand() - 0.5) * 2.4).rotateY(rand() * 6.28);
    const a = rand() * 6.28, y = rand() * 2 - 1, r = Math.sqrt(1 - y * y) * 0.62 * Math.cbrt(rand() * 0.6 + 0.4);
    g.translate(Math.cos(a) * r, y * 0.42, Math.sin(a) * r);
    parts.push(g);
  }
  const g = mergeGeometries(parts);
  const p = g.attributes.position, n = g.attributes.normal, v = V(0, 0, 0);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); v.y = v.y * 1.6 + 0.25; v.normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

// Лиана: узкая лента длиной 1 вниз
export function vine() {
  const g = new THREE.PlaneGeometry(0.28, 1, 1, 10);
  g.translate(0, -0.5, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 + 0.8 * Math.sin(p.getY(i) * 31)) + Math.sin(p.getY(i) * 9) * 0.18);
  return g;
}

// ---------- Грибы: высота 1 ----------
export function mushroomStem() {
  const pts = [[0.085, -0.06], [0.095, 0.02], [0.062, 0.12], [0.048, 0.4], [0.044, 0.68], [0.052, 0.86], [0.02, 0.9]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const ring = new THREE.LatheGeometry([new THREE.Vector2(0.048, 0.7), new THREE.Vector2(0.1, 0.63), new THREE.Vector2(0.105, 0.6)], 14);
  return mergeGeometries([new THREE.LatheGeometry(pts, 14), ring]);
}

export function mushroomCap(R = 0.4) {
  const pts = [[R * 0.97, 0.795], [R, 0.815], [R * 0.92, 0.87], [R * 0.72, 0.935], [R * 0.45, 0.985], [R * 0.2, 1.005], [0.001, 1.01]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry(pts, 28);
}

// Пластинки: складчатый диск под шляпкой
export function mushroomGills(R = 0.4) {
  const n = 120, pos = [], col = [], idx = [];
  for (let j = 0; j <= n; j++) {
    const a = (j / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), fold = j % 2 ? 0.022 : 0;
    [[0.05, 0.875 - fold * 0.3], [R * 0.6, 0.855 - fold * 1.6], [R * 0.975, 0.797 - fold * 0.2]].forEach(([r, y], k) => {
      pos.push(c * r, y, s * r);
      const l = (j % 2 ? 1 : 0.55) * (0.55 + k * 0.22);
      col.push(l, l, l);
    });
    if (j < n) for (let k = 0; k < 2; k++) {
      const a0 = j * 3 + k, b = a0 + 3;
      idx.push(a0, b, a0 + 1, a0 + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ---------- Скелет кита, длина ~35 м вдоль +x. ground(x, z) — высота песка относительно центра ----------
export function whaleSkeleton(ground, seed = 5) {
  const rand = rng(seed);
  const parts = [], obstacles = [];
  const zAt = (x) => Math.sin(x * 0.11) * 1.6 + (x < -8 ? (x + 8) ** 2 * 0.025 : 0);
  const spineY = (x) => ground(x, zAt(x)) + (x > -4 ? 1.1 : Math.max(-0.2, 1.1 + (x + 4) * 0.11));

  // позвонки с отростками
  for (let x = -17; x <= 9; x += 0.82) {
    const s = x > -4 ? 1 : Math.max(0.28, 1 + (x + 4) * 0.055), y = spineY(x), z = zAt(x);
    const body = new THREE.CylinderGeometry(0.62 * s, 0.62 * s, 0.62, 10);
    body.rotateZ(Math.PI / 2).rotateX(rand()).translate(x, y, z);
    parts.push(body);
    if (s > 0.45) {
      parts.push(tube([V(x, y + 0.4 * s, z), V(x - 0.35, y + 1.7 * s, z + (rand() - 0.5) * 0.3)], (t) => 0.22 * s * (1 - t * 0.6), 3, 6));
      parts.push(tube([V(x, y, z - 1.3 * s), V(x, y + 0.15, z), V(x, y, z + 1.3 * s)], () => 0.14 * s, 6, 5));
    }
  }
  // рёбра-арки: вниз в песок; часть обломана
  for (let i = 0; i < 12; i++) {
    const x = -5 + i * 1.12, k = Math.sin(Math.PI * (i + 1.5) / 14);
    for (const side of [-1, 1]) {
      const broken = rand() < 0.14;
      const w = 2 + 3.6 * k, h = 1.6 + 4.2 * k, y = spineY(x), z = zAt(x);
      const lean = (rand() - 0.5) * 0.5 - 0.3;
      const foot = ground(x + lean * 2, z + side * w * 0.85) - 0.9;
      const pts = [V(x, y + 0.2, z + side * 0.4), V(x + lean * 0.4, y + h * 0.62, z + side * w * 0.55),
        V(x + lean, y + h * 0.5, z + side * w), V(x + lean * 1.6, y - h * 0.02, z + side * w * 1.06), V(x + lean * 2, foot, z + side * w * 0.85)];
      const use = broken ? pts.slice(0, 3) : pts;
      parts.push(tube(use, (t) => 0.3 * (1 - 0.55 * t) * (0.6 + 0.4 * k), 20, 7));
      if (!broken) obstacles.push({ x: x + lean * 2, z: z + side * w * 0.95, r: 0.45, y0: foot, y1: foot + 4 });
    }
  }
  // череп: длинный клюв, свод, нижние челюсти
  const sk = (x, y) => V(x, spineY(9) + y, zAt(9));
  const dome = new THREE.SphereGeometry(1, 18, 12);
  dome.scale(2.5, 1.5, 2.1).translate(11.3, spineY(9) + 0.2, zAt(9));
  parts.push(dome);
  for (const side of [-1, 1]) {
    const z = (p, o) => { p.z += side * o; return p; };
    parts.push(tube([z(sk(11.5, 0.9), 1.3), z(sk(14.5, 0.4), 1.0), z(sk(18.5, -0.5), 0.3)], (t) => 0.75 * (1 - t * 0.8), 16, 8));
    parts.push(tube([z(sk(10.8, -0.2), 1.9), z(sk(13.8, -0.9), 3.1), z(sk(16.8, -1.1), 2.2), z(sk(18.8, -1), 0.3)], (t) => 0.42 * (1 - t * 0.45), 24, 8));
    const orbit = new THREE.TorusGeometry(0.75, 0.25, 7, 14);
    orbit.rotateX(Math.PI / 2 - side * 0.7).translate(10.6, spineY(9) + 0.3, zAt(9) + side * 2);
    parts.push(orbit);
  }
  for (const [x, r] of [[11.3, 2.2], [14.5, 1.3], [17, 0.8]]) {
    obstacles.push({ x, z: zAt(9), r, y0: spineY(9) - 2, y1: spineY(9) + 1.4 });
  }
  for (let x = -12; x <= 8; x += 2) obstacles.push({ x, z: zAt(x), r: 0.7, y0: spineY(x) - 2, y1: spineY(x) + 0.8 });

  const g = mergeGeometries(parts.map((p) => { p.deleteAttribute('uv'); return p; }));
  return { geometry: g, obstacles };
}
