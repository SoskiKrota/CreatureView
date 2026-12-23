import * as THREE from 'three';
import { tumble, normalAt } from '../tumble.js';
import { createPerch, foldWings, measureDrop } from '../perch.js';

// Настройки полёта
const CRUISE = 14, THROTTLE = 6, BOOST = 28;  // скорости: крейсер, прибавка W/S, рывок
const MIN_SPEED = 8, MAX_SPEED = 40;          // ниже минимума не падает — срыва нет
const DRAG = 0.5, BOOST_ACCEL = 1.5;          // возврат к целевой скорости (1/с)
const GRAVITY = 14;                           // набор тратит скорость, снижение даёт
const GRIP = 3.5;                             // инерция: как быстро вектор скорости идёт за носом
const MAX_BANK = 0.9, BANK_RATE = 3.5, TURN_RATE = 1.6; // крен и поворот от крена
const PITCH_RATE = 1.2, PITCH_UP = 0.9, PITCH_DOWN = 1.2, LEVEL = 0.9; // LEVEL — самовыравнивание
const MOUSE_BANK = 0.008, MOUSE_PITCH = 0.002, MOUSE_RETURN = 3;
const LIFT = 9;                               // Space/C — вертикаль
const CLEARANCE = 1.5, CUSHION = 6, FLARE = 2.2, FLARE_PITCH = 0.35, LOOKAHEAD = 0.6;
const CEILING = 120, CEILING_SOFT = 20;
const EDGE = 0.6, EDGE_MARGIN = 100;          // граница = world.size * EDGE, разворот за EDGE_MARGIN до неё
const FLAP_GLIDE = 0.15, FLAP_NORMAL = 1, FLAP_HARD = 1.9;
const HARD_HIT = 5, STALL = 6, SIT = 0.5;     // без инстинктов: порог удара, скорость срыва, высота сидя
let sitting = false, sink = 0;

let yaw = 0, pitch = 0, roll = 0, speed = CRUISE, stick = 0, fresh = true;
const vel = new THREE.Vector3();
const forward = new THREE.Vector3();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const { clamp, lerp } = THREE.MathUtils;
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const floorAt = (world, x, z) => Math.max(world.heightAt(x, z), world.waterLevel) + SIT;
const hit = (state, normal, { scene, world }) => {
  const water = world.heightAt(state.pos.x, state.pos.z) < world.waterLevel;
  tumble.start(state, vel, normal, { scene, world, floor: (x, z) => floorAt(world, x, z), kind: 'feather', size: 0.18, shake: 0.5 });
  if (water) tumble.burst(scene, state.pos, 'splash', 60, 0.18);
};
const perch = createPerch({ kinds: ['tree', 'stone', 'ground'], range: 12, touch: CLEARANCE + 0.7, speed: 2.5, run: 4.5, roam: true });
let lean = 0; // остаток поворота корпуса: сглаживает смену позы при посадке и взлёте
const UPRIGHT = 0.7; // рад, насколько приподнят корпус сидя
const mA = new THREE.Matrix4(), mB = new THREE.Matrix4(), vert = new THREE.Vector3(), X = new THREE.Vector3(1, 0, 0);
let foot = 0;

// Крылья сложены, корпус приподнят; хвост не уходит под опору
function fold(state) {
  const { object } = state, model = object.children[0];
  if (!posed) { model.rotation.set(0, 0, 0); model.position.set(0, 0, 0); foot = measureDrop(object); posed = true; lean = UPRIGHT; }
  foldWings(object, true);
  const keep = model.quaternion.clone();
  model.quaternion.identity();
  object.updateWorldMatrix(true, true);
  object.traverse((mesh) => {
    if (!mesh.isMesh || mesh.geometry.userData.upright) return;
    mesh.geometry.userData.upright = true;
    mA.copy(object.matrixWorld).invert().multiply(mesh.matrixWorld);
    mB.copy(mA).invert();
    const p = mesh.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      vert.fromBufferAttribute(p, i).applyMatrix4(mA).applyAxisAngle(X, -UPRIGHT);
      vert.y = Math.max(vert.y, -foot);
      vert.applyMatrix4(mB);
      p.setXYZ(i, vert.x, vert.y, vert.z);
    }
    p.needsUpdate = true;
    mesh.geometry.computeBoundingSphere();
  });
  model.quaternion.copy(keep);
}
const animQ = new THREE.Quaternion(), animE = new THREE.Euler();
let time = 0, posed = false, step = 0;
let dodge = 0, urge = 0, scan = 0;

