// Подводный мир: коралловый сад в бухте и лес ламинарии в озере.
import * as THREE from 'three';
import { place } from '../places.js';
import { rng } from '../living-shapes.js';
import { branchCoral, fanCoral, brainCoral, tubeCoral, anemone, boulder, ruins, kelp, driftwood } from '../reef-shapes.js';

const uTime = { value: 0 }, uDay = { value: 1 };
const groups = []; // { group, x, z, far }
// щели рифа для осьминога: точка между камнями и куда из неё выглядывать
export const dens = [];

// Течение в вершинном шейдере: amp — метры на единицу высоты фигуры
function current(params, amp, detail = 0) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide, ...params });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vObj = position;
vec3 org = instanceMatrix[3].xyz;
mat3 rot = mat3(instanceMatrix);
float hgt = max(position.y, 0.0);
float ph = uTime * 0.9 + org.x * 0.21 + org.z * 0.17 - hgt * 2.5;
float fine = sin(uTime * 2.1 + position.x * 9.0 + position.z * 7.0 + org.x) * ${detail.toFixed(3)};
vec3 flow = vec3(sin(ph) + 0.35 + fine, 0.0, cos(ph * 0.73) * 0.7 + fine) * ${amp.toFixed(3)} * pow(hgt, 1.5);
// в локальные координаты экземпляра
transformed += vec3(dot(flow, rot[0]) / dot(rot[0], rot[0]), 0.0, dot(flow, rot[2]) / dot(rot[2], rot[2]));`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <color_fragment>', `#include <color_fragment>
float g1 = sin(vObj.x * 37.0 + sin(vObj.y * 29.0)) * sin(vObj.z * 41.0 + sin(vObj.y * 23.0));
diffuseColor.rgb *= 0.88 + 0.22 * g1;
diffuseColor.rgb *= 0.65 + 0.45 * clamp(vObj.y * 1.4, 0.0, 1.0);`);
  };
  m.customProgramCacheKey = () => `current-${amp}-${detail}`;
  return m;
}

function instanced(geo, mat, list, colors) {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const d = new THREE.Object3D(), c = new THREE.Color();
  list.forEach((it, i) => {
    d.position.set(it.x, it.y, it.z);
    d.rotation.set(it.rx ?? 0, it.ry ?? 0, it.rz ?? 0);
    d.scale.set(it.sx ?? it.s, it.sy ?? it.s, it.sz ?? it.s);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
    if (colors) mesh.setColorAt(i, c.set(colors[i % colors.length]));
  });
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function addPlace(ctx, id, far) {
  const p = place(id);
  const group = new THREE.Group();
  group.name = 'living:' + id;
  group.position.set(p.x, 0, p.z);
  ctx.scene.add(group);
  groups.push({ group, x: p.x, z: p.z, far });
  const ground = (x, z) => ctx.world.heightAt(p.x + x, p.z + z);
  const collide = (list) => ctx.world.addObstacles?.(list.map((o) => ({ ...o, x: o.x + p.x, z: o.z + p.z })));
  return { group, ground, collide, p };
}

// Столбы света: мягкие конусы от поверхности, видны только из-под воды
function shafts(list) {
  const geo = new THREE.CylinderGeometry(0.35, 1, 1, 14, 1, true);
  geo.translate(0, -0.5, 0);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime, uDay },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float uTime; varying float vY, vFace, vPh, vDist;
void main() {
  vec3 p = position;
  vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
  vPh = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z;
  w.x += sin(uTime * 0.3 + vPh) * -p.y * 2.0;
  vec3 n = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * vec3(normal.x, 0.0, normal.z));
  vY = -p.y;
  vFace = abs(dot(n, normalize(vec3(cameraPosition.x - w.x, 0.0, cameraPosition.z - w.z))));
  vDist = distance(cameraPosition, w.xyz);
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
    fragmentShader: `uniform float uTime, uDay; varying float vY, vFace, vPh, vDist;
