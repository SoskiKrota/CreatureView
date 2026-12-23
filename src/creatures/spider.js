// Паук: ходит по рельефу, стволам и камням, прыгает, качается на нити (ЛКМ/E), плетёт сети (F)
import * as THREE from 'three';
import { keys } from '../input.js';
import { createSpiderBody } from '../spider-body.js';
import { createSurface, createThread, createWebs } from '../web.js';
import { createPerch } from '../perch.js';

const WALK = 2, RUN = 4.5, TURN = 2.8, MOUSE_TURN = 0.0035;
const H = 0.16;                     // высота тела над поверхностью
const GRAVITY = 9.8, JUMP = 3.6;
const RANGE = 30, MIN_ROPE = 0.45, REEL = 4;
const STEP = 0.1, STEP_TIME = 0.09; // порог и длительность шага ноги
const EDGE = 0.6;

const { clamp } = THREE.MathUtils;
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const Y = new THREE.Vector3(0, 1, 0);
const v3 = () => new THREE.Vector3();
const n = v3(), fwd = v3(), vel = v3(), anchor = v3(), prevN = v3(), right = v3(), tmp = v3(), tmp2 = v3(), next = v3(), hit = v3(), shore = v3(), move = v3();
const bodyQ = new THREE.Quaternion(), inv = new THREE.Quaternion(), q = new THREE.Quaternion(), basis = new THREE.Matrix4();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');

let body = null, surface = null, thread = null, webs = null, reticle = null, canvas = null, feet = null;
let mode = 'walk', rope = 0, ropeGoal = 0, aimY = 0.35, viewYaw = 0, viewPitch = 0, fresh = true, cooldown = 0, missT = 0;
let wantShot = false, was = {};
let webSpots = [], ambush = 0;
const perch = createPerch({ kinds: ['tree'], range: 3, drop: H, touch: 0.45, any: true, speed: 0.6, extra: () => webSpots });

const onClick = (e) => { if (e.button === 0 && e.target === canvas) wantShot = true; };
const pressed = (code) => { const now = keys.has(code), edge = now && !was[code]; was[code] = now; return edge; };

// Проекция fwd на касательную плоскость к n
function flatten(fallback) {
  fwd.addScaledVector(n, -fwd.dot(n));
  if (fwd.lengthSq() < 1e-4) fwd.copy(fallback).addScaledVector(n, -fallback.dot(n));
  if (fwd.lengthSq() < 1e-4) fwd.set(1, 0, 0).addScaledVector(n, -n.x);
  fwd.normalize();
}

// Ставит паука на поверхность с нормалью n
function land() {
  mode = 'walk';
  flatten(tmp2.copy(Y).negate());
  vel.set(0, 0, 0);
}

function walk(pos, input, dt, world) {
  const speed = input.forward * (input.boost ? RUN : WALK);
  const steps = Math.max(1, Math.ceil(Math.abs(speed) * dt / 0.05));
  for (let i = 0; i < steps; i++) {
    next.copy(pos).addScaledVector(fwd, speed * dt / steps);
    for (let k = 0; k < 3; k++) {
      surface.normal(next, tmp);
      next.addScaledVector(tmp, -clamp(surface.dist(next) - H, -0.1, 0.1));
    }
    // в воду не заходим
    if (next.y < world.waterLevel + H * 0.8 && world.heightAt(next.x, next.z) < world.waterLevel) break;
    pos.copy(next);
    prevN.copy(n);
    surface.normal(pos, n);
    fwd.applyQuaternion(q.setFromUnitVectors(prevN, n)); // переносим курс вместе с поверхностью
    flatten(prevN);
  }
  // подтянуться к поверхности (после появления или сдвига столкновениями)
  const gap = surface.dist(pos) - H;
  if (gap > 0.5) { mode = 'air'; vel.set(0, 0, 0); } else pos.addScaledVector(n, -gap * damp(20, dt));
  return Math.abs(speed);
}

function shoot(pos, state, camera, world) {
  if (cooldown > 0) return;
  cooldown = 0.2;
  tmp.set(0, aimY, 0.5).unproject(camera).sub(camera.position).normalize();
  const start = camera.position.distanceTo(pos) * 0.9;
  if (!surface.raycast(camera.position, tmp, start, start + RANGE + 5, hit)
    || hit.distanceTo(pos) > RANGE || hit.y < world.waterLevel) {
    missT = 0.3; // мимо
    return;
  }
  anchor.copy(hit);
  rope = pos.distanceTo(anchor);
  ropeGoal = Math.max(MIN_ROPE + 0.3, rope * 0.8);
  if (mode === 'walk' || mode === 'swim') {
    vel.copy(fwd).multiplyScalar(state.speed);
    tmp2.subVectors(anchor, pos).normalize();
    vel.addScaledVector(n, 2).addScaledVector(tmp2, 3).y += 1.5;
    pos.addScaledVector(n, 0.05);
  }
  mode = 'swing';
}

