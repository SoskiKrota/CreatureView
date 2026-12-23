// Процедурный полосатый кот. Локально: вперёд +Z, центр тела в нуле, земля на y = -0.24
import * as THREE from 'three';

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const X = v(1, 0, 0), t = v(), up = v(), side = v(), p = v();

// Гладкая трубка переменного сечения; set() можно вызывать каждый кадр
function loft(rings, segs, material) {
  const pos = new Float32Array(rings * (segs + 1) * 3), uv = [], index = [];
  for (let i = 0; i < rings; i++) for (let j = 0; j <= segs; j++) {
    uv.push(j / segs, i / (rings - 1));
    if (i < rings - 1 && j < segs) {
      const a = i * (segs + 1) + j, c = a + segs + 1;
      index.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.set = (curve, radius, sx = 1) => {
    for (let i = 0, k = 0; i < rings; i++) {
      const s = i / (rings - 1), c = curve.getPoint(s), r = radius(s);
      curve.getTangent(s, t);
      up.crossVectors(t, X).normalize();
      side.crossVectors(up, t);
      for (let j = 0; j <= segs; j++) {
        const a = j / segs * Math.PI * 2 - Math.PI / 2;
        p.copy(c).addScaledVector(side, Math.cos(a) * r * sx).addScaledVector(up, Math.sin(a) * r);
        pos[k++] = p.x; pos[k++] = p.y; pos[k++] = p.z;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
  };
  return mesh;
}

// Радиус по таблице равноотстоящих значений
const table = (list) => (s) => {
  const x = s * (list.length - 1), i = Math.min(Math.floor(x), list.length - 2);
  return THREE.MathUtils.lerp(list[i], list[i + 1], x - i);
};

function canvasTexture(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  draw(c.getContext('2d'));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Шерсть: u — вокруг (0 — брюхо, 0.5 — спина), v — вдоль; полосы поперёк тела и волоски
const fur = (stripes, belly) => canvasTexture((g) => {
  g.fillStyle = '#a9855c'; g.fillRect(0, 0, 256, 256);
  g.filter = 'blur(3px)';
  g.strokeStyle = '#3f2c1d';
  for (let i = 0; i < stripes; i++) {
    const y = (i + 0.5) / stripes * 256;
    g.lineWidth = 256 / stripes * 0.38;
    g.beginPath(); g.moveTo(40, y);
    for (let x = 40; x <= 216; x += 22) g.lineTo(x, y + Math.sin(x * 0.07 + i * 2.3) * 5);
    g.stroke();
  }
  g.fillStyle = 'rgba(55,36,22,.7)'; g.fillRect(116, 0, 24, 256);
  if (belly) { g.fillStyle = '#e6d8bd'; g.fillRect(-10, 0, 52, 256); g.fillRect(214, 0, 52, 256); }
  g.filter = 'none';
  grain(g, 5000);
});

function grain(g, count) {
  for (let i = 0; i < count; i++) {
    const x = Math.random() * 256, y = Math.random() * 256;
    g.strokeStyle = Math.random() < 0.5 ? 'rgba(255,238,205,.28)' : 'rgba(35,22,12,.3)';
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.random() * 2 - 1, y + 4 + Math.random() * 5); g.stroke();
  }
}

export function createCatBody() {
  const root = new THREE.Group();
  const mat = (o) => new THREE.MeshStandardMaterial({ roughness: 0.92, ...o });
  const bodyMat = mat({ map: fur(9, true) }), legMat = mat({ map: fur(6, false) }), tailMat = mat({ map: fur(8, false) });
  const headMat = mat({ map: canvasTexture((g) => { g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256); grain(g, 4000); }), vertexColors: true });
  const paleMat = mat({ color: 0xe6d8bd }), pinkMat = mat({ color: 0xc9827a, roughness: 0.6 });
  const eyeMat = mat({ color: 0xc8d24a, emissive: 0x3a4208, roughness: 0.15 }), blackMat = mat({ color: 0x050403, roughness: 0.2 });
  const add = (parent, geo, material, x, y, z) => {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const ball = new THREE.SphereGeometry(1, 16, 12);

  // туловище с шеей — один меш
  const torso = loft(32, 28, bodyMat);
  torso.set(new THREE.CatmullRomCurve3([v(0, 0, -0.33), v(0, 0.015, -0.2), v(0, -0.005, 0), v(0, 0.01, 0.16), v(0, 0.08, 0.25), v(0, 0.13, 0.31)]),
    table([0.012, 0.09, 0.12, 0.112, 0.105, 0.112, 0.118, 0.092, 0.07, 0.06]), 0.88);
  root.add(torso);

  // голова: сфера со скулами и мордой, окрас по вершинам
  const headGeo = new THREE.SphereGeometry(1, 48, 32), hp = headGeo.attributes.position, colors = [];
  const base = new THREE.Color(0xa9855c), dark = new THREE.Color(0x4a3422), pale = new THREE.Color(0xe6d8bd), c = new THREE.Color();
  for (let i = 0; i < hp.count; i++) {
    p.fromBufferAttribute(hp, i);
    const front = Math.max(0, p.z), muzzle = Math.exp(-(p.x * p.x * 9 + (p.y + 0.35) ** 2 * 12)) * front;
    const cheek = Math.exp(-((Math.abs(p.x) - 0.8) ** 2 * 8 + (p.y + 0.3) ** 2 * 8));
    c.copy(base);
    if (p.y > 0.2 && Math.sin(p.x * 17) > 0.45) c.lerp(dark, Math.min(1, (p.y - 0.2) * 3));
    if (Math.abs(p.x) > 0.55 && Math.sin(p.y * 16) > 0.6) c.lerp(dark, 0.7);
    c.lerp(pale, THREE.MathUtils.clamp(muzzle * 2.2 + (-p.y - 0.6) * 3, 0, 1));
    colors.push(c.r, c.g, c.b);
    hp.setXYZ(i, p.x * (0.108 + cheek * 0.022), p.y * 0.09, p.z * 0.092 + muzzle * 0.034);
  }
  headGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  headGeo.computeVertexNormals();
  const head = new THREE.Group();
  head.position.set(0, 0.145, 0.34);
  root.add(head);
  add(head, headGeo, headMat, 0, 0, 0);
  add(head, ball, pinkMat, 0, -0.018, 0.121).scale.set(0.016, 0.01, 0.008);
  const ear = new THREE.ConeGeometry(1, 1, 16);
  const whisk = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Group();
    e.position.set(s * 0.062, 0.092, -0.005);
    e.rotation.set(-0.1, s * 0.3, -s * 0.35);
    head.add(e);
    add(e, ear, legMat, 0, 0, 0).scale.set(0.045, 0.09, 0.024);
    add(e, ear, pinkMat, 0, -0.006, 0.01).scale.set(0.028, 0.062, 0.017);
    const eye = add(head, ball, eyeMat, s * 0.043, 0.014, 0.075);
    eye.scale.set(0.023, 0.019, 0.015);
    eye.rotation.y = s * 0.35;
    add(eye, ball, blackMat, 0, 0, 0.82).scale.set(0.17, 0.82, 0.24);
    for (let i = 0; i < 4; i++) whisk.push(s * 0.028, -0.03 - i * 0.005, 0.11, s * (0.17 - i * 0.008), -0.012 - i * 0.024, 0.085);
  }
  const whiskGeo = new THREE.BufferGeometry();
  whiskGeo.setAttribute('position', new THREE.Float32BufferAttribute(whisk, 3));
  const whiskMat = new THREE.LineBasicMaterial({ color: 0xf4efe2, transparent: true, opacity: 0.6 });
  const whiskers = new THREE.LineSegments(whiskGeo, whiskMat);
  whiskers.onBeforeRender = (r, s, camera) => { // из глаз (камера у самой головы) усы не рисуем
    const e = camera.matrixWorld.elements, m = whiskers.matrixWorld.elements;
    whiskMat.opacity = Math.hypot(e[12] - m[12], e[13] - m[13], e[14] - m[14]) < 0.6 ? 0 : 0.6;
  };
  head.add(whiskers);

  // лапы: две передние, две задние; пары по диагонали шагают вместе
  const legs = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([s, f]) => {
    const front = f > 0, mesh = loft(18, 14, legMat), paw = add(root, ball, paleMat, 0, 0, 0);
    paw.scale.set(0.038, 0.027, 0.052);
    root.add(mesh);
    mesh.userData.paw = paw.userData.paw = front;
    return {
      front, mesh, paw, group: (s > 0) === front ? 0 : 1,
      hip: v(s * 0.062, front ? -0.01 : 0.005, front ? 0.17 : -0.22),
      rest: v(s * 0.082, -0.215, front ? 0.2 : -0.23),
      curve: new THREE.CatmullRomCurve3([v(), v(), v(), v()], false, 'centripetal'),
      radius: table(front ? [0.055, 0.046, 0.033, 0.027, 0.025, 0.028] : [0.072, 0.064, 0.036, 0.025, 0.023, 0.027]),
    };
  });

  // двухзвенная IK в плоскости YZ: локоть смотрит назад, колено — вперёд, у задних ещё скакательный сустав
  function solve(leg, foot) {
    const [hip, knee, ankle, end] = leg.curve.points, dir = leg.front ? -1 : 1;
    hip.copy(leg.hip);
    end.copy(foot);
    ankle.copy(foot);
    ankle.y += leg.front ? 0.05 : 0.075;
    ankle.z += leg.front ? -0.008 : -0.05;
    const a = leg.front ? 0.12 : 0.14, b = leg.front ? 0.11 : 0.12;
    t.subVectors(ankle, hip);
    const d = THREE.MathUtils.clamp(t.length(), 0.04, a + b - 0.002);
    t.normalize();
    const k = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - k * k));
    up.set(0, 0, dir).addScaledVector(t, -t.z * dir).normalize();
    knee.copy(hip).addScaledVector(t, k).addScaledVector(up, h);
    leg.curve.updateArcLengths();
    leg.mesh.set(leg.curve, leg.radius);
    leg.paw.position.copy(foot);
    leg.paw.position.z += 0.012;
  }

  const tail = loft(24, 14, tailMat);
  root.add(tail);
  const tailCurve = new THREE.CatmullRomCurve3([v(0, 0.02, -0.3), v(), v(), v()]);
  const tailRadius = table([0.042, 0.034, 0.03, 0.028, 0.027, 0.02, 0.006]);
  // raise: 0 — опущен, 1 — трубой
  function wag(time, raise) {
    const [, a, b, end] = tailCurve.points, s = Math.sin(time * 1.6);
    a.set(s * 0.025, 0.02 + raise * 0.08, -0.43);
    b.set(s * 0.07, -0.03 + raise * 0.27, -0.53);
    end.set(Math.sin(time * 1.6 - 1) * 0.14, -0.01 + raise * 0.42, -0.57 + raise * 0.08);
    tailCurve.updateArcLengths();
    tail.set(tailCurve, tailRadius);
  }

  root.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
  for (const leg of legs) solve(leg, leg.rest);
  wag(0, 0.5);
  return {
    root, legs, solve, wag, head,
    dispose() {
      root.removeFromParent();
      root.traverse((m) => m.geometry?.dispose());
      for (const m of [bodyMat, legMat, tailMat, headMat, paleMat, pinkMat, eyeMat, blackMat, whiskMat]) { m.map?.dispose(); m.dispose(); }
    },
  };
}
