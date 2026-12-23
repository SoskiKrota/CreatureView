// Процедурная геометрия растений и грибов. Атрибуты: position, normal, uv, color, aData(kind, sway, translucency, gloss).
import * as THREE from 'three';

export const KIND = { leaf: 0, cap: 1, gill: 2, stem: 3, petal: 4, berry: 5, moss: 6 };
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const C = (h) => new THREE.Color(h);

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const between = (r, a, b) => a + (b - a) * r();

let LO = false; // упрощённый дальний вариант
const few = (n) => (LO ? Math.ceil(n / 3) : n);

class Builder {
  pos = []; nor = []; uv = []; col = []; data = []; idx = [];
  // color: Color или (u, v) => Color
  add(g, color, kind, trans = 0, gloss = 0, matrix) {
    if (matrix) g.applyMatrix4(matrix);
    const p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv;
    const base = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.uv.push(t.getX(i), t.getY(i));
      const c = typeof color === 'function' ? color(t.getX(i), t.getY(i)) : color;
      this.col.push(c.r, c.g, c.b);
      this.data.push(kind, 0, trans, gloss);
    }
    if (g.index) for (const i of g.index.array) this.idx.push(base + i);
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
    g.dispose();
  }
  build(sway) {
    let h = 0.01;
    for (let i = 1; i < this.pos.length; i += 3) h = Math.max(h, this.pos[i]);
    for (let i = 0; i < this.data.length / 4; i++)
      this.data[i * 4 + 1] = sway * Math.max(0, this.pos[i * 3 + 1] / h) ** 1.6;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aData', new THREE.Float32BufferAttribute(this.data, 4));
    g.setIndex(this.idx);
    return g;
  }
}

function grid(nu, nv, f) {
  const pos = [], uv = [], idx = [];
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const p = f(i / nu, j / nv);
      pos.push(p.x, p.y, p.z);
      uv.push(i / nu, j / nv);
    }
  for (let j = 0; j < nv; j++)
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, b = a + nu + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Лист/лепесток от начала координат вдоль dir. droop: опускание кончика, fold: сложенность по жилке.
function blade(origin, dir, len, wid, { nu = 2, nv = 4, droop = 0.2, fold = 0.2, shape, notch = 0, twist = 0 } = {}) {
  if (LO) { nu = notch ? 2 : 1; nv = len > 0.5 ? 2 : notch ? 2 : 1; }
  const d = dir.clone().normalize();
  const side = new THREE.Vector3().crossVectors(d, UP);
  if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
  side.normalize().applyAxisAngle(d, twist);
  const up = new THREE.Vector3().crossVectors(side, d).normalize();
  const w = shape || ((v) => Math.sin(Math.PI * Math.min(0.97, v * 0.93 + 0.04)) ** 0.8);
  return grid(nu, nv, (u, v) => {
    const s = u * 2 - 1;
    const l = v * len - (v === 1 ? notch * len * (1 - Math.abs(s)) : 0);
    const half = wid * 0.5 * w(v);
    return origin.clone()
      .addScaledVector(d, l)
      .addScaledVector(side, s * half)
      .addScaledVector(up, Math.abs(s) * half * fold)
      .addScaledVector(UP, -droop * len * v * v);
  });
}

// Трубка по квадратичной кривой a-b-c с сужением.
function tube(a, b, c, r0, r1, radial = 5, seg = 4) {
  const curve = new THREE.QuadraticBezierCurve3(a, b, c);
  if (LO) { radial = 3; seg = Math.ceil(seg / 3); }
  return grid(radial, seg, (u, v) => {
    const t = curve.getTangent(v);
    const n = new THREE.Vector3(1, 0, 0).addScaledVector(t, -t.x).normalize();
    const m = new THREE.Vector3().crossVectors(n, t);
    const ang = u * Math.PI * 2, r = r0 + (r1 - r0) * v;
    return curve.getPoint(v).addScaledVector(n, Math.cos(ang) * r).addScaledVector(m, Math.sin(ang) * r);
  });
}