// Свободный полёт и маятник на нити
function fly(pos, input, dt, world) {
  const steps = Math.max(1, Math.ceil(dt / 0.012)), h = dt / steps;
  for (let i = 0; i < steps; i++) {
    vel.y -= GRAVITY * h;
    if (mode === 'swing') {
      const old = rope;
      if (input.forward) { ropeGoal = 0; rope = Math.max(MIN_ROPE, Math.min(RANGE, rope - input.forward * REEL * h)); }
      else if (ropeGoal && rope > ropeGoal) rope = Math.max(ropeGoal, rope - REEL * h);
      // раскачка: A/D в стороны, Shift — по ходу движения
      right.crossVectors(fwd, Y).normalize();
      vel.addScaledVector(right, input.turn * 4 * h);
      if (input.boost && vel.lengthSq() < 144) vel.addScaledVector(tmp.copy(vel).normalize(), 4 * h);
      // укорачивание разгоняет (сохранение момента)
      if (rope < old && vel.lengthSq() < 144) vel.multiplyScalar(1 + (old / rope - 1) * 0.6);
    } else vel.addScaledVector(fwd, input.forward * 2 * h);
    vel.multiplyScalar(Math.exp(-0.12 * h));
    pos.addScaledVector(vel, h);

    if (mode === 'swing') {
      tmp.subVectors(pos, anchor);
      const d = tmp.length();
      if (d > rope) {
        tmp.divideScalar(d);
        // при удлинении или далёком старте подтягиваем плавно
        pos.addScaledVector(tmp, -Math.min(d - rope, 0.3));
        const out = vel.dot(tmp);
        if (out > 0) vel.addScaledVector(tmp, -out);
      }
      if (rope <= MIN_ROPE && pos.distanceTo(anchor) < MIN_ROPE + 0.25) { // долез до точки
        surface.normal(anchor, n);
        pos.copy(anchor).addScaledVector(n, H);
        land();
        return;
      }
    }

    const d = surface.dist(pos);
    if (d < H) {
      surface.normal(pos, tmp);
      const into = vel.dot(tmp);
      pos.addScaledVector(tmp, H - d);
      if (into < 0) vel.addScaledVector(tmp, -into);
      // свободный паук цепляется за всё, на нити — только за пол, когда почти остановился
      if (mode === 'air' ? into < 0 : tmp.y > 0.7 && vel.lengthSq() < 1) { n.copy(tmp); land(); return; }
      if (mode === 'swing') vel.multiplyScalar(Math.exp(-3 * h));
    }
    if (pos.y < world.waterLevel + 0.08 && world.heightAt(pos.x, pos.z) < world.waterLevel) {
      mode = 'swim';
      pos.y = world.waterLevel + 0.08;
      findShore(pos, world);
      return;
    }
  }
}

function findShore(pos, world) {
  for (let r = 1; r < 1200; r += r < 40 ? 1 : 8) for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2, x = pos.x + Math.cos(a) * r, z = pos.z + Math.sin(a) * r;
    if (world.heightAt(x, z) > world.waterLevel + 0.15) { shore.set(x, world.heightAt(x, z), z); return; }
  }
  shore.set(0, 0, 0);
}

// Гребёт к берегу сам
function swim(pos, state, dt, world) {
  n.copy(Y);
  fwd.set(shore.x - pos.x, 0, shore.z - pos.z).normalize();
  pos.addScaledVector(fwd, 2.5 * dt);
  pos.y = world.waterLevel + 0.08;
  if (world.heightAt(pos.x, pos.z) > world.waterLevel + 0.02) {
    pos.y = Math.max(pos.y, world.heightAt(pos.x, pos.z) + H);
    surface.normal(pos, n);
    land();
  }
  state.speed = 2.5;
}

