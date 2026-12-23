// Каменные чудеса: арка, столбы, парящие скалы, грот, кратер
import * as THREE from 'three';
import { place } from '../places.js';
import { Builder, arch, pillars, strata, fbm, hash } from '../rock-shapes.js';
import { cave, crater } from '../rock-hollows.js';
import { rockMaterial, leafMaterial, puffs, falls, hotWater, shaftMaterial, time, light, bobAt } from '../rock-material.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const NEAR = 430;
const sites = [], moving = [];

const mesh = (geo, mat, shadow = true) => {
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = m.receiveShadow = shadow;
  return m;
};
// far — силуэт (виден до конца тумана), near — мелочи
function site(scene, x, z, radius) {
  const far = new THREE.Group(), near = new THREE.Group();
  far.add(near);
  scene.add(far);
  sites.push({ x, z, radius, far, near });
  return { far, near };
}

function buildArch(world, scene) {
  const p = place('arch'), dir = { x: 0.9, z: -0.43 };
  // середина русла: центр мокрого участка на линии поперёк реки
  const wet = [];
  for (let s = -30; s <= 30; s += 2) if (world.heightAt(p.x + dir.x * s, p.z + dir.z * s) < -1.5) wet.push(s);
  const s = wet.length ? (wet[0] + Math.min(wet.at(-1), wet[0] + 30)) / 2 : 0;
  const c = { x: p.x + dir.x * s, z: p.z + dir.z * s };
  const a = arch(world, c, dir), g = site(scene, c.x, c.z, 60);
  g.far.add(mesh(a.rock, rockMaterial({ moss: 0.75 })));
  g.near.add(mesh(a.green, leafMaterial(), false));
  world.addObstacles(a.obstacles);
}

function buildPillars(world, scene) {
  const p = place('pillars'), h = (dx, dz) => world.heightAt(p.x + dx, p.z + dz);
  const sea = V(h(-30, 0) - h(30, 0), 0, h(0, -30) - h(0, 30)).normalize();
  if (!sea.lengthSq()) sea.set(1, 0, 0);
  const list = pillars(world, p, sea), geo = new THREE.CylinderGeometry(1, 1.03, 1, 6, 1);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(new Array(geo.attributes.position.count * 3).fill(1), 3));
  const inst = new THREE.InstancedMesh(geo, rockMaterial({ moss: 0.3 }), list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), color = new THREE.Color();
  list.forEach((c, i) => {
    m.compose(V(c.x, (c.top + c.base) / 2, c.z), q, V(c.r, c.top - c.base, c.r));
    inst.setMatrixAt(i, m);
    inst.setColorAt(i, color.setHex(c.top < 4 ? 0x3c3f3c : 0x66625e).multiplyScalar(c.shade));
  });
  inst.castShadow = inst.receiveShadow = true;
  inst.computeBoundingSphere();
  site(scene, p.x, p.z, 70).far.add(inst);
  world.addObstacles(list.map((c) => ({ x: c.x, z: c.z, r: c.r * 0.95, y0: c.base, y1: c.top })));
}

// ступени профиля парящей скалы [доля радиуса, доля глубины]: пары — грань уступа, между парами — низ
const LEDGES = [[1, 0], [0.97, -0.14], [0.74, -0.17], [0.8, -0.38], [0.54, -0.42], [0.58, -0.65], [0.36, -0.69], [0.32, -0.93], [0.14, -1], [0.02, -1.25]];
const ISLES = [[0, 0, 0, 19], [42, 12, -14, 12], [-38, 24, 9, 13], [8, 50, -6, 10], [-18, -46, 14, 11], [48, -36, 6, 8], [-55, -16, -12, 7]];
const TAU = Math.PI * 2, color = (c) => { const x = new THREE.Color(c); return () => x; };