function lathe(profile, seg, r, wobble = 0.05) {
  if (LO) seg = Math.max(5, Math.round(seg * 0.45));
  const g = new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), seg);
  const p = g.attributes.position, p1 = r() * 6, p2 = r() * 6;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), a = Math.atan2(x, z);
    const k = 1 + wobble * (Math.sin(a * 2 + p1) + 0.6 * Math.sin(a * 5 + p2 + y * 40));
    p.setXYZ(i, x * k, y + wobble * 0.12 * Math.hypot(x, z) * Math.sin(a * 3 + p2), z * k);
  }
  g.computeVertexNormals();
  return g;
}

const compose = (p, q, s = V(1, 1, 1)) => new THREE.Matrix4().compose(p, q, s);
const yawDir = (a, up) => V(Math.cos(a), up, Math.sin(a));

// ---------- грибы ----------
function mushroom(b, r, { x, z, h, R, capH, stemR, bulb, cap, stem, under, warts, seg, lean }) {
  const local = new Builder();
  local.add(lathe([[0, -0.01], [stemR * bulb, 0], [stemR * bulb * 1.05, h * 0.18], [stemR * 1.05, h * 0.5], [stemR * 0.8, h]], seg - 4, r, 0.04),
    stem, KIND.stem, 0.1, 0.1);
  local.add(lathe([[stemR * 0.7, h - capH * 0.05], [R * 0.55, h - capH * 0.12], [R * 0.94, h - capH * 0.16]], seg, r, 0.03),
    under, KIND.gill, 0.35, 0);
  const prof = [[R * 0.94, h - capH * 0.16], [R, h - capH * 0.02], [R * 0.95, h + capH * 0.25], [R * 0.76, h + capH * 0.62],
    [R * 0.46, h + capH * 0.88], [R * 0.2, h + capH * 0.98], [0.001, h + capH]];
  local.add(lathe(prof, seg, r, 0.035), cap, KIND.cap, 0.15, 1);
  for (let i = 0; i < (LO ? warts >> 2 : warts); i++) {
    const k = 1 + Math.floor(r() * 4), t = r();
    const rad = prof[k][0] + (prof[k + 1][0] - prof[k][0]) * t, y = prof[k][1] + (prof[k + 1][1] - prof[k][1]) * t;
    const a = r() * Math.PI * 2, s = R * between(r, 0.045, 0.11);
    const n = V(Math.sin(a) * capH, R * (0.2 + k * 0.2), Math.cos(a) * capH).normalize();
    local.add(new THREE.IcosahedronGeometry(1, 0), C(0xe9e2cc), KIND.petal, 0.1, 0,
      compose(V(Math.sin(a) * rad, y, Math.cos(a) * rad), new THREE.Quaternion().setFromUnitVectors(UP, n), V(s, s * 0.45, s * 0.85)));
  }
  if (warts && !LO) local.add(lathe([[stemR * 1.9, h * 0.55], [stemR * 1.4, h * 0.66], [stemR * 0.85, h * 0.72]], seg - 4, r, 0.09), C(0xded6c0), KIND.stem, 0.4);
  const g = local.build(0);
  const m = compose(V(x, 0, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(between(r, -lean, lean), r() * 6, between(r, -lean, lean))));
  g.applyMatrix4(m);
  const base = b.pos.length / 3;
  const a = g.attributes;
  b.pos.push(...a.position.array); b.nor.push(...a.normal.array); b.uv.push(...a.uv.array);
  b.col.push(...a.color.array); b.data.push(...a.aData.array);
  for (const i of g.index.array) b.idx.push(base + i);
}