// Несколько раз в секунду смотрит вперёд: камни, кроны и склоны. Возвращает, куда отвернуть
function lookAhead(pos, world) {
  const reach = Math.max(20, speed * 2.5), end = new THREE.Vector3(), probe = new THREE.Vector3();
  const free = (turn) => {
    end.set(Math.sin(yaw + turn), 0, Math.cos(yaw + turn)).multiplyScalar(reach).add(pos);
    let k = world.freeFraction(pos, end, 1.5);
    for (let i = 1; i <= 10 && i / 10 < k; i++) {
      probe.lerpVectors(pos, end, i / 10);
      if (world.heightAt(probe.x, probe.z) > pos.y - 1) k = (i - 1) / 10;
    }
    return k;
  };
  const ahead = free(0);
  if (ahead >= 1) { urge = 0; return; }
  let best = ahead, turn = dodge || 1;
  for (const a of [0.5, -0.5, 1, -1, 1.7, -1.7]) {
    const k = free(dodge < 0 ? -a : a); // держимся выбранной стороны, чтобы не рыскать
    if (k > best + 0.05) { best = k; turn = dodge < 0 ? -a : a; }
    if (best >= 1) break;
  }
  dodge = Math.sign(turn);
  urge = clamp(1.6 * (1 - ahead), 0.4, 1);
}

// Повадки на опоре: шаг с кивками, чистка перьев, питьё
function pose(state, dt) {
  const { info } = perch, model = state.object.children[0];
  time += dt;
  state.animSpeed = info.settled ? 0 : 1.6;
  if (!model) return;
  if (!info.settled) { model.quaternion.copy(info.tilt); return; }
  fold(state);
  model.quaternion.copy(info.tilt);
  model.position.set(0, 0, 0);
  let x = 0, y = 0, z = 0;
  lean *= Math.exp(-10 * dt);
  if (info.moving) { // фаза шага — по пройденному пути, бегом — вприпрыжку
    step += dt * state.speed * 4;
    const hop = clamp(state.speed - 2.5, 0, 2) / 2, k = clamp(state.speed / 2.5, 0, 1);
    x = Math.sin(step * 2) * 0.1 * k; z = Math.sin(step) * 0.08 * k;
    model.position.y = Math.abs(Math.sin(step)) * lerp(0.06, 0.25, hop) * k;
  }
  else if (info.water && info.still > 1) x = Math.max(0, Math.sin(time * 2.2)) * 0.8;
  else if (info.still > 2.5 && info.still % 7 < 2.5) { x = 0.3; y = Math.sin(time * 13) * 0.3; z = 0.35; }
  model.quaternion.multiply(animQ.setFromEuler(animE.set(x + lean, y, z)));
}
function unpose(state) {
  if (!posed) return;
  posed = false;
  lean = -UPRIGHT;
  foldWings(state.object, false);
  state.object.children[0].rotation.set(0, 0, 0);
  state.object.children[0].position.set(0, 0, 0);
}
function takeOff(state) {
  unpose(state);
  sitting = false; speed = MIN_SPEED; pitch = 0.35; roll = 0; sink = 0;
  vel.set(Math.sin(yaw) * 2, 4, Math.cos(yaw) * 2); // дальше разгоняет инерция полёта
  state.pos.y += 0.6;
}

