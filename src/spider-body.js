// Процедурный паук-крестовик ~0.5 м: тело и 8 ног с двухзвенной обратной кинематикой. Вперёд = +Z, вверх = +Y.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const L1 = 0.19, L2 = 0.23; // бедро и голень, м
// Нога: бедро на теле (x, z) и точка покоя стопы (x, z); вторая сторона зеркальна
const SIDE = [
  [0.065, 0.085, 0.21, 0.29],
  [0.075, 0.04, 0.3, 0.12],
  [0.075, -0.005, 0.29, -0.08],
  [0.06, -0.045, 0.2, -0.27],
];
const UP = new THREE.Vector3(0, 1, 0);

let seed = 5;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function paint(geo, fn) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const p = g.attributes.position, c = new Float32Array(p.count * 3), color = new THREE.Color();
  for (let i = 0; i < p.count; i++) color.set(fn(p.getX(i), p.getY(i), p.getZ(i))).toArray(c, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

// Волоски: узкие треугольники, торчащие из эллипсоида (center, radii)
function hairs(count, center, radii, length, width) {
  const pos = [], nor = [], n = new THREE.Vector3(), a = new THREE.Vector3(), side = new THREE.Vector3(), tip = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    n.set(random() - 0.5, random() - 0.35, random() - 0.5).normalize();
    a.set(n.x * radii[0] + center[0], n.y * radii[1] + center[1], n.z * radii[2] + center[2]);
    side.set(random() - 0.5, random() - 0.5, random() - 0.5).cross(n).normalize().multiplyScalar(width);
    tip.copy(a).addScaledVector(n, length * (0.5 + random()));
    tip.z -= length * 0.5;
    for (const v of [a.clone().add(side), a.clone().sub(side), tip]) { pos.push(v.x, v.y, v.z); nor.push(n.x, n.y, n.z); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  // у каждого волоска свой тон: от тёмно-бурого до светлой ости
  const tones = [0x9a8060, 0x6a5238, 0xcdb590, 0x4a3320];
  let k = 0, tone = 0;
  return paint(g, () => { if (k++ % 3 === 0) tone = tones[Math.floor(random() * 4)]; return tone; });
}

const ball = (r, scale, at, w, h, color) => paint(new THREE.SphereGeometry(r, w, h).scale(...scale).translate(...at), color);

function makeTorso() {
  const parts = [];
  // головогрудь с тёмной бороздой
  parts.push(ball(0.075, [1, 0.72, 1.2], [0, 0, 0.035], 22, 14,
    (x, y, z) => (Math.abs(x) < 0.008 && y > 0 ? 0x2a1a10 : y > 0.02 ? 0x6e4a2c : 0x45301f)));
  // брюшко: крест и зубчатая кайма
  const AZ = -0.14, AY = 0.035;
  parts.push(ball(0.115, [0.95, 0.85, 1.2], [0, AY, AZ], 40, 30, (x, y, z) => {
    const u = x / 0.109, v = (z - AZ) / 0.138;
    if (y < AY) return Math.abs(u) < 0.2 ? 0x8a7458 : 0x3a2718;
    const cross = (Math.abs(u) < 0.13 && v > -0.15 && v < 0.75) || (Math.abs(v - 0.35) < 0.11 && Math.abs(u) < 0.45);
    if (cross) return 0xf1e6c8;
    const edge = Math.abs(u) - (0.55 - 0.3 * Math.max(0, -v) + 0.09 * Math.sin(v * 17));
    if (Math.abs(edge) < 0.09) return 0xd9bb80;
    return edge < 0 ? (random() < 0.3 ? 0x6b3d1e : 0x8a5328) : 0x3d2616;
  }));
  // хелицеры и педипальпы
  for (const s of [-1, 1]) {
    parts.push(ball(0.018, [1, 1.9, 1], [s * 0.02, -0.035, 0.12], 8, 6, () => 0x2b170c));
    parts.push(ball(0.011, [1, 1, 3.4], [s * 0.05, -0.03, 0.13], 8, 6, (x, y, z) => (z > 0.145 ? 0x2b170c : 0xa57a48)));
  }
  parts.push(hairs(1100, [0, AY, AZ], [0.107, 0.097, 0.136], 0.022, 0.0016));
  parts.push(hairs(420, [0, 0, 0.035], [0.073, 0.052, 0.088], 0.016, 0.0014));
  parts.push(hairs(2200, [0, AY, AZ], [0.108, 0.098, 0.137], 0.01, 0.0009));
  parts.push(hairs(700, [0, 0, 0.035], [0.074, 0.053, 0.089], 0.008, 0.0009));
  parts.push(hairs(130, [0, AY + 0.02, AZ], [0.105, 0.09, 0.13], 0.045, 0.0008)); // длинные щетинки
  return mergeGeometries(parts);
}

function makeEyes() {
  const list = [[0.016, 0.028, 0.116, 0.013], [0.035, 0.026, 0.104, 0.008], [0.012, 0.047, 0.1, 0.007], [0.038, 0.042, 0.088, 0.007]];
  const parts = [];
  for (const [x, y, z, r] of list) for (const s of [-1, 1]) parts.push(ball(r, [1, 1, 1], [s * x, y, z], 10, 8, () => 0x050505));
  return mergeGeometries(parts);
}

// Членик длиной 1 вдоль +Y, полосатый, с волосками и суставом в начале
function makeSegment(r0, r1) {
  const band = (x, y) => (Math.floor(y * 5 + 0.5) % 2 ? 0x3b2414 : 0xa9814e);
  const tube = paint(new THREE.CylinderGeometry(r1, r0, 1, 6, 5, true).translate(0, 0.5, 0), band);
  const joint = paint(new THREE.SphereGeometry(r0 * 1.15, 6, 4).scale(1, 0.2 / (r0 * 30), 1), () => 0x33200f);
  const fuzz = [];
  for (let i = 0; i < 48; i++) fuzz.push(hairs(1, [0, 0.02 + i * 0.0202, 0], [r0 * 0.9, 0.02, r0 * 0.9], i % 6 ? 0.016 : 0.034, 0.0009));
  return mergeGeometries([tube, joint, ...fuzz]);
}

export function createSpiderBody() {
  seed = 5;
  const root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, side: THREE.DoubleSide });
  const gloss = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.04, metalness: 0.4, clearcoat: 1, clearcoatRoughness: 0.02 });
  const mesh = (geo, m) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; o.receiveShadow = true; root.add(o); return o; };
  const torso = mesh(makeTorso(), mat);
  mesh(makeEyes(), gloss);
  const femur = makeSegment(0.018, 0.012), tibia = makeSegment(0.012, 0.004);
  const legs = [];
  // все бёдра и все голени — по одному вызову отрисовки
  const instanced = (geo) => { const o = new THREE.InstancedMesh(geo, mat, 8); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; root.add(o); return o; };
  const femurs = instanced(femur), tibias = instanced(tibia);
  for (let s = 0; s < 2; s++) SIDE.forEach(([hx, hz, fx, fz], i) => {
    const sign = s ? -1 : 1;
    legs.push({
      hip: new THREE.Vector3(sign * hx, -0.01, hz),
      rest: new THREE.Vector3(sign * fx, 0, fz),
      group: (i + s) % 2, // две четвёрки шагают по очереди
      a: new THREE.Object3D(), b: new THREE.Object3D(), index: legs.length,
    });
  });

  const d = new THREE.Vector3(), bend = new THREE.Vector3(), knee = new THREE.Vector3(), tmp = new THREE.Vector3();
  function segment(o, from, to, set, index) {
    o.position.copy(from);
    tmp.subVectors(to, from);
    const len = tmp.length();
    o.scale.set(1, len, 1);
    o.quaternion.setFromUnitVectors(UP, tmp.divideScalar(len || 1));
    o.updateMatrix();
    set.setMatrixAt(index, o.matrix);
    set.instanceMatrix.needsUpdate = true;
  }
  const end = new THREE.Vector3();
  // foot — стопа в локальных координатах тела
  function solve(leg, foot) {
    d.subVectors(foot, leg.hip);
    const len = THREE.MathUtils.clamp(d.length(), L2 - L1 + 0.01, L1 + L2 - 0.005);
    d.normalize();
    const a = (L1 * L1 - L2 * L2 + len * len) / (2 * len), h = Math.sqrt(Math.max(L1 * L1 - a * a, 0));
    bend.copy(UP).addScaledVector(d, -d.y).normalize(); // колено вверх
    knee.copy(leg.hip).addScaledVector(d, a).addScaledVector(bend, h);
    end.copy(leg.hip).addScaledVector(d, len);
    segment(leg.a, leg.hip, knee, femurs, leg.index);
    segment(leg.b, knee, end, tibias, leg.index);
  }

  function dispose() {
    for (const g of [torso.geometry, root.children[1].geometry, femur, tibia]) g.dispose();
    mat.dispose(); gloss.dispose();
    root.removeFromParent();
  }

  return { root, legs, solve, dispose };
}