function skyIsles(c, alt) {
  const rock = new Builder(), green = new Builder();
  const moss = [0x3d5427, 0x566b30, 0x4c4438].map((h) => new THREE.Color(h));
  const under = (p) => moss[Math.floor(fbm(p, 0.35) * 5.5) % 3];
  const isles = ISLES.map(([x, z, y, R], n) => {
    const s = { x: c.x + x, z: c.z + z, y: alt + y, R, phase: n * 1.9 + 0.1 };
    rock.bob = green.bob = s.phase;
    // центр ступени смещён, край изрезан и местами отколот
    const mid = (i) => { const l = i >> 1; return { x: s.x + (hash(n * 7 + l) - 0.5) * R * 0.14 * l, z: s.z + (hash(n * 13 + l) - 0.5) * R * 0.14 * l }; };
    const rad = (i, a) => {
      const l = i >> 1, chip = hash(Math.floor((((a % TAU) + TAU) % TAU) * 3.2) + l * 17 + n * 31) < 0.28 ? 0.82 : 1;
      return R * LEDGES[i][0] * chip * (0.68 + fbm(V(Math.cos(a) * 2.2 + n * 9, l * 1.3, Math.sin(a) * 2.2), 1) * 0.68);
    };
    const ring = (i, a) => {
      const m = mid(i), r = rad(i, a);
      const dy = i ? (fbm(V(Math.cos(a) * 3 + n, i, Math.sin(a) * 3), 1) - 0.5) * R * 0.16 : 0;
      return V(m.x + Math.cos(a) * r, s.y + LEDGES[i][1] * R * 1.15 + dy, m.z + Math.sin(a) * r);
    };
    const ground = (a, k) => V(s.x + Math.cos(a) * rad(0, a) * k, s.y + (1 - k) * 0.9, s.z + Math.sin(a) * rad(0, a) * k);
    rock.grid(36, 4, (u, v) => ground(u * TAU, v), color(0x67853a));
    for (let i = 0; i < LEDGES.length - 1; i++) rock.grid(36, 1, (u, v) => ring(i + v, u * TAU), i % 2 ? under : strata);
    // свисающие корни и лианы, моховые кочки, отколотые глыбы
    for (let k = 0; k < 16; k++) {
      const a = hash(k * 3 + n) * TAU, from = ring([1, 1, 3, 5][k % 4], a), len = 4 + hash(k + n) * R * 0.9;
      const root = Array.from({ length: 6 }, (_, j) => from.clone().add(V(
        Math.sin(j * 1.3 + k) * 0.6 + Math.cos(a) * Math.sqrt(j) * 0.7, -len * j / 5,
        Math.cos(j * 1.7 + k) * 0.6 + Math.sin(a) * Math.sqrt(j) * 0.7)));
      rock.horn(root, 0.35 + hash(k) * 0.3, color(0x5c4330), 4);
    }
    for (let k = 0; k < 18; k++) {
      const a = hash(k * 5 + n) * TAU;
      green.vine(ring(k % 3 ? 0 : 3, a), 3 + hash(k + 8) * 9, k + n, color(k % 2 ? 0x3f6b2a : 0x54802f));
    }
    for (let k = 0; k < 14; k++) green.blob(ring(2 + (k % 3) * 2, hash(k * 11 + n) * TAU), 1.6, 0.7, 1.6, color(0x46622a), 0.7, 0);
    for (let k = 0; k < 5; k++) {
      const a = hash(k + n * 3) * TAU, d = R * (0.45 + hash(k + 20) * 0.7), size = 0.5 + hash(n + k * 7) * R * 0.09;
      rock.blob(V(s.x + Math.cos(a) * d, s.y - R * (0.85 + hash(k + n) * 0.7), s.z + Math.sin(a) * d), size, size * 1.5, size, strata, 0.9, 1);
    }
    for (let k = 0; k < R * 16; k++) {
      const p = ground(hash(k + n * 71) * TAU, Math.sqrt(hash(k + n * 37 + 5)) * 0.97);
      green.tuft(p, 0.7 + hash(k) * 1.1, color([0x6f9436, 0x8aa344, 0x557d2e][k % 3]));
    }
    for (let k = 0; k < R * 0.8; k++) {
      const r = 0.8 + hash(k + n) * 1.5, p = ground(hash(k + 900 + n) * TAU, 0.35 + hash(k + 30) * 0.55);
      green.blob(p.add(V(0, r * 0.5, 0)), r, r * 0.8, r, color(k % 2 ? 0x3f6e2c : 0x55802f), 0.8, 1);
    }
    return { ...s, rad, mid };
  });
  return { rock: rock.build(), green: green.build(), isles };
}

// столкновения: цилиндр на каждую ступень; две верхние добирают неровный край кругами по кромке
function isleSolids(s) {
  const list = [], D = s.R * 1.15, angles = Array.from({ length: 24 }, (_, k) => (k / 24) * TAU);
  for (let l = 0; l < 4; l++) {
    const i = l * 2, radii = angles.map((a) => (s.rad(i, a) + s.rad(i + 1, a)) / 2);
    const y1 = s.y + (l ? LEDGES[i][1] * D : 0.6), y0 = s.y + LEDGES[i + 1][1] * D, m = s.mid(i);
    const core = l ? radii.reduce((x, y) => x + y) / 24 : Math.min(...radii);
    list.push({ x: m.x, z: m.z, r: core, y0, y1 });
    if (l < 2) angles.forEach((a, k) => {
      const r = s.R * 0.16, d = radii[k] - r;
      if (radii[k] > core + 0.5) list.push({ x: m.x + Math.cos(a) * d, z: m.z + Math.sin(a) * d, r, y0, y1 });
    });
  }
  list.push({ x: s.mid(8).x, z: s.mid(8).z, r: s.R * 0.2, y0: s.y - D * 1.2, y1: s.y - D * 0.93 });
  return list;
}