function amanita(b, r) {
  const n = 1 + Math.floor(r() * 2.4);
  for (let i = 0; i < n; i++) {
    const k = i ? between(r, 0.45, 0.7) : 1, h = between(r, 0.18, 0.25) * k;
    mushroom(b, r, { x: i * between(r, 0.09, 0.14), z: i ? between(r, -0.1, 0.1) : 0, h, R: h * between(r, 0.45, 0.6),
      capH: h * (i ? 0.42 : between(r, 0.2, 0.36)), stemR: h * 0.085, bulb: 1.7, cap: C(0xb3150a), stem: C(0xd9d2bd),
      under: C(0xe6dcc0), warts: Math.floor(34 * k), seg: 18, lean: 0.14 });
  }
}
function boletus(b, r) {
  const n = 1 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) {
    const h = between(r, 0.12, 0.18) * (i ? 0.65 : 1);
    mushroom(b, r, { x: i * 0.13, z: i * 0.04, h, R: h * between(r, 0.65, 0.8), capH: h * between(r, 0.36, 0.5), stemR: h * 0.17,
      bulb: 1.65, cap: C([0x6b3a17, 0x7d4a1e, 0x55301a][Math.floor(r() * 3)]), stem: C(0xc4ab84), under: C(0xa89a55),
      warts: 0, seg: 18, lean: 0.12 });
  }
}
function toadstools(b, r) {
  const n = 6 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) {
    const a = r() * 6.28, d = Math.sqrt(r()) * 0.11, h = between(r, 0.07, 0.14);
    mushroom(b, r, { x: Math.cos(a) * d, z: Math.sin(a) * d, h, R: h * between(r, 0.18, 0.3), capH: h * between(r, 0.18, 0.3),
      stemR: h * 0.035, bulb: 1.2, cap: C(0xa08455), stem: C(0xcfc3a0), under: C(0x8a7a63), warts: 0, seg: 10, lean: 0.3 });
  }
}

// ---------- растения ----------
function clover(b, r, lo) {
  const leaf = C(0x3f7d22), pale = C(0x86ad5c);
  const heart = (v) => Math.sqrt(v) * (1 - 0.35 * Math.max(0, v - 0.75) * 4);
  for (let i = 0; i < (LO ? 7 : 11); i++) {
    const a = r() * 6.28, d = Math.sqrt(r()) * 0.16, h = between(r, 0.06, 0.17);
    const top = V(Math.cos(a) * d, h, Math.sin(a) * d);
    b.add(tube(V(top.x * 0.4, 0, top.z * 0.4), V(top.x * 0.6, h * 0.7, top.z * 0.6), top, 0.0025, 0.0018, 3, 2), C(0x6d8c3a), KIND.stem, 0.4);
    const s = between(r, 0.028, 0.044), ph = r() * 6;
    for (let k = 0; k < 3; k++)
      b.add(blade(top, yawDir(ph + k * 2.094, 0.15), s, s * 1.25, { nu: 4, nv: 3, droop: 0.12, fold: 0.3, shape: heart, notch: 0.22 }),
        (u, v) => (Math.abs(v - 0.55 + Math.abs(u - 0.5) * 0.5) < 0.12 ? pale : leaf), KIND.leaf, 0.8, 0.15);
  }
  for (let i = 0; i < 2; i++) {
    const top = V(between(r, -0.1, 0.1), between(r, 0.15, 0.22), between(r, -0.1, 0.1));
    b.add(tube(V(top.x, 0, top.z), V(top.x * 0.7, top.y * 0.6, top.z), top, 0.0028, 0.002, 3, 2), C(0x6d8c3a), KIND.stem, 0.3);
    for (let k = 0; k < few(34); k++)
      b.add(blade(top, yawDir(r() * 6.28, between(r, -0.3, 1.8)), between(r, 0.018, 0.027), LO ? 0.012 : 0.006, { nu: 1, nv: 2, droop: 0.1 }),
        (u, v) => C(v > 0.5 ? 0xf0e6e4 : 0xc57f9a), KIND.petal, 0.6);
  }
}