function updateLegs(pos, speed, dt) {
  inv.copy(bodyQ).invert();
  const grounded = mode === 'walk';
  const busy = [false, false];
  body.legs.forEach((leg, i) => { if (feet[i].t < 1) busy[leg.group] = true; });
  body.legs.forEach((leg, i) => {
    const f = feet[i];
    tmp.copy(leg.rest);
    if (grounded) {
      tmp.y = -H;
      tmp.applyQuaternion(bodyQ).add(pos).addScaledVector(move, 0.07);
      for (let k = 0; k < 3; k++) {
        const d = surface.dist(tmp);
        if (Math.abs(d) < 0.005) break;
        tmp.addScaledVector(surface.normal(tmp, tmp2), -clamp(d, -0.2, 0.2));
      }
      const off = f.pos.distanceTo(tmp);
      if (off > 0.45) { f.pos.copy(tmp); f.t = 1; }
      else if (f.t >= 1 && off > STEP && !busy[1 - leg.group]) { f.from.copy(f.pos); f.t = 0; busy[leg.group] = true; }
      if (f.t < 1) {
        f.t = Math.min(1, f.t + dt / (STEP_TIME / Math.max(1, speed / WALK)));
        f.pos.lerpVectors(f.from, tmp, f.t).addScaledVector(n, Math.sin(f.t * Math.PI) * 0.07);
      }
      tmp.copy(f.pos).sub(pos).applyQuaternion(inv);
    } else {
      // в воздухе и на воде ноги поджаты и покачиваются
      const wave = Math.sin(performance.now() * 0.012 + i * 1.7) * (mode === 'swim' ? 0.05 : 0.015);
      tmp.multiplyScalar(mode === 'web' ? 1.15 : 0.82);
      tmp.y = mode === 'web' ? (perch.info.spot?.type === 'tree' ? -H : -0.02) : mode === 'swim' ? -0.07 : -0.11;
      tmp.z += wave;
      tmp2.copy(f.pos).sub(pos).applyQuaternion(inv);
      tmp.lerpVectors(tmp2, tmp, dt ? damp(14, dt) : 1);
      f.pos.copy(tmp).applyQuaternion(bodyQ).add(pos);
      f.t = 1;
    }
    body.solve(leg, tmp);
  });
}

