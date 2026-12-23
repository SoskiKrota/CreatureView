// Паутина: поверхность для лазания (рельеф + world.obstacles), нить и сети с росой
import * as THREE from 'three';

const CELL = 8, REACH = 3, BLEND = 0.3; // клетка сетки, запас вокруг препятствия, скругление углов

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

function obstacleDist(o, p) {
  const rho = Math.hypot(p.x - o.x, p.z - o.z);
  if (o.cone) {
    const d = Math.min(segDist(rho, p.y, 0, o.y0, o.r, o.y0), segDist(rho, p.y, o.r, o.y0, 0, o.y1));
    return p.y > o.y0 && rho < o.r * (o.y1 - p.y) / (o.y1 - o.y0) ? -d : d;
  }
  const dx = rho - o.r, dy = Math.max(o.y0 - p.y, p.y - o.y1);
  return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
}

export function createSurface(world) {
  const grid = new Map();
  for (const o of world.obstacles) {
    const reach = o.r + REACH;
    for (let i = Math.floor((o.x - reach) / CELL); i <= Math.floor((o.x + reach) / CELL); i++)
      for (let j = Math.floor((o.z - reach) / CELL); j <= Math.floor((o.z + reach) / CELL); j++) {
        const k = i * 4096 + j;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(o);
      }
  }

  // Знаковое расстояние до ближайшей поверхности; blend скругляет внутренние углы (земля -> ствол)
  function dist(p, blend = BLEND) {
    const h = world.heightAt(p.x, p.z), e = 0.3;
    const gx = (world.heightAt(p.x + e, p.z) - h) / e, gz = (world.heightAt(p.x, p.z + e) - h) / e;
    let d = (p.y - h) / Math.sqrt(1 + gx * gx + gz * gz);
    for (const o of grid.get(Math.floor(p.x / CELL) * 4096 + Math.floor(p.z / CELL)) ?? []) {
      const b = obstacleDist(o, p);
      const k = blend ? Math.max(blend - Math.abs(d - b), 0) / blend : 0;
      d = Math.min(d, b) - k * k * blend * 0.25;
    }
    return d;
  }

  const q = new THREE.Vector3();
  function normal(p, out, e = 0.04) {
    const at = (x, y, z) => dist(q.set(p.x + x, p.y + y, p.z + z));
    out.set(at(e, 0, 0) - at(-e, 0, 0), at(0, e, 0) - at(0, -e, 0), at(0, 0, e) - at(0, 0, -e));
    return out.lengthSq() > 1e-12 ? out.normalize() : out.set(0, 1, 0);
  }

  // Луч до поверхности: true и точка в out
  function raycast(from, dir, start, max, out) {
    for (let t = start, i = 0; t < max && i < 300; i++) {
      out.copy(from).addScaledVector(dir, t);
      const d = dist(out, 0);
      if (d < 0.03) return true;
      t += Math.max(d * 0.7, 0.04);
    }
    return false;
  }

  return { dist, normal, raycast };
}

// Нить: лента из SEG звеньев, развёрнутая к камере, с провисом и бегущим бликом
const SEG = 24;
export function createThread(scene) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 6), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 6), 3));
  const index = [];
  for (let i = 0; i < SEG; i++) { const a = i * 2; index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  geo.setIndex(index);
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);
  const p = new THREE.Vector3(), side = new THREE.Vector3(), along = new THREE.Vector3(), view = new THREE.Vector3();
  let time = 0;

  return {
    hide() { mesh.visible = false; },
    set(a, b, sag, camera, dt) {
      time += dt;
      mesh.visible = true;
      const pos = geo.attributes.position, col = geo.attributes.color;
      along.subVectors(b, a).normalize();
      for (let i = 0; i <= SEG; i++) {
        const t = i / SEG;
        p.lerpVectors(a, b, t).y -= sag * 4 * t * (1 - t);
        view.subVectors(camera.position, p);
        const w = 0.002 + view.length() * 0.0008;
        side.crossVectors(along, view).normalize().multiplyScalar(w);
        pos.setXYZ(i * 2, p.x + side.x, p.y + side.y, p.z + side.z);
        pos.setXYZ(i * 2 + 1, p.x - side.x, p.y - side.y, p.z - side.z);
        const shine = 0.85 + 2 * Math.max(0, Math.sin(t * 9 - time * 3)) ** 12;
        col.setXYZ(i * 2, shine * 0.92, shine * 0.96, shine);
        col.setXYZ(i * 2 + 1, shine * 0.75, shine * 0.8, shine * 0.9);
      }
      pos.needsUpdate = col.needsUpdate = true;
    },
    dispose() { scene.remove(mesh); geo.dispose(); mat.dispose(); },
  };
}

