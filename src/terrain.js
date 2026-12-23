// Рельеф острова: высоты запечены в сетку с шагом 2 м; она же — вершины ближнего уровня детализации
import * as THREE from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { makeGroundMaterial } from './ground-material.js';

export const size = 1200;
export const waterLevel = 0;
export const lake = { x: 55, z: 40, radius: 75, depth: 22 };

const STEP = 2, SEG = size / STEP, N = SEG + 1, HALF = size / 2;
const RIVER = [[75, 65], [130, 95], [165, 170], [255, 225], [300, 320], [380, 380], [450, 450]];
const MOUNTAIN = { x: -230, z: -200, r: 200 };
const SWAMP = { x: -150, z: 170, r: 95 };
const BAY = { x: -345, z: 255, r: 130 };
const MEADOWS = [{ x: -25, z: -25, r: 90 }, { x: 215, z: -80, r: 85 }];

let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const noise = new SimplexNoise({ random });
const { smoothstep: smooth, lerp, clamp } = THREE.MathUtils;
const n2 = (x, z, f) => noise.noise(x * f, z * f);
const dist = (x, z, p) => Math.hypot(x - p.x, z - p.z);

function riverDistance(x, z) {
  let best = Infinity;
  for (let i = 1; i < RIVER.length; i++) {
    const [ax, az] = RIVER[i - 1], dx = RIVER[i][0] - ax, dz = RIVER[i][1] - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}
// Извилистое русло: расстояние считается по слегка искажённым координатам
const riverAt = (x, z) => riverDistance(x + n2(x, z, 0.018) * 11, z + n2(x + 300, z, 0.018) * 11);

function shape(x, z) {
  const wx = x + n2(x, z, 0.004) * 38, wz = z + n2(x + 517, z - 211, 0.004) * 38;
  const coast = Math.hypot(wx, wz) / (size * 0.39) + n2(x, z, 0.004) * 0.12;
  const land = 1 - smooth(coast, 0.78, 1.08);
  const hills = Math.max(0, n2(wx + 1300, wz, 0.006) + n2(wx, wz, 0.014) * 0.4) * 22;
  const detail = n2(wx, wz, 0.025) * 2.6 + n2(x, z, 0.09) * 0.5;
  let h = 5 + hills + detail;

  const m = Math.max(0, 1 - Math.hypot(wx - MOUNTAIN.x, wz - MOUNTAIN.z) / MOUNTAIN.r);
  if (m > 0) {
    const ridge = (1 - Math.abs(n2(wx, wz, 0.016))) ** 2 + (1 - Math.abs(n2(wx, wz, 0.045))) * 0.3;
    h += m ** 1.5 * 95 * (0.6 + 0.45 * ridge) + m * n2(x, z, 0.08) * 4;
  }
  const calm = 1 - smooth(dist(x, z, MEADOWS[0]), 55, 130);
  h = lerp(h, 5.5 + detail * 0.6, calm);
  h = land * h - (1 - land) * 24;

  const s = 1 - smooth(dist(wx, wz, SWAMP) / SWAMP.r, 0.5, 1);
  h = lerp(h, 0.1 + n2(x, z, 0.07) * 0.9 + n2(x, z, 0.19) * 0.25, s);

  const db = dist(wx, wz, BAY) / BAY.r;
  h = lerp(h, Math.min(h, 1.3 + n2(x, z, 0.05) * 0.4), 1 - smooth(db, 0.8, 1.35));
  h = lerp(h, Math.min(h, -11 + n2(x, z, 0.035) * 2.6), 1 - smooth(db, 0.3, 0.95));

  const r = riverAt(x, z);
  if (r < 34) h = lerp(h, Math.min(h, -3.6), 1 - smooth(r, 6, 34));

  const bowl = 1 - smooth(dist(x, z, lake) / lake.radius, 0.35, 1);
  return lerp(h, waterLevel - lake.depth - 0.5, bowl);
}

// Тепловая эрозия: крутые склоны осыпаются к соседям
function erode(h, passes = 8, talus = 1.7) {
  for (let pass = 0; pass < passes; pass++) {
    for (let j = 1; j < SEG; j++) for (let i = 1; i < SEG; i++) {
      const k = j * N + i, v = h[k];
      let low = k - 1;
      if (h[k + 1] < h[low]) low = k + 1;
      if (h[k - N] < h[low]) low = k - N;
      if (h[k + N] < h[low]) low = k + N;
      const over = v - h[low] - talus;
      if (over > 0) { h[k] -= over * 0.3; h[low] += over * 0.3; }
    }
  }
}

// Крупные формы накладываются после эрозии, чтобы обрывы и стенки остались острыми
const CRATER = { floor: 98, rim: 118, inner: 22, outer: 35 };
// Извилистый каньон от пролома в чаше до моря на юго-западе
const CANYON = [[-230, -200], [-268, -232], [-258, -274], [-298, -298], [-312, -345], [-352, -372], [-372, -402]];
const CANYON_LEN = CANYON.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - CANYON[i][0], p[1] - CANYON[i][1]), 0);

