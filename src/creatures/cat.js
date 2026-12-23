// Кот: шаг, бег (Shift), прыжок (Space), лазает когтями по стволам (C — спрыгнуть), F — ночное зрение
import * as THREE from 'three';
import { keys } from '../input.js';
import { createCatBody } from '../bodies/cat.js';
import { createSurface } from '../web.js';

const WALK = 1.8, RUN = 5, TURN = 2.8, MOUSE_TURN = 0.0035;
const H = 0.24;                       // высота тела над поверхностью
const GRAVITY = 9.8, JUMP = 4.2;
const STEP = 0.11, STEP_TIME = 0.14;  // порог и длительность шага лапы
const PAW = 0.025;                    // половина высоты лапы, чтобы не тонула в земле
const NIGHT = 'brightness(1.8) saturate(0.7)';

const { clamp } = THREE.MathUtils;
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const Y = new THREE.Vector3(0, 1, 0);
const v3 = () => new THREE.Vector3();
const n = v3(), fwd = v3(), vel = v3(), prevN = v3(), right = v3(), tmp = v3(), tmp2 = v3(), next = v3(), shore = v3(), move = v3();
const bodyQ = new THREE.Quaternion(), inv = new THREE.Quaternion(), q = new THREE.Quaternion(), basis = new THREE.Matrix4();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');

let body = null, surface = null, canvas = null, feet = null, oldFilter = '', night = false;
let mode = 'walk', viewYaw = 0, viewPitch = 0, fresh = true, time = 0, raise = 0.5;
let was = {};

const pressed = (code) => { const now = keys.has(code), edge = now && !was[code]; was[code] = now; return edge; };

// Проекция fwd на касательную плоскость к n
function flatten(fallback) {
  fwd.addScaledVector(n, -fwd.dot(n));
  if (fwd.lengthSq() < 1e-4) fwd.copy(fallback).addScaledVector(n, -fallback.dot(n));
  if (fwd.lengthSq() < 1e-4) fwd.set(1, 0, 0).addScaledVector(n, -n.x);
  fwd.normalize();
}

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
    // по мелководью можно, в глубину — нет
    if (next.y < world.waterLevel + H && world.heightAt(next.x, next.z) < world.waterLevel - 0.12) break;
    pos.copy(next);
    prevN.copy(n);
    surface.normal(pos, n);
    fwd.applyQuaternion(q.setFromUnitVectors(prevN, n));
    flatten(prevN);
  }
  const gap = surface.dist(pos) - H;
  if (gap > 0.5) { mode = 'air'; vel.set(0, 0, 0); } else pos.addScaledVector(n, -gap * damp(20, dt));
  return Math.abs(speed);
}

function findShore(pos, world) {
  for (let r = 1; r < 1200; r += r < 40 ? 1 : 8) for (let i = 0; i < 24; i++) {
    const a = i / 24 * Math.PI * 2, x = pos.x + Math.cos(a) * r, z = pos.z + Math.sin(a) * r;
    if (world.heightAt(x, z) > world.waterLevel + 0.15) { shore.set(x, world.heightAt(x, z), z); return; }
  }
  shore.set(0, 0, 0);
}

function startSwim(pos, world) {
  mode = 'swim';
  pos.y = world.waterLevel + 0.05;
  findShore(pos, world);
}

// Упал в воду — гребёт к берегу сам
function swim(pos, dt, world) {
  n.copy(Y);
  fwd.set(shore.x - pos.x, 0, shore.z - pos.z).normalize();
  pos.addScaledVector(fwd, 1.8 * dt);
  pos.y = world.waterLevel + 0.05;
  const ground = world.heightAt(pos.x, pos.z);
  if (ground > world.waterLevel - 0.05) {
    pos.y = ground + H;
    surface.normal(pos, n);
    land();
  }
}

function fly(pos, input, dt, world) {
  const steps = Math.max(1, Math.ceil(dt / 0.012)), h = dt / steps;
  for (let i = 0; i < steps; i++) {
    vel.y -= GRAVITY * h;
    vel.addScaledVector(fwd, input.forward * 2 * h);
    vel.multiplyScalar(Math.exp(-0.12 * h));
    pos.addScaledVector(vel, h);
    const d = surface.dist(pos);
    if (d < H) {
      surface.normal(pos, tmp);
      const into = vel.dot(tmp);
      pos.addScaledVector(tmp, H - d);
      if (into < 0) { n.copy(tmp); land(); return; } // когти цепляются и за ствол
    }
    if (pos.y < world.waterLevel && world.heightAt(pos.x, pos.z) < world.waterLevel - 0.12) { startSwim(pos, world); return; }
  }
}

