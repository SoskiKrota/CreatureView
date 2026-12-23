// Настоящие поверхности для посадки: ветки и стволы из геометрии деревьев, для прочего — коллайдеры
import * as THREE from 'three';

const CELL = 0.6, SPACING = 0.18; // в единицах модели
const cache = new WeakMap();      // геометрия -> клетки с точками [x,y,z,nx,ny,nz,...]
const local = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
const na = new THREE.Vector3(), nb = new THREE.Vector3(), nc = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
const world2 = new THREE.Vector3(), normal = new THREE.Vector3();
const inst = new THREE.Matrix4(), inverse = new THREE.Matrix4(), scale = new THREE.Vector3();

// Один раз на модель: точки по всей площади треугольников, разложенные по клеткам
function cellsOf(geo) {
  let cells = cache.get(geo);
  if (cells) return cells;
  const map = new Map(), pos = geo.attributes.position, nor = geo.attributes.normal, index = geo.index;
  const count = index ? index.count : pos.count;
  for (let t = 0; t < count; t += 3) {
    const i = index ? index.getX(t) : t, j = index ? index.getX(t + 1) : t + 1, k = index ? index.getX(t + 2) : t + 2;
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, j); c.fromBufferAttribute(pos, k);
    na.fromBufferAttribute(nor, i); nb.fromBufferAttribute(nor, j); nc.fromBufferAttribute(nor, k);
    const steps = Math.min(24, Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / SPACING)));
    for (let p = 0; p <= steps; p++) for (let q = 0; q <= steps - p; q++) {
      const u = p / steps, w = q / steps, r = 1 - u - w;
      v.set(0, 0, 0).addScaledVector(a, r).addScaledVector(b, u).addScaledVector(c, w);
      n.set(0, 0, 0).addScaledVector(na, r).addScaledVector(nb, u).addScaledVector(nc, w).normalize();
      const key = `${Math.floor(v.x / CELL)},${Math.floor(v.y / CELL)},${Math.floor(v.z / CELL)}`;
      let cell = map.get(key);
      if (!cell) map.set(key, cell = { box: new THREE.Box3(), data: [] });
      cell.box.expandByPoint(v);
      cell.data.push(v.x, v.y, v.z, n.x, n.y, n.z);
    }
  }
  cache.set(geo, cells = [...map.values()]);
  return cells;
}

// Деревья рядом с фокусом trees.js держит в теневых мешах; видимый ближний ствол идёт через два меша после теневого
function trunks(scene) {
  const group = scene.getObjectByName('trees');
  const out = [];
  group?.children.forEach((mesh, i) => {
    if (!mesh.castShadow || mesh.material.map || !mesh.userData.n) return;
    const near = group.children[i + 2];
    out.push({ mesh, geo: near?.material?.normalMap ? near.geometry : mesh.geometry });
  });
  return out;
}

/** Ближайшая точка веток/стволов не дальше range; accept(point, normal) отсеивает неподходящие */
export function nearestTree(scene, pos, range, accept) {
  let best = null, bestD = range;
  for (const { mesh, geo } of trunks(scene)) {
    for (let i = 0; i < mesh.userData.n; i++) {
      mesh.getMatrixAt(i, inst);
      const e = inst.elements;
      if (Math.hypot(e[12] - pos.x, e[14] - pos.z) > bestD + 6) continue;
      scale.setFromMatrixScale(inst);
      local.copy(pos).applyMatrix4(inverse.copy(inst).invert());
      const min = Math.min(scale.x, scale.y);
      for (const { box, data } of cellsOf(geo)) {
        if (box.distanceToPoint(local) * min > bestD) continue;
        for (let k = 0; k < data.length; k += 6) {
          world2.set(data[k], data[k + 1], data[k + 2]).applyMatrix4(inst);
          const d = world2.distanceTo(pos);
          if (d >= bestD) continue;
          normal.set(data[k + 3] / scale.x, data[k + 4] / scale.y, data[k + 5] / scale.z).transformDirection(inst);
          if (accept && !accept(world2, normal)) continue;
          bestD = d;
          best = { type: 'tree', point: world2.clone(), normal: normal.clone(), dist: d };
        }
      }
    }
  }
  return best;
}

/** Камни, арки, Древо-матерь, парящие скалы: ближайшая точка на цилиндре или конусе коллайдера */
export function nearestSolid(world, scene, pos, range) {
  const trees = new Set();
  for (const { mesh } of trunks(scene)) {
    for (let i = 0; i < mesh.userData.n; i++) {
      mesh.getMatrixAt(i, inst);
      trees.add(`${inst.elements[12].toFixed(1)},${inst.elements[14].toFixed(1)}`);
    }
  }
  let best = null, bestD = range;
  for (const o of world.obstacles) {
    if (Math.abs(o.x - pos.x) > range + o.r || Math.abs(o.z - pos.z) > range + o.r) continue;
    if (o.y1 - world.heightAt(o.x, o.z) < 0.3 || trees.has(`${o.x.toFixed(1)},${o.z.toFixed(1)}`)) continue;
    const dx = pos.x - o.x, dz = pos.z - o.z, d = Math.hypot(dx, dz) || 1e-6;
    const point = new THREE.Vector3(), nrm = new THREE.Vector3();
    if (pos.y >= o.y1 - 0.2 && !o.cone) {
      const k = Math.min(1, o.r * 0.9 / d);
      point.set(o.x + dx * k, o.y1, o.z + dz * k);
      nrm.set(0, 1, 0);
    } else {
      const y = THREE.MathUtils.clamp(pos.y, o.y0, o.y1);
      const r = o.cone ? o.r * (o.y1 - y) / (o.y1 - o.y0) : o.r;
      point.set(o.x + dx / d * r, y, o.z + dz / d * r);
      nrm.set(dx / d, o.cone ? o.r / (o.y1 - o.y0) : 0, dz / d).normalize();
    }
    const dist = point.distanceTo(pos);
    if (dist < bestD && point.y > world.heightAt(point.x, point.z) + 0.1) { bestD = dist; best = { type: 'stone', point, normal: nrm, dist }; }
  }
  return best;
}