void main() {
  float a = pow(vFace, 2.5) * (1.0 - vY) * smoothstep(0.0, 0.08, vY) * (0.6 + 0.4 * sin(uTime * 0.8 + vPh * 3.0));
  a *= 0.34 * uDay * exp(-vDist * 0.02) * smoothstep(1.0, 6.0, vDist);
  gl_FragColor = vec4(0.45, 0.85, 0.75, a);
  #include <colorspace_fragment>
}`,
  });
  const mesh = instanced(geo, mat, list);
  mesh.userData.underOnly = true;
  return mesh;
}

function buildReef(ctx) {
  const { group, ground, collide, p } = addPlace(ctx, 'reef', 130);
  const rand = rng(33);
  const spot = (min, max) => {
    const a = rand() * 6.283, r = min + Math.sqrt(rand()) * (max - min);
    return { x: Math.cos(a) * r, z: Math.sin(a) * r };
  };
  // бугры рифа: камни, на них и вокруг кораллы
  const mounds = [];
  for (let i = 0; i < 26; i++) {
    const q = i < 4 ? spot(6, 12) : spot(9, p.r * 0.7);
    mounds.push({ ...q, s: 1.3 + rand() * 1.9 });
  }
  const rocks = [], obstacles = [];
  for (const m of mounds) {
    const y = ground(m.x, m.z);
    if (y > -2) continue;
    rocks.push({ x: m.x, y: y + m.s * 0.1, z: m.z, s: m.s, sy: m.s * 0.7, ry: rand() * 6 });
    obstacles.push({ x: m.x, z: m.z, r: m.s * 0.9, y0: y - 1, y1: y + m.s * 0.7 });
    // щель для осьминога: два камня домиком
    if (rocks.length % 4 === 0) {
      for (const side of [-1, 1]) {
        dens.push({ x: p.x + m.x + side * m.s * 1.08, z: p.z + m.z + m.s * 0.45, yaw: 0 });
        const x = m.x + side * m.s * 1.55, z = m.z + m.s * 0.4;
        rocks.push({ x, y: ground(x, z) + 0.3, z, s: m.s * 0.65, sy: m.s * 0.85, rz: side * 0.5 });
      }
    }
  }
  const scatter = (n, size, sizeVar) => {
    const list = [];
    for (let tries = 0; list.length < n && tries < n * 6; tries++) {
      const onMound = rand() < 0.65;
      let x, z, lift = 0;
      if (onMound) {
        const m = rocks[Math.floor(rand() * rocks.length)];
        const a = rand() * 6.283, r = rand() * m.s * 1.25;
        x = m.x + Math.cos(a) * r; z = m.z + Math.sin(a) * r;
        lift = Math.max(0, m.sy * (1 - (r / m.s) ** 2) * 0.85);
      } else ({ x, z } = spot(3, p.r * 0.85));
      const y = ground(x, z), s = size + rand() * sizeVar;
      if (y + lift + s * 1.3 > -0.6 || Math.hypot(x, z) < 5) continue;
      list.push({ x, y: y + lift - 0.08, z, s, ry: rand() * 6.283 });
    }
    return list;
  };
  const stone = new THREE.MeshStandardMaterial({ color: 0x6d6a5c, roughness: 0.95 });
  stone.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (instanceMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <color_fragment>', `#include <color_fragment>
