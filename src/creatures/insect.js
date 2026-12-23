import * as THREE from 'three';
import { tumble, normalAt } from '../tumble.js';
import { createPerch, foldWings } from '../perch.js';

// Настройки бабочки
const SPEED = 2.5, RUSH = 7, RUSH_TIME = 0.25, RUSH_PAUSE = 0.8; // крейсер W/S, рывок Shift, его длительность и пауза
const TURN = 2.2, MOUSE_TURN = 0.0035;           // поворот: A/D (рад/с), мышь (рад/пиксель)
const VERT = 2.2, MIN_ALT = 0.1, MAX_ALT = 12;   // высота над max(рельеф, вода)
const EDGE = 0.6;                                // граница мира = world.size * EDGE, как у птицы
const RADIUS = 8, WRAP = 2 * RADIUS, RECENTER = 4; // макромир: окно, период, порог пересборки
const GRASS = 1500, FLOWERS = 80, DEW = 150;
const HEAD_COLORS = [0xffe066, 0xff8fb1, 0xffffff, 0xc7a2ff];

const { clamp, lerp } = THREE.MathUtils;
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const hash = (i, salt) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };
// Смещение до ближайшего образа координаты u (период WRAP) относительно центра c
const wrapOff = (u, c) => { const d = u - c; return d - WRAP * Math.round(d / WRAP); };

const HARD_HIT = 3, SIT = 0.04;                 // без инстинктов: порог удара, высота сидя
let sitting = false, height = null;              // высота полёта без инстинктов (абсолютная)
const v3 = new THREE.Vector3();
const floorAt = (world, x, z) => Math.max(world.heightAt(x, z), world.waterLevel) + SIT;
function hit(state, normal, { scene, world }) {
  const water = world.heightAt(state.pos.x, state.pos.z) < world.waterLevel;
  tumble.start(state, v3, normal, {
    scene, world, floor: (x, z) => floorAt(world, x, z), kind: water ? 'splash' : 'dust',
    size: 0.025, shake: 0.04, gravity: 3, circle: 9, time: 0.9,
  });
}

let W = null, root = null, meadow = null, D = null, fresh = true;
let yaw = 0, alt = 0.6, phase = 0, roll = 0, tilt = 0, rushT = 0, pauseT = 0, prevBoost = false;
const center = new THREE.Vector2();
const vel = new THREE.Vector3(), fwd = new THREE.Vector3(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
const up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3();
const q = new THREE.Quaternion(), mat = new THREE.Matrix4(), col = new THREE.Color();

// Данные экземпляров: u, v (базовая позиция в периоде), поворот, высота, ширина
function makeData(n, salt, hs = 1) {
  const d = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) {
    const o = i * 5;
    d[o] = hash(i, salt) * WRAP;
    d[o + 1] = hash(i, salt + 1) * WRAP;
    d[o + 2] = hash(i, salt + 2) * Math.PI * 2;
    d[o + 3] = (0.4 + 0.8 * hash(i, salt + 3)) * hs;
    d[o + 4] = 0.8 + 0.6 * hash(i, salt + 4);
  }
  return d;
}

function makeMeadow() {
  const g = new THREE.Group();
  const mk = (geo, mt, n) => { const m = new THREE.InstancedMesh(geo, mt, n); m.frustumCulled = false; g.add(m); return m; };
  const blade = new THREE.PlaneGeometry(0.05, 1, 1, 6).translate(0, 0.5, 0);
  const bp = blade.attributes.position;
  for (let i = 0; i < bp.count; i++) { const y = bp.getY(i); bp.setX(i, bp.getX(i) * (1 - y) + 0.12 * y * y); } // сужение к острию и изгиб
  const m = {
    grass: mk(blade, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide }), GRASS),
    stems: mk(new THREE.CylinderGeometry(0.008, 0.008, 1, 4).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0x3f7a2a, roughness: 0.9 }), FLOWERS),
    heads: mk(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }), FLOWERS),
    dew: mk(new THREE.SphereGeometry(0.012, 6, 4), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05 }), DEW),
  };
  for (let i = 0; i < GRASS; i++) m.grass.setColorAt(i, col.setHSL(0.22 + 0.06 * hash(i, 50), 0.5, 0.25 + 0.2 * hash(i, 51)));
  for (let i = 0; i < FLOWERS; i++) m.heads.setColorAt(i, col.setHex(HEAD_COLORS[i % 4]));
  return { group: g, m };
}

