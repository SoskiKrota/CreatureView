// Геометрия подводного мира: кораллы, анемоны, камни, колонна, амфора, ламинария, топляк.
// Основание каждой фигуры в y = 0, высота кораллов около 1.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng, tube } from './living-shapes.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function branchCoral(seed = 4) {
  const rand = rng(seed), parts = [];
  const grow = (from, dir, len, r, depth) => {
    const mid = from.clone().addScaledVector(dir, len * 0.5).add(V((rand() - 0.5) * 0.08, 0, (rand() - 0.5) * 0.08));
    const end = from.clone().addScaledVector(dir, len);
    parts.push(tube([from, mid, end], (t) => r * (1 - 0.3 * t) * (depth ? 1 : 1 - 0.6 * t * t), 2, 4));
    if (!depth) return;
    for (let i = 0; i < 2 + (rand() < 0.4 ? 1 : 0); i++) {
      const d = dir.clone().add(V((rand() - 0.5) * 1.6, rand() * 0.5, (rand() - 0.5) * 1.6)).normalize();
      grow(end, d, len * 0.78, r * 0.68, depth - 1);
    }
  };
  for (let i = 0; i < 3; i++) grow(V(0, -0.05, 0), V((rand() - 0.5) * 1.2, 1, (rand() - 0.5) * 1.2).normalize(), 0.36, 0.075, 2);
  return mergeGeometries(parts);
}

// Веерный коралл: плоская сеть веточек
export function fanCoral(seed = 9) {
  const rand = rng(seed), parts = [];
  const grow = (from, a, len, r, depth) => {
    const end = from.clone().add(V(Math.sin(a) * len, Math.cos(a) * len, (rand() - 0.5) * 0.05));
    parts.push(tube([from, end], () => r, 1, 4));
    if (!depth) return;
    grow(end, a - 0.25 - rand() * 0.25, len * 0.82, r * 0.75, depth - 1);
    grow(end, a + 0.25 + rand() * 0.25, len * 0.82, r * 0.75, depth - 1);
    const mid = from.clone().lerp(end, 0.5);
    if (depth > 1) grow(mid, a + (rand() - 0.5) * 1.6, len * 0.55, r * 0.55, depth - 2);
  };
  for (const a of [-0.55, 0, 0.55]) grow(V(0, -0.05, 0), a, 0.3, 0.035, 3);
  return mergeGeometries(parts);
}