export default {
  name: 'spider',
  model: null,
  scale: 1,
  radius: 0.1,
  speeds: [5, 12],
  spawn: [-6, 2, 8],
  camera: { distance: 1.7, height: 0.65, fov: 62, lag: 0.12, clearance: 0.2, lookAhead: 0.6 },
  look: { focusRange: 14, bokeh: 1.6, bloom: 0.55, fogColor: 0xbfd6dc, fogNear: 30, fogFar: 320, exposure: 0.52 },

  init(ctx) {
    const { scene, world, renderer } = ctx;
    canvas = renderer.domElement;
    body = createSpiderBody();
    surface = createSurface(world);
    thread = createThread(scene);
    webs = createWebs(scene, surface);
    mode = 'walk'; rope = 0; aimY = 0.35; cooldown = 0; missT = 0; viewPitch = 0; viewYaw = 0.7;
    fresh = true; wantShot = false;
    webSpots = []; ambush = 0; perch.dispose(scene);
    was = { KeyE: keys.has('KeyE'), KeyF: keys.has('KeyF'), Space: keys.has('Space') };
    n.set(0, 1, 0); fwd.set(Math.sin(viewYaw), 0, Math.cos(viewYaw)); vel.set(0, 0, 0); move.set(0, 0, 0);
    feet = body.legs.map(() => ({ pos: v3(), from: v3(), t: 1 }));
    reticle = document.createElement('div');
    reticle.style.cssText = 'position:fixed;left:50%;width:10px;height:10px;margin:-6px;border:1.5px solid #fff;border-radius:50%;box-shadow:0 0 3px #000;pointer-events:none';
    document.body.appendChild(reticle);
    addEventListener('mousedown', onClick);
  },

  update(state, input, dt, ctx) {
    const { pos } = state, { world, camera } = ctx;
    if (body.root.parent !== state.object) state.object.add(body.root);
    if (fresh) {
      fresh = false;
      pos.y = Math.max(world.heightAt(pos.x, pos.z), world.waterLevel) + H;
    }
    cooldown -= dt; missT -= dt;
    const limit = world.size * EDGE;
    next.copy(pos);

    // курс: A/D и мышь вокруг нормали; прицел — мышь по вертикали и стрелки
    const turn = (mode === 'swing' ? 0 : input.turn * TURN * dt) + input.mouseX * MOUSE_TURN;
    fwd.applyQuaternion(q.setFromAxisAngle(n, -turn));
    aimY = clamp(aimY - input.mouseY * 0.003 + input.pitch * 0.9 * dt, -0.6, 0.92);

    const e = pressed('KeyE'), f = pressed('KeyF'), jump = pressed('Space');
    const perched = mode !== 'swim' && mode !== 'swing' ? perch.update(state, input, dt, ctx, mode === 'air') : 'free';
    if (perched === 'left') { mode = 'air'; vel.set(0, 0, 0); }
    if (perched === 'held') {
      mode = 'web';
      const { info } = perch, web = info.spot;
      if (web.type === 'tree') { n.copy(web.normal); fwd.copy(info.fwd); }
      else if (info.settled) {
        // висит головой вниз; время от времени нить дрожит
        n.copy(web.face); fwd.copy(web.up).negate();
        ambush += dt;
        const buzz = ambush % 7 > 5.8;
        info.note = buzz ? 'нить дрожит — кто-то в сети!' : '';
        pos.copy(web.p).addScaledVector(n, 0.05);
        if (buzz) pos.addScaledVector(right.crossVectors(n, fwd), Math.sin(ambush * 60) * 0.012);
      }
    }
    if (dt && (wantShot || e)) shoot(pos, state, camera, world);
    wantShot = false;
    if (jump) {
      if (mode === 'walk') {
        vel.copy(n).multiplyScalar(JUMP).addScaledVector(fwd, input.forward * (input.boost ? RUN : WALK) + 1);
        vel.y += 1.5;
        pos.addScaledVector(n, 0.05);
        mode = 'air';
      } else if (mode === 'swing') { mode = 'air'; vel.y += 1; }
    }
    if (mode === 'walk' && keys.has('KeyC') && n.y < 0.5) { mode = 'air'; vel.copy(n); pos.addScaledVector(n, 0.1); }

    let speed = 0;
    if (mode !== 'swim' && pos.y < world.waterLevel && world.heightAt(pos.x, pos.z) < world.waterLevel) {
      mode = 'swim';
      findShore(pos, world);
    }
    if (dt && mode !== 'web') {
      if (mode === 'walk') speed = walk(pos, input, dt, world);
      else if (mode === 'swim') { swim(pos, state, dt, world); speed = 2.5; }
      else { fly(pos, input, dt, world); speed = vel.length(); }
    }
    if (f && mode !== 'swim' && mode !== 'web') {
      tmp.copy(pos).addScaledVector(n, 0.55);
      webs.add(tmp, n, right.crossVectors(fwd, n).normalize());
      webSpots.push({ type: 'web', p: tmp.clone(), up: n.clone(), face: fwd.clone().negate() });
    }
    pos.x = clamp(pos.x, -limit, limit);
    pos.z = clamp(pos.z, -limit, limit);
    if (dt) move.subVectors(pos, next).divideScalar(dt).clampLength(0, RUN);

    // ориентация тела: по поверхности, в полёте выравнивается, на нити — спиной к точке
    if (mode === 'air' || mode === 'swing') {
      if (mode === 'swing') tmp.subVectors(anchor, pos).normalize();
      else tmp.copy(Y);
      prevN.copy(n);
      n.lerp(tmp, damp(5, dt)).normalize();
      if (n.lengthSq() < 0.5) n.copy(Y);
      fwd.applyQuaternion(q.setFromUnitVectors(prevN, n));
      flatten(prevN);
    }
    right.crossVectors(n, fwd).normalize();
    q.setFromRotationMatrix(basis.makeBasis(right, n, fwd));
    if (dt) bodyQ.slerp(q, damp(18, dt));
    else bodyQ.copy(q);

    // state.quat ведёт камеру: на земле смотрит по курсу, на стволе — снаружи на ствол
    const wall = mode === 'walk' ? 1 : 0;
    const hx = fwd.x * Math.abs(n.y) - n.x * wall, hz = fwd.z * Math.abs(n.y) - n.z * wall;
    if (Math.hypot(hx, hz) > 0.2) {
      const goal = Math.atan2(hx, hz);
      viewYaw += Math.atan2(Math.sin(goal - viewYaw), Math.cos(goal - viewYaw)) * (dt ? damp(5, dt) : 1);
    }
    viewPitch += (clamp(fwd.y, -0.5, 0.5) * 0.5 - viewPitch) * damp(4, dt);
    state.quat.setFromEuler(euler.set(-viewPitch, viewYaw, 0));
    body.root.quaternion.copy(inv.copy(state.quat).invert()).multiply(bodyQ);
    state.speed = speed;
    state.animSpeed = 1;
    updateLegs(pos, speed, dt);

    if (mode === 'swing') {
      tmp.copy(pos).addScaledVector(tmp2.set(0, 0.03, -0.24).applyQuaternion(bodyQ), 1);
      const slack = Math.max(0, rope - pos.distanceTo(anchor));
      thread.set(anchor, tmp, Math.min(0.012 * rope + slack * 0.5, 1), camera, dt);
    } else thread.hide();
    reticle.style.top = `${(1 - aimY) * 50}%`;
    reticle.style.borderColor = missT > 0 ? '#ff6a5a' : '#fff';
  },

  dispose({ scene }) {
    perch.dispose(scene);
    removeEventListener('mousedown', onClick);
    reticle?.remove();
    body?.dispose();
    thread?.dispose();
    webs?.dispose();
    body = thread = webs = surface = reticle = null;
  },
};