function canyonAt(x, z) {
  let best = Infinity, along = 0, walked = 0;
  for (let i = 1; i < CANYON.length; i++) {
    const [ax, az] = CANYON[i - 1], dx = CANYON[i][0] - ax, dz = CANYON[i][1] - az, len = Math.hypot(dx, dz);
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (len * len), 0, 1);
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; along = walked + len * t; }
    walked += len;
  }
  return [best, along];
}

// Расстояние до русла каньона (с извивами) и путь вдоль него
export function gorgeAt(x, z) {
  const k = 4.5 * smooth(dist(x, z, MOUNTAIN), 30, 55);
  return canyonAt(x + n2(x, z + 90, 0.035) * k, z + n2(x + 90, z, 0.035) * k);
}

function sculpt(x, z, h) {
  const dx = x - MOUNTAIN.x, dz = z - MOUNTAIN.z, d = Math.hypot(dx, dz);
  if (d < 180) {
    // склон с террасами смотрит на юг
    const w = smooth(dz / (d || 1), 0.45, 0.85) * smooth(d, 55, 75) * (1 - smooth(d, 135, 175)) * smooth(h, 8, 16);
    if (w > 0) {
      const t = h / 9 + n2(x, z, 0.02) * 0.25, f = Math.floor(t);
      h = lerp(h, (f + smooth(t - f, 0.62, 1)) * 9, w);
    }
    // острый пик: крутой конус с рёбрами
    const a = Math.atan2(dz, dx);
    const ridge = (1 - Math.abs(noise.noise(Math.cos(a) * 3.1, Math.sin(a) * 3.1 + d * 0.006))) ** 3;
    const rim = CRATER.rim + n2(x, z, 0.06) * 5;
    const spur = smooth(d, CRATER.outer, CRATER.outer + 14) * (1 - smooth(d, 70, 140)) * ridge * 13;
    h = Math.max(h, rim - (d - CRATER.outer) * 1.15 + spur);
    // чаша с плоским дном
    if (d < CRATER.outer) h = lerp(CRATER.floor, rim, smooth(d, CRATER.inner, CRATER.outer));
  }

  const [cd, s] = gorgeAt(x, z);
  if (cd < 70) {
    const t = smooth(s, 26, CANYON_LEN), k = Math.max(0, s - 26) / (CANYON_LEN - 26);
    const floor = lerp(CRATER.floor, -4, lerp(k, t, 0.4)) + n2(x, z, 0.08) * 0.5 * smooth(s, 26, 40);
    // рельеф местами падает круче дна, поэтому щель ещё и врезана от самой поверхности
    const cut = 20 * (1 - smooth(cd, 5, 16 + n2(x, z, 0.09) * 3)) * smooth(s, 30, 55) * smooth(h, 4, 26);
    // там, где склон ниже стенки, по краю насыпается гребень: у каньона всегда два борта
    const bank = floor + Math.min((cd - 4.5) * 2.6, 17 + n2(x, z, 0.06) * 5) - Math.max(0, cd - 14) * (0.8 + n2(x, z, 0.04) * 0.3);
    const both = smooth(d, 45, 62) * smooth(h, -2, 8) * smooth(floor, 0, 12);
    h = Math.min(h - cut, floor + Math.max(0, cd - 4.5) * (2.3 + n2(x, z, 0.11) * 0.7));
    if (bank > h) h = lerp(h, bank, both);
  }

  // утёсы по берегам реки у арки
  const arch = Math.hypot(x - 290, z - 300);
  if (arch < 120) {
    const r = riverAt(x, z);
    const w = (1 - smooth(arch, 55, 115)) * smooth(r, 12, 20) * (1 - smooth(r, 30, 68)) * (1 - smooth(Math.hypot(x, z), 435, 470));
    h = lerp(h, Math.max(h, 29 + n2(x, z, 0.045) * 7 + n2(x, z, 0.15) * 2), w);
  }

  // обрыв к морю у столбов: s > 0 — в сторону моря, t — вдоль берега
  const px = x - 400, pz = z + 60, ps = px * 0.989 - pz * 0.148, pt = Math.abs(px * 0.148 + pz * 0.989) + n2(x, z, 0.03) * 9;
  const along = 1 - smooth(pt, 60, 105);
  if (along > 0 && ps > -135) {
    const edge = ps + n2(x, z, 0.05) * 6;
    const top = Math.max(h, 26 + n2(x, z, 0.04) * 4);
    const high = lerp(h, top, smooth(edge, -125, -75));
    const low = Math.min(h, lerp(1.1, -9, smooth(edge, -6, 40)));
    h = lerp(h, lerp(high, low, smooth(edge, -52, -44)), along);
  }
  return h;
}