export function brainCoral() {
  const g = new THREE.SphereGeometry(0.6, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const p = g.attributes.position, v = V(0, 0, 0);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + 0.07 * Math.sin(v.x * 17 + Math.sin(v.z * 13) * 2.5) * Math.sin(v.y * 9 + Math.sin(v.x * 11) * 2 + 1.5);
    v.multiplyScalar(k);
    p.setXYZ(i, v.x, v.y * 0.85 + 0.2, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export function tubeCoral(seed = 6) {
  const rand = rng(seed), parts = [];
  for (let i = 0; i < 9; i++) {
    const a = rand() * 6.28, r = i ? 0.1 + rand() * 0.25 : 0, h = 0.4 + rand() * 0.65, w = 0.055 + rand() * 0.05;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const pts = [[w * 0.8, -0.05], [w, h * 0.5], [w * 0.9, h * 0.85], [w * 1.35, h], [w * 1.0, h * 1.01], [w * 0.6, h * 0.8]]
      .map(([rr, y]) => new THREE.Vector2(rr, y));
    const g = new THREE.LatheGeometry(pts, 6);
    g.rotateZ(-x * 0.6).rotateX(z * 0.6).translate(x, 0, z);
    parts.push(g);
  }
  return mergeGeometries(parts);
}

export function anemone(seed = 8) {
  const rand = rng(seed), parts = [];
  const base = new THREE.CylinderGeometry(0.22, 0.3, 0.3, 12);
  base.translate(0, 0.12, 0);
  parts.push(base);
  for (let i = 0; i < 32; i++) {
    const a = i * 2.39996, r = Math.sqrt(i / 32) * 0.24, out = r * 1.9 + rand() * 0.08, h = 0.35 + rand() * 0.3;
    const at = (k, y) => V(Math.cos(a) * (r + out * k), y, Math.sin(a) * (r + out * k));
    parts.push(tube([at(0, 0.26), at(0.4, 0.26 + h * 0.7), at(1, 0.26 + h * 0.9)], (t) => 0.033 * (1 - 0.4 * t), 3, 3));
  }
  return mergeGeometries(parts);
}

// Камень с плоским низом, радиус около 1
export function boulder(seed = 2) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position, v = V(0, 0, 0);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 1 + 0.22 * Math.sin(v.x * 3.1 + seed) * Math.sin(v.y * 2.7 + v.z * 3.3) + 0.09 * Math.sin(v.x * 7 + v.z * 9) * Math.sin(v.y * 8);
    v.multiplyScalar(k);
    p.setXYZ(i, v.x, Math.max(v.y, -0.4), v.z);
  }
  g.computeVertexNormals();
  return g;
}

// Затонувшие руины: стоящий обломок колонны с каннелюрами, два упавших барабана и амфора
export function ruins(ground) {
  const parts = [];
  const drum = (h, r = 0.75) => {
    const g = new THREE.CylinderGeometry(r * 0.94, r, h, 48, 3);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), d = Math.hypot(x, z);
      if (d < 0.1) continue;
      const a = Math.atan2(z, x), k = 1 - 0.07 * Math.abs(Math.sin(a * 10));
      const chip = p.getY(i) > h * 0.49 ? Math.max(0, Math.sin(a * 2 + 1)) * 0.5 : 0;
      p.setXYZ(i, x * k, p.getY(i) - chip, z * k);
    }
    g.computeVertexNormals();
    return g;
  };
  const stand = drum(3.6);
  stand.rotateZ(0.09).translate(0, ground(0, 0) + 1.5, 0);
  const plinth = new THREE.BoxGeometry(2.2, 0.6, 2.2);
  plinth.translate(0, ground(0, 0) + 0.1, 0);
  parts.push(stand, plinth);
  for (const [x, z, ry, h] of [[2.8, 1.2, 0.4, 2], [4.6, -0.4, 1.3, 1.4]]) {
    const g = drum(h);
    g.rotateZ(Math.PI / 2).rotateY(ry).translate(x, ground(x, z) + 0.55, z);
    parts.push(g);
  }
  // амфора на боку: открытое горло, внутри тайник
  const profile = [[0.02, 0], [0.18, 0.05], [0.5, 0.45], [0.62, 0.95], [0.52, 1.4], [0.22, 1.72], [0.19, 2.05], [0.3, 2.15], [0.24, 2.17], [0.15, 2.05]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const jar = new THREE.LatheGeometry(profile, 24);
  const handles = [-1, 1].map((s) => tube([V(s * 0.19, 2, 0), V(s * 0.5, 1.92, 0), V(s * 0.5, 1.45, 0)], () => 0.06, 10, 6));
  const amphora = mergeGeometries([jar, ...handles]);
  amphora.translate(0, -1, 0).rotateZ(Math.PI / 2 - 0.12).rotateY(-0.7).translate(-3, ground(-3, 1.5) + 0.4, 1.5);
  parts.push(amphora);
  return mergeGeometries(parts);
}

// Ламинария длиной 1: стебель и широкие волнистые листья (ширина в метрах: по x/z не масштабировать)
export function kelp(seed = 12) {
  const rand = rng(seed);
  const stalk = tube([V(0, 0, 0), V(0.1, 0.35, 0), V(-0.08, 0.7, 0.05), V(0, 1, 0)], (t) => 0.07 * (1 - 0.6 * t), 8, 4);
  const parts = [stalk];
  for (let i = 0; i < 24; i++) {
    const y = 0.08 + (i / 24) * 0.9, a = i * 2.39996 + rand(), len = 1.1 + rand() * 0.9;
    const g = new THREE.PlaneGeometry(len, 0.46, 5, 1);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const u = p.getX(k) / len + 0.5, w = p.getY(k);
      const width = Math.sin(Math.PI * (u * 0.9 + 0.05));
      // лист отходит от стебля и тянется вверх
      p.setXYZ(k, u * len * 0.75, y + u * u * 0.075 + Math.sin(u * 9 + i) * 0.002, w * width + Math.sin(u * 14 + w * 9) * 0.07 * u);
    }
    g.rotateY(a);
    g.computeVertexNormals();
    parts.push(g);
  }
  return mergeGeometries(parts);
}

// Топляк длиной около 8 м, лежит вдоль x
export function driftwood(seed = 14) {
  const rand = rng(seed), parts = [];
  parts.push(tube([V(-4, 0.1, 0), V(-1.3, 0.5, 0.3), V(1.5, 0.35, -0.2), V(4, 0.8, 0.1)], (t) => 0.5 * (1 - t * 0.6), 24, 9, { ridge: 0.15, twist: 2 }));
  for (let i = 0; i < 5; i++) {
    const x = -2.5 + i * 1.3, s = i % 2 ? 1 : -1;
    parts.push(tube([V(x, 0.4, 0), V(x + 0.4, 1 + rand(), s * 0.6), V(x + 0.9, 1.3 + rand() * 1.4, s * (1 + rand()))], (t) => 0.17 * (1 - t * 0.85), 10, 6));
  }
  return mergeGeometries(parts);
}