// Пересборка матриц: позиции стоят на рельефе, под водой экземпляр скрыт (масштаб 0)
function rebuild() {
  const cx = center.x, cz = center.y;
  const put = (mesh, n, data, fn) => {
    for (let i = 0; i < n; i++) {
      const o = i * 5;
      const x = cx + wrapOff(data[o], cx), z = cz + wrapOff(data[o + 1], cz);
      const g = W.heightAt(x, z), wet = g < W.waterLevel;
      const [lift, sy, sxz] = fn(data, o);
      p.set(x, g + lift, z);
      s.set(wet ? 0 : sxz, wet ? 0 : sy, wet ? 0 : sxz);
      q.setFromAxisAngle(up, data[o + 2]);
      mesh.setMatrixAt(i, mat.compose(p, q, s));
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  put(meadow.grass, GRASS, D.grass, (d, o) => [0, d[o + 3], d[o + 4]]);
  put(meadow.stems, FLOWERS, D.flowers, (d, o) => [0, d[o + 3], 1]);
  put(meadow.heads, FLOWERS, D.flowers, (d, o) => [d[o + 3], 1, 1]);   // головка на верхушке стебля
  put(meadow.dew, DEW, D.dew, (d, o) => [0.02, 1, d[o + 4]]);
}

// Цветы своего луга как места посадки
function flowerSpots(pos, world) {
  const out = [];
  for (let i = 0; D && i < FLOWERS; i++) {
    const o = i * 5, x = center.x + wrapOff(D.flowers[o], center.x), z = center.y + wrapOff(D.flowers[o + 1], center.y);
    if (Math.abs(x - pos.x) > 3 || Math.abs(z - pos.z) > 3) continue;
    const g = world.heightAt(x, z);
    if (g >= world.waterLevel) out.push({ type: 'flower', radius: 0.04, p: new THREE.Vector3(x, g + D.flowers[o + 3] + 0.06, z) });
  }
  return out;
}
const perch = createPerch({ kinds: ['tree', 'stone', 'ground'], extra: flowerSpots, range: 3, touch: 0.18, any: true, speed: 0.05 });
const animQ = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0);
let posed = false, sip = 0;

function pose(state, dt) {
  const { info } = perch, model = state.object.children[0];
  sip += dt;
  state.animSpeed = info.settled ? 0 : 1.6;
  if (!model) return;
  posed = true;
  model.quaternion.copy(info.tilt);
  if (!info.settled) return;
  foldWings(state.object, true, 'raise');
  const nod = info.moving ? Math.sin(sip * 14) * 0.05 : info.spot.type === 'flower' ? Math.max(0, Math.sin(sip * 3)) * 0.35 : 0; // пьёт нектар
  model.quaternion.multiply(animQ.setFromAxisAngle(X, nod));
}
function unpose(state) {
  if (!posed) return;
  posed = false;
  foldWings(state.object, false);
  state.object.children[0].rotation.set(0, 0, 0);
}

export default {
  name: 'insect',
  model: '/models/butterfly.glb',
  clip: 'Flying',
  scale: 0.033,
  spawn: [-4, 1, 4],
  camera: { distance: 0.9, height: 0.25, fov: 60, lag: 0.1, clearance: 0.12, lookAhead: 0.3 },
  look: { focusRange: 1.5, bokeh: 5, bloom: 0.8, fogColor: 0xbfd6dc, fogNear: 2, fogFar: 22, exposure: 0.55 },

  init({ scene, world }) {
    W = world;
    fresh = true;
    posed = false; perch.dispose(scene);
    yaw = 0; alt = 0.6; phase = 0; roll = 0; tilt = 0; rushT = 0; pauseT = 0; prevBoost = false;
    vel.set(0, 0, 0); v3.set(0, 0, 0); sitting = false; height = null;
    center.set(1e9, 1e9); // заставит пересобрать макромир на первом update
    D = { grass: makeData(GRASS, 1), flowers: makeData(FLOWERS, 20, 0.7), dew: makeData(DEW, 40) };
    const made = makeMeadow();
    root = made.group; meadow = made.m;
    scene.add(root);
  },

  bump(state, normal, ctx) {
    if (perch.active) return;
    if (tumble.active) tumble.deflect(normal);
    else if (!ctx.settings.instincts && !sitting && -v3.dot(normal) > HARD_HIT) hit(state, normal, ctx);
  },

  update(state, input, dt, ctx) {
    const { pos } = state, { world } = ctx, wild = !ctx.settings.instincts;
    if (tumble.active) {
      if (tumble.update(state, dt)) {
        yaw = euler.setFromQuaternion(state.quat).y; vel.set(0, 0, 0); roll = tilt = 0;
        height = pos.y; alt = clamp(pos.y - floorAt(world, pos.x, pos.z), MIN_ALT, MAX_ALT);
        sitting = pos.y - floorAt(world, pos.x, pos.z) < 0.15;
      }
      return;
    }
    if (sitting) {
      if (!wild || input.forward > 0 || input.up > 0) {
        sitting = false; alt = 0.5; height = floorAt(world, pos.x, pos.z) + alt;
      } else {
        yaw -= input.turn * TURN * dt + input.mouseX * MOUSE_TURN;
        pos.y = floorAt(world, pos.x, pos.z);
        state.speed = 0; state.animSpeed = 0.2;
        state.quat.setFromEuler(euler.set(0, yaw, 0));
        return;
      }
    }
    if (fresh) {
      // Появление на лугу над сушей
      fresh = false;
      for (let k = 0; k < 40 && W.heightAt(pos.x, pos.z) < W.waterLevel + 0.3; k++) pos.x += 3;
      pos.y = W.heightAt(pos.x, pos.z) + 0.6;
    }
    const limit = world.size * EDGE;
    const perched = perch.update(state, input, dt, ctx);
    if (perched === 'held') { vel.set(0, 0, 0); pose(state, dt); return; }
    if (perched === 'left') {
      unpose(state);
      yaw = perch.yaw;
      pos.y += 0.15;
      alt = clamp(pos.y - Math.max(world.heightAt(pos.x, pos.z), world.waterLevel), MIN_ALT, MAX_ALT);
      height = pos.y;
    }

    // Поворот: A/D и мышь
    yaw -= input.turn * TURN * dt + input.mouseX * MOUSE_TURN;

    // Рывок по Shift: 0.25 с, затем пауза 0.8 с
    rushT -= dt; pauseT -= dt;
    if (input.boost && !prevBoost && pauseT <= 0) { rushT = RUSH_TIME; pauseT = RUSH_TIME + RUSH_PAUSE; }
    prevBoost = input.boost;

    // Горизонталь: W/S; без ввода скорость гаснет — зависание
    fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    const rushing = rushT > 0;
    const want = rushing ? RUSH : input.forward * SPEED;
    const k = damp(rushing ? 25 : 3.5, dt);
    vel.x += (fwd.x * want - vel.x) * k;
    vel.z += (fwd.z * want - vel.z) * k;

    // Высота: Space/C и стрелки
    alt = clamp(alt + (input.up + input.pitch) * VERT * dt, MIN_ALT, MAX_ALT);
    pos.x = clamp(pos.x + vel.x * dt, -limit, limit);
    pos.z = clamp(pos.z + vel.z * dt, -limit, limit);
    const base = Math.max(world.heightAt(pos.x, pos.z), world.waterLevel);
    phase += dt * 3;
    v3.set(vel.x, (input.up + input.pitch) * VERT, vel.z);    if (!wild) { pos.y = base + alt + Math.sin(phase) * 0.03; height = null; } // лёгкое покачивание
    else {
      // без инстинктов высота не следует за рельефом
      height = Math.min((height ?? base + alt) + v3.y * dt, base + MAX_ALT);
      const floor = base + SIT;
      if (dt && height <= floor) {
        height = pos.y = floor;
        const normal = normalAt(world, pos.x, pos.z), into = -v3.dot(normal);
        if (into > HARD_HIT) hit(state, normal, ctx);
        else if (into > 0) sitting = true;
        if (tumble.active || sitting) { state.speed = 0; return; }
      }
      pos.y = height + Math.sin(phase) * 0.01;
      alt = clamp(height - base, MIN_ALT, MAX_ALT);
    }

    // Наклон и крен при повороте и движении
    roll += (-input.turn * 0.4 - roll) * damp(4, dt);
    tilt += (-input.forward * 0.25 - tilt) * damp(3, dt);
    state.quat.setFromEuler(euler.set(tilt, yaw, roll));

    state.speed = Math.hypot(vel.x, vel.z);
    state.animSpeed = lerp(state.animSpeed, rushing ? 3 : 1.5 + state.speed * 0.3, damp(4, dt));

    // Макромир: пересборка, когда бабочка ушла от центра больше чем на RECENTER
    if (Math.hypot(pos.x - center.x, pos.z - center.y) > RECENTER) {
      center.set(pos.x, pos.z);
      rebuild();
    }
  },

  dispose({ scene }) {
    perch.dispose(scene);
    posed = false;
    if (!root) return;
    scene.remove(root);
    root.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      o.geometry?.dispose();
      o.material?.dispose();
    });
    root = null; meadow = null; D = null;
    fresh = true;
  },
};