export default {
  name: 'bird',
  model: '/models/Parrot.glb',
  scale: 0.035,
  spawn: [-20, 16, -45],
  camera: { distance: 9, height: 2.8, fov: 62, lag: 0.15 },
  look: { focusRange: 60, bokeh: 2, bloom: 0.6, fogColor: 0xaecbe0, fogNear: 120, fogFar: 750, exposure: 0.55 },

  init(ctx) { yaw = 0.7; pitch = 0; roll = 0; speed = CRUISE; stick = 0; fresh = true; sitting = false; sink = 0; posed = false; lean = 0; dodge = urge = scan = 0; perch.dispose(ctx.scene); },

  bump(state, normal, ctx) {
    if (perch.active) return;
    if (tumble.active) tumble.deflect(normal);
    else if (!ctx.settings.instincts && !sitting && -vel.dot(normal) > HARD_HIT) hit(state, normal, ctx);
  },

  update(state, input, dt, ctx) {
    const { pos } = state, { world } = ctx, wild = !ctx.settings.instincts;
    if (tumble.active) {
      if (tumble.update(state, dt)) {
        yaw = euler.setFromQuaternion(state.quat).y; pitch = 0; roll = 0; stick = 0; speed = MIN_SPEED; sink = 0;
        if (world.heightAt(pos.x, pos.z) < world.waterLevel) takeOff(state); // из воды взлетает сам
        else if (pos.y - floorAt(world, pos.x, pos.z) < 1) sitting = true;
        else vel.set(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
      }
      return;
    }
    const perched = perch.update(state, input, dt, ctx);
    if (perched === 'held') { sitting = false; pose(state, dt); return; }
    if (perched === 'left') { unpose(state); yaw = perch.yaw; takeOff(state); }
    if (sitting) { // мягко опустилась без инстинктов: на суше дальше ведёт perch, из воды взлетает
      sitting = false;
      if (world.heightAt(pos.x, pos.z) > world.waterLevel) { state.quat.setFromEuler(euler.set(0, yaw, 0)); perch.request(); return; }
      takeOff(state);
    }
    if (lean && state.object.children[0]) {
      lean = Math.abs(lean) < 0.005 ? 0 : lean * Math.exp(-10 * dt);
      state.object.children[0].rotation.x = lean;
    }
    if (fresh) { vel.set(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(speed); fresh = false; }

    // Разворот у края мира: чем ближе, тем сильнее автопилот перебивает ввод
    const limit = world.size * EDGE;
    const edge = clamp((Math.max(Math.abs(pos.x), Math.abs(pos.z)) - limit + EDGE_MARGIN) / EDGE_MARGIN, 0, 1);
    const home = Math.atan2(-pos.x, -pos.z) - yaw;
    const homeDiff = Math.atan2(Math.sin(home), Math.cos(home));
    const away = Math.abs(homeDiff) > 0.6 ? Math.min(1, edge * 2) : 0;

    // Крен → поворот
    stick = clamp(stick * Math.exp(-MOUSE_RETURN * dt) + input.mouseX * MOUSE_BANK, -1, 1);
    const wanted = clamp(input.turn + stick, -1, 1) * MAX_BANK;
    roll += (lerp(wanted, -clamp(homeDiff * 2, -1, 1) * MAX_BANK, away) - roll) * damp(BANK_RATE, dt);
    yaw -= roll * TURN_RATE * dt;

    // Отворот от препятствий: только с инстинктами, ввод игрока и снижение на посадку сильнее
    const steering = Math.abs(input.turn) > 0.1 || Math.abs(stick) > 0.1 || input.up < -0.3 || input.pitch < -0.3;
    if (wild || steering) urge = dodge = 0;
    else if (dt && (scan -= dt) <= 0) { scan = 0.2; lookAhead(pos, world); }
    if (urge) {
      roll += (-dodge * MAX_BANK - roll) * damp(BANK_RATE * urge, dt);
      if (urge > 0.7 && pitch < 0.3) pitch += (0.3 - pitch) * damp(2, dt); // заодно набирает высоту
    }

    // Тангаж
    pitch = clamp(pitch + input.pitch * PITCH_RATE * dt - input.mouseY * MOUSE_PITCH, -PITCH_DOWN, PITCH_UP);
    if (!input.pitch && !wild) pitch *= Math.exp(-LEVEL * dt);
    if (pos.y > CEILING - CEILING_SOFT && pitch > 0) pitch *= Math.exp(-3 * dt);

    // Энергия
    const target = input.boost ? BOOST : CRUISE + input.forward * THROTTLE;
    speed += (target - speed) * damp(input.boost ? BOOST_ACCEL : DRAG, dt);
    speed = clamp(speed - GRAVITY * Math.sin(pitch) * dt, wild ? 0 : MIN_SPEED, MAX_SPEED);
    // Срыв: медленная птица клюёт носом и проваливается
    if (wild && speed < STALL) { sink += GRAVITY * dt; pitch = Math.max(-PITCH_DOWN, pitch - 1.5 * dt); }
    else sink *= Math.exp(-2 * dt);

    // Инерция
    forward.set(0, 0, 1).applyEuler(euler.set(-pitch, yaw, 0)).multiplyScalar(speed);
    forward.y += input.up * LIFT - sink;
    vel.lerp(forward, damp(GRIP, dt));

    // Мягкая подушка над землёй и водой (с заглядыванием вперёд)
    const here = world.heightAt(pos.x, pos.z);
    const ahead = world.heightAt(pos.x + vel.x * LOOKAHEAD, pos.z + vel.z * LOOKAHEAD);
    const gap = pos.y - Math.max(here, ahead, world.waterLevel) - CLEARANCE;
    const near = wild ? 0 : clamp(1 - gap / CUSHION, 0, 1.5);
    if (near > 0 && pitch < near * FLARE_PITCH) pitch += (near * FLARE_PITCH - pitch) * damp(6 * near, dt);
    const minVy = gap > 0 ? -gap * FLARE : -gap * FLARE * 2; // спуск гаснет, в низине выталкивает вверх
    if (!wild && vel.y < minVy) vel.y = gap > 0 ? minVy : lerp(vel.y, minVy, damp(8, dt));
    if (vel.y > 0 && pos.y > CEILING - CEILING_SOFT) vel.y = Math.min(vel.y, (CEILING - pos.y) * 0.5);

    pos.addScaledVector(vel, dt);
    pos.x = clamp(pos.x, -limit, limit);
    pos.z = clamp(pos.z, -limit, limit);
    if (wild && dt && pos.y <= floorAt(world, pos.x, pos.z)) {
      const normal = normalAt(world, pos.x, pos.z), into = -vel.dot(normal);
      if (into > 0) {
        pos.y = floorAt(world, pos.x, pos.z);
        if (into > HARD_HIT) hit(state, normal, ctx);
        else {
          sitting = true;
          if (world.heightAt(pos.x, pos.z) < world.waterLevel) tumble.burst(ctx.scene, pos, 'splash', 40, 0.18);
        }
        state.speed = speed = 0; sink = 0;
        return;
      }
    }
    pos.y = clamp(pos.y, Math.max(world.heightAt(pos.x, pos.z), world.waterLevel) + 0.5, CEILING); // страховка

    // Взмахи: часто при наборе и рывке, планирование в покое и пике
    let flap = FLAP_GLIDE;
    if (input.forward > 0 || speed < CRUISE - 2) flap = FLAP_NORMAL;
    if (input.boost || input.up > 0 || pitch > 0.2) flap = FLAP_HARD;
    if (pitch < -0.3 && !input.boost) flap = FLAP_GLIDE;
    state.animSpeed = lerp(state.animSpeed, flap, damp(5, dt));

    state.speed = speed;
    state.quat.setFromEuler(euler.set(-pitch, yaw, roll));
  },

  dispose({ scene }) { perch.dispose(scene); posed = false; },
};