float a = sin(vW.x * 2.3 + sin(vW.z * 3.1)) * sin(vW.y * 2.9 + sin(vW.x * 1.7)) * sin(vW.z * 2.1);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.1, 0.11), smoothstep(0.3, 0.8, a) * 0.6);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.17, 0.08), smoothstep(0.2, 0.8, -a) * 0.6);
diffuseColor.rgb *= 0.92 + 0.12 * sin(vW.x * 17.0) * sin(vW.z * 19.0) * sin(vW.y * 13.0);`);
  };
  const rockGeo = boulder(2);
  group.add(
    instanced(rockGeo, stone, rocks),
    instanced(branchCoral(), current({}, 0.04), scatter(75, 1.1, 1.6), ['#d9603f', '#e0a04a', '#b8506e', '#d8c58a', '#7f66b0']),
    instanced(fanCoral(), current({}, 0.14), scatter(45, 1.3, 1.7), ['#a2375f', '#c2482f', '#6d3f8f', '#d08a2e']),
    instanced(brainCoral(), current({}, 0), scatter(40, 0.7, 1.5), ['#8d9a52', '#b39059', '#5d8f7c']),
    instanced(tubeCoral(), current({}, 0.035), scatter(55, 0.9, 1.4), ['#d6a12f', '#9b4fa0', '#3f8fa8', '#d9735a']),
    instanced(anemone(), current({ roughness: 0.6 }, 0.22, 0.6), scatter(50, 0.7, 1.0), ['#d65c86', '#7fc4a0', '#e8a36a', '#a77fd0']),
  );
  const marble = new THREE.Mesh(ruins(ground), new THREE.MeshStandardMaterial({ color: 0xb4ac90, roughness: 0.9, side: THREE.DoubleSide }));
  marble.receiveShadow = true;
  group.add(marble);
  obstacles.push({ x: 0, z: 0, r: 1, y0: ground(0, 0) - 1, y1: ground(0, 0) + 3.3 });
  obstacles.push({ x: 2.8, z: 1.2, r: 0.9, y0: ground(2.8, 1.2) - 1, y1: ground(2.8, 1.2) + 1.3 });
  obstacles.push({ x: 4.6, z: -0.4, r: 0.8, y0: ground(4.6, -0.4) - 1, y1: ground(4.6, -0.4) + 1.3 });

  const beams = [];
  for (let i = 0; i < 14; i++) {
    const q = spot(0, p.r * 0.6);
    beams.push({ ...q, y: 0, s: 0.8 + rand() * 1.4, sy: Math.max(2, -ground(q.x, q.z)), rz: 0.18 });
  }
  group.add(shafts(beams));
  collide(obstacles);
}

function buildKelp(ctx) {
  const { group, ground, collide, p } = addPlace(ctx, 'kelp', 150);
  const rand = rng(57), stalks = [], obstacles = [], rocks = [];
  // стебли растут куртинами, между ними проходы
  for (let c = 0; c < 34; c++) {
    const a = rand() * 6.283, r = Math.sqrt(rand()) * p.r;
    const cx = Math.cos(a) * r, cz = Math.sin(a) * r;
    for (let i = 0; i < 6; i++) {
      const x = cx + (rand() - 0.5) * 5, z = cz + (rand() - 0.5) * 5, y = ground(x, z);
      if (y > -3) continue;
      const len = (-y - 0.4) * (0.62 + rand() * 0.38);
      stalks.push({ x, y: y - 0.2, z, sx: 0.8 + rand() * 0.6, sy: len, sz: 0.8 + rand() * 0.6, ry: rand() * 6.283 });
      if (i === 0) obstacles.push({ x, z, r: 0.3, y0: y - 1, y1: y + len * 0.6 });
    }
  }
  // смещение растёт с высотой в долях длины: метры на всю длину стебля
  group.add(instanced(kelp(), current({ roughness: 0.55, emissive: 0x1a2204 }, 1.5, 0.12), stalks,
    ['#6f7d22', '#857a20', '#54701f', '#8a6a1c']));

  for (let i = 0; i < 90; i++) {
    const a = rand() * 6.283, r = Math.sqrt(rand()) * p.r * 1.1;
    const x = Math.cos(a) * r, z = Math.sin(a) * r, y = ground(x, z);
    if (y > -2) continue;
    const s = 0.3 + rand() ** 3 * 2.4;
    rocks.push({ x, y, z, s, sy: s * 0.6, ry: rand() * 6 });
    if (s > 1.2) obstacles.push({ x, z, r: s * 0.85, y0: y - 1, y1: y + s * 0.55 });
  }
  group.add(instanced(boulder(5), new THREE.MeshStandardMaterial({ color: 0x4d5143, roughness: 0.95 }), rocks));

  const logs = [];
  for (const [x, z, ry, rz] of [[-8, 4, 0.6, 0.05], [12, -9, 2.3, 0.2], [3, 17, 4.1, -0.12], [-20, -14, 1.2, 0.08]]) {
    logs.push({ x, y: ground(x, z) + 0.1, z, s: 1, ry, rz });
    for (let k = -3; k <= 3; k += 1.5) {
      const ox = x + Math.cos(ry) * k, oz = z - Math.sin(ry) * k;
      obstacles.push({ x: ox, z: oz, r: 0.45, y0: ground(ox, oz) - 1, y1: ground(ox, oz) + 0.8 });
    }
  }
  group.add(instanced(driftwood(), new THREE.MeshStandardMaterial({ color: 0x4a3b28, roughness: 0.95 }), logs));

  const beams = [];
  for (let i = 0; i < 18; i++) {
    const a = rand() * 6.283, r = Math.sqrt(rand()) * p.r * 0.9;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    beams.push({ x, y: 0, z, s: 0.7 + rand() * 1.8, sy: Math.max(3, -ground(x, z) * 0.9), rz: 0.2 });
  }
  group.add(shafts(beams));
  collide(obstacles);
}

export default {
  init(ctx) {
    buildReef(ctx);
    buildKelp(ctx);
  },
  update(dt, active, ctx) {
    if (!ctx.paused) uTime.value += dt;
    uDay.value = ctx.scene.userData.dayLight ?? 1;
  },
  view(dt, active, ctx) {
    const c = ctx.camera.position;
    for (const g of groups) {
      g.group.visible = Math.hypot(c.x - g.x, c.z - g.z) < g.far;
      for (const m of g.group.children) if (m.userData.underOnly) m.visible = c.y < 0;
    }
  },
};
