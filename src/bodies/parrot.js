// Тело попугая: подразделение Loop (база, морфы и цвета вместе), маховые перья и глаза — всё в одной геометрии.
// Единицы модели: +Z вперёд, крылья вдоль X.
import * as THREE from 'three';

const LEVELS = 2; // 626 → ~10 тыс. треугольников

// streams: массивы координат (база и морф-дельты) по сваренным вершинам; все веса линейны, поэтому общие
function loop({ streams, tris, colors }) {
  const count = streams[0].length / 3;
  const edges = new Map(), near = Array.from({ length: count }, () => new Set());
  const id = (a, b) => (a < b ? a * 65536 + b : b * 65536 + a);
  for (let t = 0; t < tris.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = tris[t + e], b = tris[t + (e + 1) % 3], c = tris[t + (e + 2) % 3];
      near[a].add(b); near[b].add(a);
      const k = id(a, b);
      if (!edges.has(k)) edges.set(k, { a, b, far: [], index: count + edges.size });
      edges.get(k).far.push(c);
    }
  }
  const rows = near.map((set, i) => {
    const n = set.size, beta = n === 3 ? 3 / 16 : 3 / (8 * n);
    return [[i, 1 - n * beta], ...[...set].map((j) => [j, beta])];
  });
  for (const { a, b, far } of edges.values()) {
    rows.push(far.length === 2
      ? [[a, 0.375], [b, 0.375], [far[0], 0.125], [far[1], 0.125]]
      : [[a, 0.5], [b, 0.5]]);
  }
  const next = streams.map((src) => {
    const out = new Float32Array(rows.length * 3);
    rows.forEach((row, i) => {
      for (const [j, w] of row) for (let c = 0; c < 3; c++) out[i * 3 + c] += src[j * 3 + c] * w;
    });
    return out;
  });
  const outTris = [], outColors = []; // цвета по углам граней: границы окраса не расплываются
  for (let t = 0; t < tris.length; t += 3) {
    const v = [tris[t], tris[t + 1], tris[t + 2]];
    const m = v.map((a, e) => edges.get(id(a, v[(e + 1) % 3])).index);
    const col = [0, 1, 2].map((e) => colors.slice((t + e) * 3, (t + e) * 3 + 3));
    const mc = col.map((x, e) => x.map((u, c) => (u + col[(e + 1) % 3][c]) / 2));
    outTris.push(v[0], m[0], m[2], m[0], v[1], m[1], m[2], m[1], v[2], m[0], m[1], m[2]);
    for (const x of [col[0], mc[0], mc[2], mc[0], col[1], mc[1], mc[2], mc[1], col[2], mc[0], mc[1], mc[2]]) outColors.push(...x);
  }
  return { streams: next, tris: outTris, colors: outColors };
}