function daisy(b, r) {
  const n = 2 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const h = between(r, 0.18, 0.42), x = between(r, -0.12, 0.12), z = between(r, -0.12, 0.12);
    const top = V(x + between(r, -0.05, 0.05), h, z + between(r, -0.05, 0.05));
    b.add(tube(V(x, 0, z), V(x, h * 0.6, z), top, 0.0045, 0.003, 4, 4), C(0x5d8a2f), KIND.stem, 0.3);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(between(r, -0.4, 0.4), 0, between(r, -0.4, 0.4)));
    const R = between(r, 0.034, 0.046), petals = LO ? 9 : 17 + Math.floor(r() * 5), turn = compose(top, q);
    for (let k = 0; k < petals; k++) {
      const a = (k / petals) * 6.283 + r() * 0.12;
      b.add(blade(V(0, 0, 0), yawDir(a, between(r, 0.02, 0.22)), R * between(r, 0.85, 1.1), R * (LO ? 0.55 : 0.27), { nu: 2, nv: 3, droop: 0.18, fold: -0.25 }),
        C(0xeeeae0), KIND.petal, 0.6, 0, turn);
    }
    b.add(new THREE.SphereGeometry(R * 0.34, LO ? 6 : 10, LO ? 2 : 4, 0, 6.283, 0, 1.6).scale(1, 0.75, 1).translate(0, 0.002, 0), C(0xe0a008), KIND.berry, 0.1, 0, turn);
  }
  for (let i = 0; i < few(9); i++)
    b.add(blade(V(between(r, -0.08, 0.08), 0, between(r, -0.08, 0.08)), yawDir(r() * 6.28, between(r, 0.4, 1.4)), between(r, 0.07, 0.14), 0.022, { droop: 0.35 }),
      C(0x46751f), KIND.leaf, 0.7);
}

function bellflower(b, r) {
  const n = 2 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) {
    const h = between(r, 0.28, 0.5), a = r() * 6.28, x = between(r, -0.07, 0.07), z = between(r, -0.07, 0.07);
    const curve = new THREE.QuadraticBezierCurve3(V(x, 0, z), V(x, h * 1.15, z), V(x + Math.cos(a) * h * 0.4, h * 0.85, z + Math.sin(a) * h * 0.4));
    b.add(tube(curve.v0, curve.v1, curve.v2, 0.004, 0.0015, 4, 8), C(0x567a2c), KIND.stem, 0.3);
    for (let k = 0; k < 4; k++) {
      const p = curve.getPoint(0.55 + k * 0.145);
      const end = p.clone().add(yawDir(a + (k % 2 ? 1.6 : -1.6), 0).multiplyScalar(k === 3 ? 0 : 0.03));
      end.y -= 0.008;
      b.add(tube(p, V(end.x, p.y + 0.012, end.z), end, 0.0014, 0.0012, 3, 3), C(0x567a2c), KIND.stem);
      const s = between(r, 0.026, 0.036);
      const bell = lathe([[s * 0.72, -s], [s * 0.53, -s * 0.75], [s * 0.45, -s * 0.35], [s * 0.3, -s * 0.06], [0.001, 0]], 10, r, 0);
      const bp = bell.attributes.position;
      for (let j = 0; j < bp.count; j++) if (j % 5 === 0) {
        const tip = Math.round(j / 5) % 2 ? -0.82 : -1.15;
        bp.setXYZ(j, bp.getX(j), s * tip, bp.getZ(j));
      }
      bell.computeVertexNormals();
      b.add(bell.translate(end.x, end.y, end.z), (u, v) => C(v < 0.5 ? 0x6a55c8 : 0x4b3a9c), KIND.petal, 0.8, 0.1);
    }
  }
  for (let i = 0; i < few(8); i++)
    b.add(blade(V(between(r, -0.06, 0.06), between(r, 0, 0.08), between(r, -0.06, 0.06)), yawDir(r() * 6.28, between(r, 0.3, 1.2)), between(r, 0.07, 0.13), 0.018, { droop: 0.3 }),
      C(0x4a7826), KIND.leaf, 0.7);
}