// Сети: до MAX штук, каждая — одна геометрия (нити и капли)
const MAX = 5, SPOKES = 16, TURNS = 11, R = 0.55;
const DROP = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [-1, 0, 0], [0, -1, 0], [0, 0, -1]];
const FACES = [[0, 1, 2], [1, 3, 2], [3, 4, 2], [4, 0, 2], [1, 0, 5], [3, 1, 5], [4, 3, 5], [0, 4, 5]];

export function createWebs(scene, surface) {
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide });
  const webs = [];

  // center — середина сети, up и right — оси плоскости
  function add(center, up, right) {
    const pos = [], col = [], a = new THREE.Vector3(), side = new THREE.Vector3(), face = new THREE.Vector3().crossVectors(right, up);
    const push = (v, c) => { pos.push(v.x, v.y, v.z); col.push(c * 0.9, c * 0.95, c); };
    function strand(p0, p1, w = 0.0022) {
      side.subVectors(p1, p0).cross(face).normalize().multiplyScalar(w);
      const c = [p0.clone().add(side), p0.clone().sub(side), p1.clone().add(side), p1.clone().sub(side)];
      for (const i of [0, 1, 2, 1, 3, 2]) push(c[i], 0.85);
    }
    const drop = (p) => {
      const r = 0.004 + Math.random() * 0.006;
      for (const f of FACES) for (const i of f) push(a.fromArray(DROP[i]).multiplyScalar(r).add(p), DROP[i][1] > 0 ? 3 : 1.1);
    };
    const point = (angle, r) => center.clone().addScaledVector(right, Math.cos(angle) * r).addScaledVector(up, Math.sin(angle) * r);
    const rim = [];
    for (let i = 0; i < SPOKES; i++) {
      const angle = (i + Math.random() * 0.4) / SPOKES * Math.PI * 2;
      rim.push({ angle, r: R * (0.85 + Math.random() * 0.3) });
    }
    const dir = new THREE.Vector3(), hit = new THREE.Vector3();
    rim.forEach(({ angle, r }, i) => {
      const next = rim[(i + 1) % SPOKES], end = point(angle, r);
      strand(center, end);
      strand(end, point(next.angle, next.r), 0.0028);
      for (let k = 1; k <= TURNS; k++) {
        const f0 = (k + i / SPOKES) / (TURNS + 1), f1 = (k + (i + 1) / SPOKES) / (TURNS + 1);
        const p0 = point(angle, r * f0);
        const p1 = point(next.angle, next.r * (i === SPOKES - 1 ? f0 + 1 / (TURNS + 1) : f1));
        const mid = p0.clone().lerp(p1, 0.5).addScaledVector(up, -0.008);
        strand(p0, mid, 0.0015);
        strand(mid, p1, 0.0015);
        if (Math.random() < 0.45) drop(Math.random() < 0.5 ? mid : p0);
      }
      // растяжки до ближайших веток и земли
      dir.subVectors(end, center).normalize();
      if (i % 2 === 0 && surface.raycast(end, dir, 0.05, 2.5, hit)) strand(end, hit, 0.0028);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const mesh = new THREE.Mesh(geo, mat);
    scene.add(mesh);
    webs.push(mesh);
    if (webs.length > MAX) { const old = webs.shift(); scene.remove(old); old.geometry.dispose(); }
  }

  function dispose() {
    for (const m of webs.splice(0)) { scene.remove(m); m.geometry.dispose(); }
    mat.dispose();
  }

  return { add, dispose };
}