function buildSkyland(world, scene) {
  const p = place('skyland'), s = skyIsles(p, p.y ?? 85), g = site(scene, p.x, p.z, 90);
  g.far.add(mesh(s.rock, rockMaterial({ local: true, moss: 0.95 })));
  g.near.add(mesh(s.green, leafMaterial(), false));
  const mist = [], spray = [];
  const spill = [[0, 0.6], [2, 2.4], [1, 5.6]].map(([n, a]) => {
    const i = s.isles[n], nx = Math.cos(a), nz = Math.sin(a), r = i.rad(0, a) - 0.4;
    const f = { x: i.x + nx * r, z: i.z + nz * r, nx, nz, top: i.y + 0.5, phase: i.phase };
    for (let k = 0; k < 60; k++) mist.push(V(f.x + nx * 7 + (hash(k + n) - 0.5) * 22, hash(k * 3) * 4 - 1, f.z + nz * 7 + (hash(k + 50) - 0.5) * 22));
    for (let k = 0; k < 110; k++) {
      const v = hash(k * 7 + n), out = Math.sqrt(v) * 7, side = (hash(k + 90) - 0.5) * (3 + v * v * 20);
      spray.push(V(f.x + nx * out - nz * side, f.top * (1 - v * v * 0.35 - v * 0.65), f.z + nz * out + nx * side));
    }
    return f;
  });
  const water = falls(spill);
  water.frustumCulled = false;
  g.far.add(water);
  g.far.add(puffs(mist, { color: 0xe4f2f7, size: 11, rise: 11, speed: 0.12, opacity: 0.2, grow: 3.5 }));
  g.near.add(puffs(spray, { color: 0xffffff, size: 0.9, rise: -9, speed: 0.55, opacity: 0.5, grow: 0.8 }));
  for (const i of s.isles) {
    for (const o of isleSolids(i)) {
      moving.push({ o, y0: o.y0, y1: o.y1, phase: i.phase });
      world.addObstacles([o]);
    }
  }
}

// Ровная площадка под гротом: меняет и высоту для зверей (world.heightAt), и видимый рельеф.
// Переход кончается у r=28.5: дальше растут трава и деревья, посаженные по старому рельефу.
function level(world, real, p, floor, inner, outer) {
  const { smoothstep, lerp } = THREE.MathUtils;
  world.heightAt = (x, z) => {
    const d = Math.hypot(x - p.x, z - p.z);
    return d >= outer ? real(x, z) : lerp(floor, real(x, z), smoothstep(d, inner, outer));
  };
}

// сетку рельефа опускаем чуть ниже каменного пола, чтобы она не проступала сквозь него
function sinkTerrain(scene, real, height, p, reach) {
  const chunks = scene.children.find((o) => o.isGroup && o.children[0]?.isLOD);
  for (const lod of chunks?.children ?? []) {
    if (Math.hypot(lod.position.x - p.x, lod.position.z - p.z) > 150) continue;
    for (const { object } of lod.levels) {
      const pos = object.geometry.attributes.position, nor = object.geometry.attributes.normal;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + lod.position.x, z = pos.getZ(i) + lod.position.z, d = Math.hypot(x - p.x, z - p.z);
        if (d >= reach) continue;
        pos.setY(i, pos.getY(i) + height(x, z) - real(x, z) - (d < reach - 3 ? 0.6 : 0));
        const n = V(height(x - 1, z) - height(x + 1, z), 2, height(x, z - 1) - height(x, z + 1)).normalize();
        nor.setXYZ(i, n.x, n.y, n.z);
      }
      pos.needsUpdate = nor.needsUpdate = true;
      object.geometry.computeBoundingSphere();
    }
  }
}