function fern(b, r, lo) {
  const fronds = 6 + Math.floor(r() * 3), pairs = lo ? 5 : 15;
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * 6.283 + r() * 0.5, len = between(r, 0.55, 1.0), rise = between(r, 0.6, 1.0);
    const curve = new THREE.QuadraticBezierCurve3(V(0, 0, 0), yawDir(a, 0).multiplyScalar(len * 0.2).setY(len * rise * 0.95),
      yawDir(a, 0).multiplyScalar(len * between(r, 0.6, 0.8)).setY(len * rise * 0.42));
    b.add(tube(curve.v0, curve.v1, curve.v2, 0.008, 0.001, 3, lo ? 3 : 7), C(0x6b7328), KIND.stem, 0.2);
    const tint = C([0x3c7a1e, 0x4a8a25, 0x336b1c][Math.floor(r() * 3)]);
    for (let k = 0; k < pairs; k++) {
      const t = 0.14 + (k / pairs) * 0.86, p = curve.getPoint(t), tan = curve.getTangent(t);
      const side = new THREE.Vector3().crossVectors(tan, UP).normalize();
      const l = len * 0.21 * Math.sin(Math.PI * (0.12 + t * 0.86)) + 0.01;
      for (const s of [-1, 1])
        b.add(blade(p, side.clone().multiplyScalar(s).addScaledVector(tan, 0.55), l, len * (lo ? 0.11 : 0.052),
          { nu: 2, nv: lo ? 2 : 4, droop: 0.22, fold: 0.25, shape: (v) => (1 - v * 0.9) * (lo ? 1 : 0.8 + 0.35 * Math.abs(Math.sin(v * 12))) }),
          tint, KIND.leaf, 1, 0.1);
    }
  }
}

function bush(b, r, lo, variant) {
  const berry = C([0xa80f18, 0x27346e, 0xc0301a][variant % 3]);
  const H = between(r, 0.5, 0.9);
  for (let i = 0; i < 7; i++) {
    const a = r() * 6.28, d = between(r, 0.1, 0.34), h = between(r, 0.55, 1) * H;
    const curve = new THREE.QuadraticBezierCurve3(V(0, 0, 0), V(Math.cos(a) * d * 0.3, h * 0.8, Math.sin(a) * d * 0.3), V(Math.cos(a) * d, h, Math.sin(a) * d));
    b.add(tube(curve.v0, curve.v1, curve.v2, 0.011, 0.002, lo ? 3 : 4, lo ? 2 : 5), C(0x4f3824), KIND.stem);
    const leaves = lo ? 9 : 24;
    for (let k = 0; k < leaves; k++) {
      const p = curve.getPoint(between(r, 0.3, 1)), s = between(r, 0.055, 0.085) * (lo ? 1.6 : 1);
      b.add(blade(p, yawDir(r() * 6.28, between(r, -0.3, 0.9)), s, s * 0.58, { nu: 2, nv: lo ? 2 : 3, droop: 0.25, fold: 0.3, twist: between(r, -0.6, 0.6) }),
        C([0x2f6420, 0x437a26, 0x567f2a][Math.floor(r() * 3)]), KIND.leaf, 0.75, 0.35);
    }
    for (let k = 0; k < (lo ? 2 : 3); k++) {
      const p = curve.getPoint(between(r, 0.6, 1)).add(V(between(r, -0.05, 0.05), 0, between(r, -0.05, 0.05)));
      for (let j = 0; j < (lo ? 1 : 4); j++)
        b.add(new THREE.IcosahedronGeometry(lo ? 0.026 : 0.017, lo ? 0 : 1)
          .translate(p.x + between(r, -0.022, 0.022), p.y - r() * 0.035, p.z + between(r, -0.022, 0.022)), berry, KIND.berry, 0.25, 1);
    }
  }
}

