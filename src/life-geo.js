// Кирпичики моделей живности: окрашенные части с гладкими нормалями и весом движения aBend.
import * as THREE from 'three';

const tmp = new THREE.Color(), other = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

// color и bend — число или функция (x, y, z)
export function paint(geo, color, bend = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  if (!g.attributes.normal) g.computeVertexNormals();
  const p = g.attributes.position, n = p.count;
  const col = new Float32Array(n * 3), b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    tmp.set(typeof color === 'function' ? color(x, y, z) : color).toArray(col, i * 3);
    b[i] = typeof bend === 'function' ? bend(x, y, z) : bend;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aBend', new THREE.BufferAttribute(b, 1));
  return g;
}

// окрас спина/брюхо: ниже split — belly, переход шириной soft
export const tone = (back, belly, split, soft = 0.04) => (x, y) =>
  tmp.set(belly).lerp(other.set(back), Math.min(1, Math.max(0, (y - split) / soft + 0.5))).getHex();

export const ball = (rx, ry, rz, x, y, z, color, bend = 0, detail = 0) =>
  paint(new THREE.IcosahedronGeometry(1, detail).scale(rx, ry, rz).translate(x, y, z), color, bend);

// веретено по Z: сечения [z, полуширина, полувысота, центр y] — плавный силуэт
export function loft(rings, color, bend = 0, sides = 8) {
  const v = [], idx = [];
  for (const [z, w, h, y = 0] of rings) {
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2;
      v.push(Math.cos(a) * w, y + Math.sin(a) * h, z);
    }
  }
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < sides; i++) {
      const a = r * sides + i, b = r * sides + ((i + 1) % sides);
      idx.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return paint(g, color, bend);
}

// сужающаяся трубка между двумя точками
export function limb(from, to, r0, r1, color, bend = 0, sides = 5) {
  const a = new THREE.Vector3(...from), d = new THREE.Vector3(...to).sub(a), len = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, sides, 1, true);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate(a.x + d.x * len / 2, a.y + d.y * len / 2, a.z + d.z * len / 2);
  return paint(g, color, bend);
}

export function poly(points, color, bend = 0) {
  const v = [];
  for (let i = 1; i < points.length - 1; i++) v.push(...points[0], ...points[i], ...points[i + 1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  return paint(g, color, bend);
}

// пара симметричных многоугольников; bend = 1 для крыльев
export const pair = (points, color, bend = 1) =>
  [1, -1].map((s) => poly(points.map(([x, y, z]) => [x * s, y, z]), color, bend));

export const both = (make) => [1, -1].flatMap(make);