// В падении переворачивается лапами вниз
function righten(dt) {
  const angle = n.angleTo(Y);
  if (angle < 0.001) return;
  tmp.crossVectors(n, Y);
  if (tmp.lengthSq() < 0.01) tmp.copy(fwd);
  q.setFromAxisAngle(tmp.normalize(), angle * damp(7, dt));
  n.applyQuaternion(q).normalize();
  fwd.applyQuaternion(q);
  flatten(Y);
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
      tmp.y = -H + PAW;
      tmp.applyQuaternion(bodyQ).add(pos).addScaledVector(move, 0.06);
      for (let k = 0; k < 3; k++) {
        const d = surface.dist(tmp) - PAW;
        if (Math.abs(d) < 0.005) break;
        tmp.addScaledVector(surface.normal(tmp, tmp2), -clamp(d, -0.2, 0.2));
      }
      const off = f.pos.distanceTo(tmp);
      if (off > 0.45) { f.pos.copy(tmp); f.t = 1; }
      else if (f.t >= 1 && off > (speed < 0.1 ? 0.04 : STEP) && !busy[1 - leg.group]) { f.from.copy(f.pos); f.t = 0; busy[leg.group] = true; }
      if (f.t < 1) {
        f.t = Math.min(1, f.t + dt / (STEP_TIME / Math.max(1, speed / WALK)));
        f.pos.lerpVectors(f.from, tmp, f.t).addScaledVector(n, Math.sin(f.t * Math.PI) * 0.06);
      }
      tmp.copy(f.pos).sub(pos).applyQuaternion(inv);
      tmp2.subVectors(tmp, leg.rest).clampLength(0, 0.2);
      tmp.addVectors(leg.rest, tmp2);
    } else {
      // в прыжке лапы вытянуты вперёд и назад, в воде гребут
      if (mode === 'swim') tmp.z += Math.sin(time * 9 + i * 1.7) * 0.08;
      else { tmp.z += leg.front ? 0.11 : -0.1; tmp.y = vel.y < 0 ? -0.2 : -0.13; }
      tmp2.copy(f.pos).sub(pos).applyQuaternion(inv);
      tmp.lerpVectors(tmp2, tmp, dt ? damp(14, dt) : 1);
      f.pos.copy(tmp).applyQuaternion(bodyQ).add(pos);
      f.t = 1;
    }
    body.solve(leg, tmp);
  });
}

function setNight(on) {
  night = on;
  canvas.style.filter = on ? NIGHT : oldFilter;
}

export default {
  name: 'cat',
  model: null,
  scale: 1,
  radius: 0.15,
  speeds: [5, 12],
  spawn: [-6, 2, 8],
  camera: { distance: 2.3, height: 0.8, fov: 62, lag: 0.12, clearance: 0.25, lookAhead: 0.6 },
  look: { focusRange: 14, bokeh: 1.6, bloom: 0.55, fogColor: 0xbfd6dc, fogNear: 30, fogFar: 320, exposure: 0.52 },

  init({ renderer, world }) {
    canvas = renderer.domElement;
    oldFilter = canvas.style.filter;
    night = false;
    body = createCatBody();
    surface = createSurface(world);
    mode = 'walk'; viewPitch = 0; viewYaw = 0.7; fresh = true; time = 0; raise = 0.5;
    was = { KeyF: keys.has('KeyF'), Space: keys.has('Space') };
    n.set(0, 1, 0); fwd.set(Math.sin(viewYaw), 0, Math.cos(viewYaw)); vel.set(0, 0, 0); move.set(0, 0, 0);
    feet = body.legs.map(() => ({ pos: v3(), from: v3(), t: 1 }));
  },

  update(state, input, dt, { world }) {
    const { pos } = state;
    if (body.root.parent !== state.object) state.object.add(body.root);
    if (fresh) {
      fresh = false;
      pos.y = Math.max(world.heightAt(pos.x, pos.z), world.waterLevel) + H;
    }
    time += dt;
    const limit = world.size * 0.6;
    next.copy(pos);
    fwd.applyQuaternion(q.setFromAxisAngle(n, -(input.turn * TURN * dt + input.mouseX * MOUSE_TURN)));

    if (pressed('KeyF')) setNight(!night);
    const jump = pressed('Space');
    if (jump && mode === 'walk') {
      vel.copy(n).multiplyScalar(JUMP).addScaledVector(fwd, input.forward * (input.boost ? RUN : WALK) + 0.6);
      vel.y += 0.8;
      pos.addScaledVector(n, 0.05);
      mode = 'air';
    }
    if (mode === 'walk' && keys.has('KeyC') && n.y < 0.5) { mode = 'air'; vel.copy(n); pos.addScaledVector(n, 0.1); }

    let speed = 0;
    if (mode !== 'swim' && pos.y < world.waterLevel && world.heightAt(pos.x, pos.z) < world.waterLevel - 0.12) startSwim(pos, world);
    if (dt) {
      if (mode === 'walk') speed = walk(pos, input, dt, world);
      else if (mode === 'swim') { swim(pos, dt, world); speed = 1.8; }
      else { fly(pos, input, dt, world); speed = vel.length(); }
    }
    pos.x = clamp(pos.x, -limit, limit);
    pos.z = clamp(pos.z, -limit, limit);
    if (dt) move.subVectors(pos, next).divideScalar(dt).clampLength(0, RUN);
    if (dt && mode === 'air') righten(dt);

    right.crossVectors(n, fwd).normalize();
    q.setFromRotationMatrix(basis.makeBasis(right, n, fwd));
    if (dt) bodyQ.slerp(q, damp(18, dt));
    else bodyQ.copy(q);

    // камера: на земле — по курсу, на стволе — снаружи на ствол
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
    // хвост: трубой на шагу, вытянут на бегу
    raise += ((speed > 3 ? 0.1 : speed > 0.1 ? 0.9 : 0.4) - raise) * damp(4, dt);
    body.wag(time, raise);
    body.head.rotation.x = speed > 3 ? 0.12 : Math.sin(time * 0.7) * 0.04;
  },

  dispose() {
    if (canvas) setNight(false);
    body?.dispose();
    body = surface = canvas = null;
  },
};