function reed(b, r, lo) {
  const blades = lo ? 9 : 18;
  for (let i = 0; i < blades; i++) {
    const x = between(r, -0.18, 0.18), z = between(r, -0.18, 0.18), len = between(r, 1.0, 1.8);
    b.add(blade(V(x, -0.1, z), yawDir(r() * 6.28, between(r, 3, 9)), len, lo ? 0.04 : 0.027,
      { nu: 2, nv: lo ? 3 : 7, droop: between(r, 0.03, 0.2), fold: 0.5, shape: (v) => 1 - v * v * 0.92, twist: r() * 2 }),
      (u, v) => C(v > 0.85 ? 0x9a8c45 : 0x5b7d2c), KIND.leaf, 0.8, 0.1);
  }
  const heads = 2 + Math.floor(r() * 3);
  for (let i = 0; i < heads; i++) {
    const x = between(r, -0.12, 0.12), z = between(r, -0.12, 0.12), h = between(r, 1.2, 1.85);
    const top = V(x + between(r, -0.1, 0.1), h, z + between(r, -0.1, 0.1));
    b.add(tube(V(x, -0.1, z), V(x, h * 0.5, z), top, 0.009, 0.005, lo ? 3 : 5, 3), C(0x74833a), KIND.stem, 0.2);
    b.add(new THREE.CapsuleGeometry(0.022, 0.16, 2, lo ? 5 : 9).translate(top.x, top.y + 0.08, top.z), C(0x4a2812), KIND.moss);
    b.add(tube(top.clone().setY(h + 0.18), top.clone().setY(h + 0.23), top.clone().setY(h + 0.29), 0.004, 0.001, 3, 1), C(0xa89455), KIND.stem);
  }
}

function moss(b, r) {
  const cushions = 2 + Math.floor(r() * 3);
  for (let c = 0; c < cushions; c++) {
    const x = c ? between(r, -0.18, 0.18) : 0, z = c ? between(r, -0.18, 0.18) : 0, R = between(r, 0.07, 0.15), H = R * 0.35, ph = r() * 6;
    const at = (a, t) => {
      const k = 1 + 0.25 * Math.sin(a * 3 + ph) + 0.12 * Math.sin(a * 7 + ph);
      return V(x + Math.cos(a) * R * t * k, H * (1 - t * t) - 0.008, z + Math.sin(a) * R * t * k);
    };
    b.add(grid(LO ? 8 : 12, LO ? 2 : 3, (u, v) => at(-u * 6.283, v)), C(0x304d0e), KIND.moss, 0.2);
    for (let i = 0; i < few(70); i++) {
      const p = at(r() * 6.28, Math.sqrt(r()));
      b.add(blade(p, V(between(r, -0.6, 0.6), 1, between(r, -0.6, 0.6)), between(r, 0.012, 0.03), LO ? 0.012 : 0.008,
        { nu: 1, nv: 1, droop: 0, fold: 0, shape: (v) => 1 - v * 0.85, twist: r() * 3 }),
        (u, v) => C(v > 0.5 ? 0x86a528 : 0x3c5c12), KIND.moss, 0.6);
    }
  }
}

function twigs(b, r) {
  for (let i = 0; i < 3; i++) {
    const a = r() * 6.28, len = between(r, 0.15, 0.4);
    const p0 = V(between(r, -0.2, 0.2), 0.008, between(r, -0.2, 0.2));
    const p2 = p0.clone().add(yawDir(a, 0).multiplyScalar(len));
    p2.y = between(r, 0.006, 0.04);
    const p1 = p0.clone().lerp(p2, 0.5).add(V(between(r, -0.06, 0.06), 0.012, between(r, -0.06, 0.06)));
    const wood = C([0x4a3620, 0x66543a, 0x3a2a1a][Math.floor(r() * 3)]);
    b.add(tube(p0, p1, p2, 0.008, 0.003, 5, 5), wood, KIND.moss);
    const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
    for (let k = 0; k < 2; k++) {
      const s = curve.getPoint(between(r, 0.3, 0.8));
      const e = s.clone().add(yawDir(a + (k ? 0.8 : -0.8), 0.15).multiplyScalar(len * 0.3));
      b.add(tube(s, s.clone().lerp(e, 0.5), e, 0.0035, 0.0012, 3, 2), wood, KIND.moss);
    }
    const s = curve.getPoint(r());
    b.add(blade(s.setY(0.006), yawDir(r() * 6.28, 0.05), 0.07, 0.04, { droop: 0.02, fold: 0.5 }), C(0x8a5a1e), KIND.leaf, 0.4);
  }
}