const heights = new Float32Array(N * N);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) heights[j * N + i] = shape(i * STEP - HALF, j * STEP - HALF);
erode(heights);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const k = j * N + i;
  heights[k] = sculpt(i * STEP - HALF, j * STEP - HALF, heights[k]);
}

// Ровно те же треугольники, что у PlaneGeometry, поэтому сетка и высота совпадают
export function heightAt(x, z) {
  const u = clamp((x + HALF) / STEP, 0, SEG - 1e-6), v = clamp((z + HALF) / STEP, 0, SEG - 1e-6);
  const i = u | 0, j = v | 0, fx = u - i, fz = v - j, k = j * N + i;
  if (fx + fz <= 1) return heights[k] + (heights[k + 1] - heights[k]) * fx + (heights[k + N] - heights[k]) * fz;
  const c = heights[k + N + 1];
  return c + (heights[k + N] - c) * (1 - fx) + (heights[k + 1] - c) * (1 - fz);
}

export const waterDepth = (x, z) => Math.max(0, waterLevel - heightAt(x, z));
export const slopeAt = (x, z) => Math.hypot(heightAt(x + 2, z) - heightAt(x - 2, z), heightAt(x, z + 2) - heightAt(x, z - 2)) / 4;

export const meadowness = (x, z) => Math.max(...MEADOWS.map((m) => 1 - smooth(dist(x, z, m) + n2(x, z, 0.02) * 20, m.r * 0.7, m.r)));
export const forestness = (x, z) => {
  const patches = smooth(n2(x + 900, z - 400, 0.006) + n2(x, z, 0.02) * 0.25, 0.1, 0.4);
  const wood = 1 - smooth(Math.hypot(x - 140, z + 230) + n2(x, z, 0.015) * 50, 120, 180);
  return Math.max(patches, wood) * (1 - meadowness(x, z));
};

export function biomeAt(x, z) {
  const h = heightAt(x, z);
  const inLake = dist(x, z, lake) < lake.radius * 0.95;
  if (inLake && h < 0.6) return 'lake';
  if (h < 0.5 && riverAt(x, z) < 22) return 'river';
  if (dist(x, z, SWAMP) < SWAMP.r * 0.85 && h < 3) return 'swamp';
  if (h < -4) return 'lake'; // открытая вода моря
  if (h < 2.2) return 'beach';
  if (h > 38 || slopeAt(x, z) > 0.95) return 'rock';
  return forestness(x, z) > 0.5 ? 'forest' : 'meadow';
}

const col = (hex) => new THREE.Color(hex);
const SAND = col(0xbfa878), GRASS = col(0x4a6b24), DRY = col(0x77793a), BED = col(0x3b4a3a);
const WOODS = col(0x38521f), BLOOM = col(0x5f8a2a), MUD = col(0x454a2a);