function buildCave(world, scene) {
  const p = place('cave'), real = world.heightAt, floor = real(p.x, p.z), base = floor - 0.7, R = 24;
  level(world, real, p, base, R - 0.5, R + 4); // под стройку: склон у входов почти не меняется, сами входы те же
  const c = cave(world, p), g = site(scene, c.center.x, c.center.z, 40);
  level(world, real, p, floor, R + 1, R + 4.5);
  sinkTerrain(scene, real, world.heightAt, p, R + 4.5);
  // каменный пол без бугров: ровно на высоте, по которой ходят звери
  const pos = c.rock.attributes.position, nor = c.rock.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < base + 0.44 || y > base + 0.96 || Math.hypot(pos.getX(i) - p.x, pos.getZ(i) - p.z) > R + 1.1) continue;
    pos.setY(i, floor);
    nor.setXYZ(i, 0, 1, 0);
  }
  for (const k of c.crystals) k.pos.y += 0.7;
  g.far.add(mesh(c.rock, rockMaterial({ moss: 0.6, glow: true })));
  const gem = new THREE.OctahedronGeometry(1, 0).scale(0.22, 0.5, 0.22);
  const crystals = new THREE.InstancedMesh(gem, new THREE.MeshBasicMaterial({ toneMapped: false }), c.crystals.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), color = new THREE.Color();
  c.crystals.forEach((k, i) => {
    q.setFromUnitVectors(V(0, 1, 0), k.dir);
    m.compose(k.pos, q, V(k.len * 0.7, k.len, k.len * 0.7));
    crystals.setMatrixAt(i, m);
    crystals.setColorAt(i, color.copy(k.tint).multiplyScalar(0.7 + hash(i) * 0.5));
  });
  crystals.computeBoundingSphere();
  g.near.add(crystals);
  // столб света от пролома к полу
  const toward = V(c.center.x - c.roof.x, 0, c.center.z - c.roof.z).multiplyScalar(0.7).add(c.roof);
  const end = toward.setY(world.heightAt(toward.x, toward.z));
  const len = c.roof.distanceTo(end), beam = new THREE.CylinderGeometry(2.5, 6, len, 24, 1, true);
  const shaft = new THREE.Mesh(beam, shaftMaterial());
  shaft.position.lerpVectors(c.roof, end, 0.5);
  shaft.quaternion.setFromUnitVectors(V(0, 1, 0), c.roof.clone().sub(end).normalize());
  g.near.add(shaft);
  const drips = Array.from({ length: 45 }, (_, i) => {
    const a = hash(i) * Math.PI * 2, d = Math.sqrt(hash(i + 20)) * 14;
    return V(c.center.x + Math.cos(a) * d, c.center.y + c.H - 6, c.center.z + Math.sin(a) * d);
  });
  g.near.add(puffs(drips, { color: 0x9fe4ff, size: 0.18, rise: -c.H + 6, speed: 0.45, opacity: 0.9, grow: 0, self: 0.8 }));
  const motes = Array.from({ length: 60 }, (_, i) => V().lerpVectors(c.roof, end, hash(i + 7)).add(V(hash(i) * 6 - 3, -2, hash(i + 3) * 6 - 3)));
  g.near.add(puffs(motes, { color: 0xffe9b0, size: 0.12, rise: 4, speed: 0.04, opacity: 0.8, grow: 1.5 }));
  // у пролома цилиндры свода тоньше, чтобы пролёт был не уже видимого
  for (const o of c.obstacles) {
    if (Math.hypot(o.x - c.roof.x, o.z - c.roof.z) < 11 && o.y1 > c.roof.y - 9) o.r = 1.7;
  }
  world.addObstacles(c.obstacles);
}

function buildCrater(world, scene) {
  const p = place('crater'), c = crater(world, p), g = site(scene, p.x, p.z, 50);
  g.far.add(mesh(c.rock, rockMaterial({ moss: 0.15 })));
  const water = hotWater(c.R);
  water.position.set(p.x, c.level, p.z);
  g.far.add(water);
  const steam = Array.from({ length: 90 }, (_, i) => {
    const a = hash(i + 4) * Math.PI * 2, d = Math.sqrt(hash(i + 90)) * 20;
    return V(p.x + Math.cos(a) * d, c.level + 0.5, p.z + Math.sin(a) * d);
  });
  g.near.add(puffs(steam, { size: 5, rise: 18, speed: 0.07, opacity: 0.16, grow: 3 }));
  world.addObstacles(c.obstacles);
}

export default {
  init({ scene, world }) {
    for (const build of [buildArch, buildPillars, buildSkyland, buildCave, buildCrater]) build(world, scene);
  },
  update(dt, active, { scene }) {
    time.value += dt;
    light.value = Math.min(1, scene.userData.dayLight ?? 1);
    for (const m of moving) {
      const y = bobAt(m.phase);
      m.o.y0 = m.y0 + y; m.o.y1 = m.y1 + y;
    }
  },
  view(dt, active, { camera, scene }) {
    const fog = scene.fog?.far ?? 700;
    for (const s of sites) {
      const d = Math.hypot(camera.position.x - s.x, camera.position.z - s.z) - s.radius;
      s.far.visible = d < fog;
      s.near.visible = d < NEAR;
    }
  },
};
