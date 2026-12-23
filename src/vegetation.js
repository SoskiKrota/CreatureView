// Трава, деревья и камни по ячейкам: рисуются только рядом, у границы плавно уменьшаются
import * as THREE from 'three';
import { size, heightAt, slopeAt, biomeAt, forestness, meadowness, gorgeAt } from './terrain.js';
import { createTrees, treeObstacles } from './trees.js';
import { createGrass } from './grass.js';
import { rockMaterial } from './rock-material.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { place } from './places.js';
import { tropicality } from './regions.js';

const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const uTime = { value: 0 }, uFocus = { value: new THREE.Vector3() };

// Масштаб экземпляра спадает к нулю у границы range (меш стоит в начале координат)
function fading(mat, range, sway = '') {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.uniforms.uFocus = uFocus;
    s.vertexShader = 'uniform float uTime;\nuniform vec3 uFocus;\n' + s.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
      ${sway}
      transformed *= 1.0 - smoothstep(${(range * 0.75).toFixed(1)}, ${range.toFixed(1)}, distance(instanceMatrix[3].xz, uFocus.xz));`);
  };
  mat.customProgramCacheKey = () => 'veg' + range + sway.length;
  return mat;
}

function instanced(geo, mat, matrices, shadows) {
  const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
  matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.computeBoundingSphere();
  mesh.castShadow = shadows;
  mesh.receiveShadow = true;
  return mesh;
}

const near = (c, p, range) => Math.hypot(Math.max(Math.abs(p.x - c.x) - c.half, 0), Math.max(Math.abs(p.z - c.z) - c.half, 0)) < range;

// Особые места: деревья и камни там не растут, трава — ближе половины радиуса
const CLEAR = ['cave', 'arch', 'pillars', 'tree', 'mushrooms', 'whale', 'crater'].map(place);
const inPlace = (x, z, k = 1) => CLEAR.some((p) => Math.hypot(x - p.x, z - p.z) < p.r * k);

const std = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true });

// Раскладывает места по квадратным ячейкам и строит по мешу на часть модели
function addCells(group, cells, spots, parts, range, cell = 120) {
  const byCell = new Map();
  for (const m of spots) {
    const i = Math.floor(m.elements[12] / cell), j = Math.floor(m.elements[14] / cell), key = i * 4096 + j;
    if (!byCell.has(key)) byCell.set(key, { x: (i + 0.5) * cell, z: (j + 0.5) * cell, half: cell / 2, range, list: [] });
    byCell.get(key).list.push(m);
  }
  for (const c of byCell.values()) {
    c.meshes = parts.map(([geo, mat]) => instanced(geo, mat, c.list, true));
    group.add(...c.meshes);
    cells.push(c);
  }
}

// Конусы стоят, пока не загрузятся настоящие деревья (trees.js); столкновения сразу по новым
function addTrees(group, spots, obstacles) {
  const RANGE = 460, cones = new THREE.Group(), cells = [], d = new THREE.Object3D();
  const matrices = spots.map((t) => {
    d.position.set(t.x, t.y, t.z);
    d.rotation.set(0, t.yaw, 0);
    d.scale.setScalar(t.s);
    d.updateMatrix();
    return d.matrix.clone();
  });
  addCells(cones, cells, matrices, [
    [new THREE.CylinderGeometry(0.3, 0.5, 4, 6).translate(0, 2, 0), fading(std(0x6b4a2b), RANGE)],
    [new THREE.ConeGeometry(2.6, 7, 7).translate(0, 6.5, 0), fading(std(0x2f5d2c), RANGE)],
  ], RANGE);
  group.add(cones);
  for (const t of spots) obstacles.push(...treeObstacles(t));
  let ready = false;
  const trees = createTrees(group, spots, () => { ready = true; group.remove(cones); });
  return (dt, focus) => {
    trees(dt, focus);
    if (!ready) for (const c of cells) for (const m of c.meshes) m.visible = near(c, focus, c.range);
  };
}

// Тропики: пальмы (чаще у воды) и высокие широколиственные. Дальше: сосны в лесу и на высоте, с примесью берёз и дубов; дубы и берёзы на лугу
function treeModel(x, z, h, k) {
  const mix = (k * 331) % 1, two = Math.floor(k * 977) % 2 + 1;
  if (tropicality(x, z) > (k * 613) % 1) return mix < (h < 8 ? 0.65 : 0.35) ? 'palm' + two : 'jungle1';
  const rocky = h > 24 || [[14, 0], [-14, 0], [0, 14], [0, -14]].some(([a, b]) => biomeAt(x + a, z + b) === 'rock');
  if (rocky) return 'pine' + two;
  if (forestness(x, z) > 0.4) return mix < 0.16 ? 'birch1' : mix < 0.24 ? 'oak' + two : 'pine' + two;
  return mix < 0.3 ? 'birch1' : 'oak' + two;
}

function treeSpots(r) {
  const STEP = 9.5, spots = [];
  for (let gx = -size / 2; gx < size / 2; gx += STEP) for (let gz = -size / 2; gz < size / 2; gz += STEP) {
    const x = gx + r() * STEP, z = gz + r() * STEP, pick = r(), yaw = r() * 6.283, k = r();
    const h = heightAt(x, z);
    if (h < 2 || h > 40) continue;
    if (pick > Math.max(0.035 * (1 - meadowness(x, z)) + forestness(x, z) * 0.72, tropicality(x, z) * 0.4)) continue;
    if (slopeAt(x, z) > 0.85 || biomeAt(x, z) === 'beach' || inPlace(x, z)) continue;
    spots.push({ x, y: h - 0.15, z, yaw, s: 0.7 + k * 0.65, model: treeModel(x, z, h, k) });
  }
  return spots;
}

function addRocks(group, cells, r, obstacles) {
  const RANGE = 340, spots = [], d = new THREE.Object3D();
  const scatter = (count, cx, cz, span, minH, maxH) => {
    for (let n = 0, tries = 0; n < count && tries < count * 8; tries++) {
      const x = cx + (r() - 0.5) * span, z = cz + (r() - 0.5) * span, h = heightAt(x, z);
      if (h < minH || h > maxH || inPlace(x, z) || gorgeAt(x, z)[0] < 13) continue; // щель каньона не засыпать
      d.position.set(x, h, z);
      d.rotation.set(r(), r() * 6.283, 0);
      d.scale.set(0.5 + r() * 1.8, 0.4 + r(), 0.5 + r() * 1.5);
      if (h > 30 && r() < 0.25) d.scale.multiplyScalar(2.5); // скалы на горе
      // на склоне утапливаем, чтобы камень не висел
      const e = 0.6 * (d.scale.x + d.scale.z);
      d.position.y = Math.min(h, Math.min(heightAt(x - e, z), heightAt(x + e, z), heightAt(x, z - e), heightAt(x, z + e)) + 0.5 * d.scale.y);
      d.updateMatrix();
      spots.push(d.matrix.clone());
      n++;
    }
  };
  scatter(1000, 0, 0, size * 0.85, -8, 40);
  scatter(550, -230, -200, 260, 22, 140);
  // Три формы валуна: шум по радиусу и несколько мягко стёсанных граней, нормали гладкие
  const boulder = (seed) => {
    const k = rng(seed), v = new THREE.Vector3();
    const cuts = Array.from({ length: 5 }, () => [new THREE.Vector3(k() - 0.5, k() - 0.4, k() - 0.5).normalize(), 0.78 + k() * 0.25]);
    const a = k() * 6, lump = (f, b) => Math.sin(v.x * f + b) * Math.sin(v.y * f * 1.3 + b * 2) * Math.sin(v.z * f * 0.9 + b * 3);
    const raw = new THREE.IcosahedronGeometry(1, 2);
    raw.deleteAttribute('normal');
    raw.deleteAttribute('uv');
    const geo = mergeVertices(raw), pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      v.multiplyScalar(1 + lump(2.1, a) * 0.45 + lump(4.3, a + 1) * 0.22 + lump(8.7, a + 2) * 0.09);
      for (const [n, d] of cuts) v.addScaledVector(n, -Math.max(v.dot(n) - d, 0) * 0.85);
      v.multiplyScalar(1.3);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    geo.setAttribute('color', new THREE.Float32BufferAttribute(new Array(pos.count).fill([0.85, 0.81, 0.73]).flat(), 3));
    return geo;
  };
  const mat = rockMaterial({ boulder: true, moss: 0.7, fade: { focus: uFocus, range: RANGE } });
  [3, 8, 21].forEach((seed, v) => addCells(group, cells, spots.filter((_, i) => i % 3 === v), [[boulder(seed), mat]], RANGE, 400));
  const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
  for (const m of spots) {
    m.decompose(p, q, s);
    const radius = 0.6 * (s.x + s.z);
    if (radius > 1) obstacles.push({ x: p.x, z: p.z, r: radius, y0: p.y - 3, y1: p.y + 1.1 * s.y });
  }
}

export function createVegetation(scene) {
  const group = new THREE.Group(), cells = [], obstacles = [], r = rng(11);
  const grass = createGrass(scene, (x, z) => inPlace(x, z, 0.5));
  const trees = addTrees(group, treeSpots(r), obstacles);
  addRocks(group, cells, r, obstacles);
  scene.add(group);
  return {
    obstacles,
    update(dt, focus) {
      uTime.value += dt;
      uFocus.value.copy(focus);
      grass.update(dt, focus);
      trees(dt, focus);
      for (const c of cells) {
        const visible = near(c, focus, c.range);
        for (const m of c.meshes) m.visible = visible;
      }
    },
  };
}