// Цвет почвы и травы в точке (скалы добавляет шейдер по склону); травинки берут его же
export function tintAt(x, z, h, c) {
  c.copy(GRASS).lerp(DRY, clamp(n2(x, z, 0.03) * 0.5 + 0.4 + n2(x, z, 0.11) * 0.25, 0, 1));
  if (h > 0 && h < 40) c.lerp(WOODS, forestness(x, z) * 0.8).lerp(BLOOM, meadowness(x, z) * 0.7);
  const marsh = 1 - smooth(dist(x, z, SWAMP) / SWAMP.r, 0.6, 1);
  c.lerp(SAND, (1 - smooth(h, 0.8, 2.4)) * (1 - marsh));
  c.lerp(MUD, marsh * 0.85);
  return c.lerp(BED, 1 - smooth(h, -12, -1));
}

function vertexColors() {
  const out = new Float32Array(N * N * 3), c = new THREE.Color();
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const k = j * N + i;
    tintAt(i * STEP - HALF, j * STEP - HALF, heights[k], c).toArray(out, k * 3);
  }
  return out;
}

// Кусок сетки с шагом s; крайнее кольцо опущено вниз («юбка») и прячет щели между уровнями
function chunkGeometry(i0, j0, cells, s, colors, index) {
  const n = cells / s, w = n + 3;
  const pos = new Float32Array(w * w * 3), nor = new Float32Array(w * w * 3), col = new Float32Array(w * w * 3);
  const gorge = new Float32Array(w * w * 2);
  const v = new THREE.Vector3();
  for (let b = 0; b < w; b++) for (let a = 0; a < w; a++) {
    const i = i0 + clamp(a - 1, 0, n) * s, j = j0 + clamp(b - 1, 0, n) * s, k = j * N + i, o = (b * w + a) * 3;
    const skirt = a === 0 || b === 0 || a === w - 1 || b === w - 1;
    pos.set([i * STEP - HALF, heights[k] - (skirt ? 2 + s * 1.5 : 0), j * STEP - HALF], o);
    v.set(heights[k - (i > 0 ? 1 : 0)] - heights[k + (i < SEG ? 1 : 0)], 2 * STEP,
      heights[k - (j > 0 ? N : 0)] - heights[k + (j < SEG ? N : 0)]).normalize().toArray(nor, o);
    col.set(colors.subarray(k * 3, k * 3 + 3), o);
    const [cd, along] = gorgeAt(i * STEP - HALF, j * STEP - HALF);
    const on = smooth(along, 24, 45) * smooth(heights[k], -1, 2);
    gorge.set([on * (1 - smooth(cd, 4, 8)), on * smooth(cd, 4, 7) * (1 - smooth(cd, 11, 19))], o / 3 * 2);
  }
  const geo = new THREE.BufferGeometry().setIndex(index);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('gorge', new THREE.BufferAttribute(gorge, 2));
  geo.computeBoundingSphere();
  return geo;
}

function gridIndex(w) {
  const idx = [];
  for (let b = 0; b < w - 1; b++) for (let a = 0; a < w - 1; a++) {
    const p = b * w + a;
    idx.push(p, p + w, p + 1, p + w, p + w + 1, p + 1);
  }
  return new THREE.BufferAttribute(new Uint16Array(idx), 1);
}

export function makeTerrain() {
  const CELLS = 40, colors = vertexColors(), group = new THREE.Group();
  const levels = [[1, 0], [2, 150], [5, 340]].map(([s, far]) => ({ s, far, index: gridIndex(CELLS / s + 3) }));
  const mat = makeGroundMaterial();
  for (let j = 0; j < SEG; j += CELLS) for (let i = 0; i < SEG; i += CELLS) {
    const cx = (i + CELLS / 2) * STEP - HALF, cz = (j + CELLS / 2) * STEP - HALF, lod = new THREE.LOD();
    lod.position.set(cx, 0, cz);
    for (const { s, far, index } of levels) {
      const mesh = new THREE.Mesh(chunkGeometry(i, j, CELLS, s, colors, index).translate(-cx, 0, -cz), mat);
      mesh.receiveShadow = true;
      lod.addLevel(mesh, far);
    }
    group.add(lod);
  }
  return group;
}