function weld(source) {
  const pos = source.attributes.position, col = source.attributes.color;
  const morphs = source.morphAttributes.position ?? [];
  const at = new Map(), map = [], first = [];
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(2)},${pos.getY(i).toFixed(2)},${pos.getZ(i).toFixed(2)}`;
    if (!at.has(key)) { at.set(key, first.length); first.push(i); }
    map.push(at.get(key));
  }
  const streams = [pos, ...morphs].map((attr, s) => {
    const out = new Float32Array(first.length * 3);
    first.forEach((i, v) => {
      for (let c = 0; c < 3; c++) {
        const abs = s && !source.morphTargetsRelative ? pos.getComponent(i, c) : 0;
        out[v * 3 + c] = attr.getComponent(i, c) - abs;
      }
    });
    return out;
  });
  const tris = [], colors = [];
  const n = source.index ? source.index.count : pos.count;
  for (let k = 0; k < n; k++) {
    const i = source.index ? source.index.getX(k) : k;
    tris.push(map[i]);
    colors.push(col.getX(i), col.getY(i), col.getZ(i));
  }
  return { streams, tris, colors };
}

// гладкие нормали: база и дельты для каждой морф-цели
function normalsOf({ streams, tris }) {
  const base = streams[0];
  const solve = (delta) => {
    const out = new Float32Array(base.length);
    const p = (v, c) => base[v * 3 + c] + (delta ? delta[v * 3 + c] : 0);
    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
      const ux = p(c, 0) - p(b, 0), uy = p(c, 1) - p(b, 1), uz = p(c, 2) - p(b, 2);
      const vx = p(a, 0) - p(b, 0), vy = p(a, 1) - p(b, 1), vz = p(a, 2) - p(b, 2);
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      for (const v of [a, b, c]) for (let k = 0; k < 3; k++) out[v * 3 + k] += n[k];
    }
    for (let i = 0; i < out.length; i += 3) {
      const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
      out[i] /= l; out[i + 1] /= l; out[i + 2] /= l;
    }
    return out;
  };
  const flat = solve();
  return [flat, ...streams.slice(1).map((d) => solve(d).map((v, i) => v - flat[i]))];
}

export function buildParrot(source) {
  let mesh = weld(source);
  for (let i = 0; i < LEVELS; i++) mesh = loop(mesh);
  const normals = normalsOf(mesh);
  const { streams, tris, colors } = mesh;
  const base = streams[0], targets = streams.length - 1;

  const out = { pos: [], nor: [], col: [], feather: [], eye: [] };
  const morphPos = Array.from({ length: targets }, () => []), morphNor = Array.from({ length: targets }, () => []);
  tris.forEach((v, k) => {
    for (let c = 0; c < 3; c++) {
      out.pos.push(base[v * 3 + c]);
      out.nor.push(normals[0][v * 3 + c]);
      out.col.push(colors[k * 3 + c]);
      for (let m = 0; m < targets; m++) {
        morphPos[m].push(streams[m + 1][v * 3 + c]);
        morphNor[m].push(normals[m + 1][v * 3 + c]);
      }
    }
    out.feather.push(0, -1);
    out.eye.push(0, 0, 0);
  });

  const nearest = (x, y, z) => {
    let best = 0, d = Infinity;
    for (let i = 0; i < base.length / 3; i++) {
      const e = (base[i * 3] - x) ** 2 + (y === null ? 0 : (base[i * 3 + 1] - y) ** 2) + (base[i * 3 + 2] - z) ** 2;
      if (e < d) { d = e; best = i; }
    }
    return best;
  };
  const colorOf = (v) => colors.slice(tris.indexOf(v) * 3, tris.indexOf(v) * 3 + 3);

  // перо: от вершины A на кромке назад по хорде (A − B); морфы экстраполируются, и перо машет вместе с крылом
  const ROWS = [[0, 0.55], [0.3, 1], [0.65, 0.85], [0.88, 0.5], [1, 0]];
  const feather = (a, b, c3, dx, dz, width, lift) => {
    let len = Math.hypot(dx, dz), side = [-dz / len * width / 2, dx / len * width / 2];
    // аффинные координаты по трём вершинам крыла (A, вперёд B, вбок C): перо поворачивается вместе с ним
    const at = (v, c) => base[v * 3 + c];
    const e1 = [0, 1, 2].map((c) => at(b, c) - at(a, c)), e2 = [0, 1, 2].map((c) => at(c3, c) - at(a, c));
    const det = e1[0] * e2[2] - e1[2] * e2[0];
    const ok = Math.abs(det) > 6;
    // у каждого пера свой оттенок, длина и ширина: ряд читается по отдельным перьям, край неровный
    const h = (n) => { const v = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };
    seed++;
    const tone = 0.78 + h(1) * 0.42, warm = (h(2) - 0.5) * 0.2, jitter = 0.9 + h(3) * 0.2;
    dx *= jitter; dz *= jitter; width *= 0.9 + h(4) * 0.2;
    const color = colorOf(a).map((u, i) => u * tone * (1 + warm * (1 - i)));
    const vertex = (t, s, w, face) => {
      const ox = dx * (t - 0.25) + side[0] * s * w, oz = dz * (t - 0.25) + side[1] * s * w;
      const p = ok ? (ox * e2[2] - oz * e2[0]) / det : 0, q = ok ? (e1[0] * oz - e1[2] * ox) / det : 0;
      const y = Math.max(-2.5, Math.min(2.5, p * e1[1] + q * e2[1]));
      out.pos.push(at(a, 0) + ox, at(a, 1) + y + lift + (s === 0 ? 0.18 : 0), at(a, 2) + oz);
      out.nor.push(face * normals[0][a * 3], face * normals[0][a * 3 + 1], face * normals[0][a * 3 + 2]);
      const shade = 1 - 0.35 * t;
      out.col.push(color[0] * shade, color[1] * shade, color[2] * shade);
      for (let m = 0; m < targets; m++) {
        for (let c = 0; c < 3; c++) {
          const s0 = streams[m + 1], d = s0[a * 3 + c];
          morphPos[m].push(d + p * (s0[b * 3 + c] - d) + q * (s0[c3 * 3 + c] - d));
          morphNor[m].push(face * normals[m + 1][a * 3 + c]);
        }
      }
      out.feather.push(s, t);
      out.eye.push(0, 0, 0);
    };
    for (let r = 0; r + 1 < ROWS.length; r++) {
      const [t0, w0] = ROWS[r], [t1, w1] = ROWS[r + 1];
      for (const [s0, s1] of [[-1, 0], [0, 1]]) {
        const quad = [[t0, s0, w0], [t1, s0, w1], [t1, s1, w1], [t0, s0, w0], [t1, s1, w1], [t0, s1, w0]];
        for (const v of quad) vertex(...v, 1);
        for (const v of [...quad].reverse()) vertex(...v, -1); // изнанка пера
      }
    }
  };

  let seed = 1;
  // верхняя вершина около точки (x, z): кроющие перья лежат сверху крыла, а не под ним
  const top = (x, z) => {
    let best = -1, y = -Infinity;
    for (let i = 0; i < base.length / 3; i++) {
      if (Math.hypot(base[i * 3] - x, base[i * 3 + 2] - z) < 1.8 && base[i * 3 + 1] > y) { y = base[i * 3 + 1]; best = i; }
    }
    return best < 0 ? nearest(x, null, z) : best;
  };

  // задняя кромка крыла: z по размаху
  const EDGE = [[8, -16], [12, -17.5], [17, -15.5], [22, -14.5], [26, -11.5], [31, -5.5], [35, -3], [39, 3]];
  const edgeZ = (x) => {
    const i = Math.max(1, EDGE.findIndex((p) => p[0] >= x));
    const [x0, z0] = EDGE[i - 1], [x1, z1] = EDGE[i];
    return z0 + (z1 - z0) * (x - x0) / (x1 - x0);
  };
  for (const s of [-1, 1]) {
    for (let k = 0; k < 16; k++) {
      const x = 8.5 + k * 1.95, out01 = k / 15;
      const a = nearest(s * x, null, edgeZ(x) + 0.5), b = nearest(s * x, null, edgeZ(x) + 10);
      const c = nearest(s * (x + (x > 30 ? -6 : 6)), null, edgeZ(x + (x > 30 ? -6 : 6)) + 4);
      const len = 6.5 + 3 * Math.sin(out01 * 2.6);
      feather(a, b, c, s * len * out01 * out01 * 0.6, -len * (1 - 0.35 * out01), 2.9, (k % 2) * 0.12);
    }
  }
  // два ряда кроющих перьев поверх оснований маховых
  for (const s of [-1, 1]) {
    for (const [inset, length, width, lift, count] of [[3.5, 5.2, 2.3, 0.45, 15], [7, 3.8, 2.1, 0.6, 13]]) {
      for (let k = 0; k < count; k++) {
        const x = 9 + k * 1.75 + (inset > 5 ? 0.8 : 0), out01 = k / 15, side = x > 30 ? -5 : 5;
        const a = top(s * x, edgeZ(x) + inset), b = top(s * x, edgeZ(x) + inset + 5);
        const c = top(s * (x + side), edgeZ(x + side) + inset);
        feather(a, b, c, s * length * out01 * out01 * 0.5, -length, width, lift + (k % 2) * 0.1);
      }
    }
  }
  for (let k = -4; k <= 4; k++) {
    const a = nearest(k * 0.8, 0, -36), b = nearest(k * 0.5, 0, -22), c = nearest(k < 0 ? 5 : -5, 0, -34);
    const len = 40 - Math.abs(k) * 4.5;
    feather(a, b, c, k * 1.5, -len, 3.2, 1.9 - Math.abs(k) * 0.32 + (k < 0 ? 0.13 : 0));
  }

  // глаза: сферы, приколотые к ближайшей вершине; радужка, веко и блик — в шейдере
  const ball = new THREE.SphereGeometry(0.95, 16, 12).toNonIndexed().attributes.position;
  for (const s of [-1, 1]) {
    const v = nearest(s * 2.7, 4.4, 16.3);
    const center = [s * 2.25, 4.4, 16.35];
    for (let i = 0; i < ball.count; i++) {
      const d = [ball.getX(i), ball.getY(i), ball.getZ(i)].map((u) => u / 0.95);
      for (let c = 0; c < 3; c++) {
        out.pos.push(center[c] + d[c] * 0.95);
        out.nor.push(d[c]);
        for (let m = 0; m < targets; m++) { morphPos[m].push(streams[m + 1][v * 3 + c]); morphNor[m].push(0); }
      }
      out.col.push(0.02, 0.01, 0.01);
      out.feather.push(0, -1);
      out.eye.push(d[0] * s, d[1], d[2]); // x — наружу
    }
  }

  const geo = new THREE.BufferGeometry();
  const attr = (a, n) => new THREE.Float32BufferAttribute(a, n);
  geo.setAttribute('position', attr(out.pos, 3));
  geo.setAttribute('normal', attr(out.nor, 3));
  geo.setAttribute('color', attr(out.col, 3));
  geo.setAttribute('aFeather', attr(out.feather, 2));
  geo.setAttribute('aEye', attr(out.eye, 3));
  geo.morphAttributes.position = morphPos.map((a) => attr(a, 3));
  geo.morphAttributes.normal = morphNor.map((a) => attr(a, 3));
  geo.morphTargetsRelative = true;
  geo.computeBoundingSphere();
  geo.userData.parrot = true;
  return geo;
}