// тропики: крупные листья на черешках
function bigleaf(b, r, lo) {
  const leaves = 6 + Math.floor(r() * 4);
  for (let i = 0; i < leaves; i++) {
    const a = i * 2.4 + r() * 0.6, h = between(r, 0.25, 0.9), d = between(r, 0.08, 0.3);
    const top = yawDir(a, 0).multiplyScalar(d).setY(h);
    b.add(tube(V(0, 0, 0), V(top.x * 0.2, h * 0.8, top.z * 0.2), top, 0.014, 0.007, 4, 4), C(0x5f8a2c), KIND.stem, 0.3);
    const len = between(r, 0.4, 0.75);
    b.add(blade(top, yawDir(a, between(r, 0.1, 0.6)), len, len * between(r, 0.5, 0.65), { nu: 4, nv: 7, droop: 0.35, fold: 0.25 }),
      C([0x2f7a1e, 0x3f8f24, 0x1f5f22][Math.floor(r() * 3)]), KIND.leaf, 0.9, 0.3);
  }
}

// cell — сторона ячейки, per — экземпляров на м², range — дальность, lod — граница упрощения.
export const SPECIES = [
  { key: 'amanita', make: amanita, biome: 'shade', per: 0.13, range: 20, lod: 6, cell: 6, sway: 0 },
  { key: 'boletus', make: boletus, biome: 'shade', per: 0.1, range: 20, lod: 6, cell: 6, sway: 0 },
  { key: 'toadstool', make: toadstools, biome: 'shade', per: 0.12, range: 16, lod: 6, cell: 6, sway: 0 },
  { key: 'clover', make: clover, biome: 'meadow', per: 0.8, range: 16, lod: 5, cell: 6, sway: 0.025 },
  { key: 'daisy', make: daisy, biome: 'meadow', per: 0.4, range: 20, lod: 6, cell: 6, sway: 0.05 },
  { key: 'bell', make: bellflower, biome: 'meadow', per: 0.18, range: 20, lod: 6, cell: 6, sway: 0.06 },
  { key: 'moss', make: moss, biome: 'shade', per: 0.45, range: 15, lod: 5, cell: 6, sway: 0 },
  { key: 'twig', make: twigs, biome: 'any', per: 0.14, range: 14, lod: 6, cell: 6, sway: 0 },
  { key: 'fern', make: fern, biome: 'shade', per: 0.08, range: 45, lod: 10, cell: 10, sway: 0.07 },
  { key: 'bush', make: bush, biome: 'edge', per: 0.009, range: 70, lod: 18, cell: 12, sway: 0.04 },
  { key: 'reed', make: reed, biome: 'shore', per: 0.45, range: 70, lod: 20, cell: 8, sway: 0.14 },
  { key: 'bigleaf', make: bigleaf, biome: 'tropic', per: 0.16, range: 45, lod: 12, cell: 10, sway: 0.04 },
  { key: 'jfern', make: fern, biome: 'tropic', per: 0.14, range: 40, lod: 10, cell: 10, sway: 0.07 },
];

export function makeVariant(species, variant, lo, seed = 1) {
  const b = new Builder();
  LO = lo;
  species.make(b, rng(seed * 977 + variant * 131 + species.key.length * 7919 + species.key.charCodeAt(0)), lo, variant);
  return b.build(species.sway);
}
