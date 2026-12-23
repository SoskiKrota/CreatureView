import * as THREE from 'three';

// Падение без инстинктов: кувырок, отскок по склону, частицы, тряска камеры, отряхивание
const N = 240, SHAKE_OFF = 0.4;
const COLORS = { dust: [0xb59a6a, 0x8f7a55], feather: [0xe0402a, 0xffc22a, 0x2f9e44], splash: [0xffffff, 0xbfe6ff] };
const FALL = { dust: 3, feather: 1.2, splash: 9 };
const n = new THREE.Vector3(), q = new THREE.Quaternion(), color = new THREE.Color(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
const vel = new THREE.Vector3(), axis = new THREE.Vector3(), offset = new THREE.Vector3();
let t = 0, spin = 0, yaw = 0, grounded = false, opts = null, points = null, next = 0, amp = 0;
const life = new Float32Array(N), pv = new Float32Array(N * 3), drag = new Float32Array(N);

export function normalAt(world, x, z) {
  if (world.heightAt(x, z) < world.waterLevel) return n.set(0, 1, 0);
  const e = 0.7, h = (a, b) => world.heightAt(a, b);
  return n.set(h(x - e, z) - h(x + e, z), 2 * e, h(x, z - e) - h(x, z + e)).normalize();
}

function burst(scene, pos, kind, count, size) {
  if (!points) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3).fill(-1000), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    points = new THREE.Points(geo, new THREE.PointsMaterial({ vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false }));
    points.frustumCulled = false;
    scene.add(points);
  }
  points.material.size = size;
  const p = points.geometry.attributes.position, c = points.geometry.attributes.color, v = size * 14;
  for (let k = 0; k < count; k++) {
    const i = next++ % N;
    p.setXYZ(i, pos.x, pos.y, pos.z);
    color.setHex(COLORS[kind][k % COLORS[kind].length]);
    c.setXYZ(i, color.r, color.g, color.b);
    pv.set([(Math.random() - 0.5) * v, Math.random() * v * 0.8, (Math.random() - 0.5) * v], i * 3);
    drag[i] = FALL[kind];
    life[i] = 0.6 + Math.random() * (kind === 'feather' ? 1.6 : 0.6);
  }
  c.needsUpdate = true;
}

export const tumble = {
  get active() { return t > 0; },
  get vel() { return vel; },
  burst,

  // o: { scene, floor(x, z), world, kind, size, shake, gravity, circle, water, time }
  start(state, velocity, normal, o) {
    opts = { gravity: 13, ...o };
    const into = velocity.dot(normal);
    vel.copy(velocity);
    if (into < 0) vel.addScaledVector(normal, -1.45 * into);
    vel.multiplyScalar(0.45);
    if (!opts.water) vel.y = Math.max(vel.y, Math.min(5, -into * 0.3));
    t = (opts.time ?? 1.2 + Math.random() * 0.6) + SHAKE_OFF;
    spin = 7 + Math.random() * 4;
    axis.set(Math.random() - 0.5, Math.random() * 0.4, Math.random() - 0.5).normalize();
    yaw = euler.setFromQuaternion(state.quat).y;
    grounded = false;
    amp = opts.shake;
    burst(opts.scene, state.pos, opts.kind, 50, opts.size);
    if (opts.kind === 'feather') burst(opts.scene, state.pos, opts.water ? 'splash' : 'dust', 40, opts.size);
  },

  // Удар о препятствие во время кувырка
  deflect(normal) {
    const into = vel.dot(normal);
    if (into < 0) vel.addScaledVector(normal, -1.4 * into);
  },

  // true — кувырок окончен
  update(state, dt) {
    const { pos } = state, { world, floor, gravity, circle, water } = opts;
    t -= dt;
    if (t > SHAKE_OFF || !grounded) {
      if (water) vel.multiplyScalar(Math.exp(-2.5 * dt));
      vel.y -= gravity * dt;
      if (circle) { const a = circle * dt, x = vel.x; vel.x = x * Math.cos(a) - vel.z * Math.sin(a); vel.z = x * Math.sin(a) + vel.z * Math.cos(a); }
      pos.addScaledVector(vel, dt);
      const f = floor(pos.x, pos.z);
      grounded = pos.y <= f + 0.05;
      if (pos.y < f) {
        pos.y = f;
        const nn = normalAt(world, pos.x, pos.z), into = vel.dot(nn);
        if (into < 0) vel.addScaledVector(nn, -1.4 * into).multiplyScalar(0.7);
      }
      state.quat.premultiply(q.setFromAxisAngle(axis, spin * dt));
      spin *= Math.exp(-dt);
    } else {
      vel.set(0, 0, 0);
      pos.y = Math.max(pos.y, floor(pos.x, pos.z));
      state.quat.setFromEuler(euler.set(0, yaw, Math.sin(t * 45) * 0.35 * Math.max(0, t / SHAKE_OFF)));
    }
    state.speed = 0;
    state.animSpeed = t > SHAKE_OFF ? 2.5 : 1.5;
    return t <= 0;
  },

  // Каждый кадр из main.js: частицы и смещение камеры
  frame(dt) {
    amp *= Math.exp(-6 * dt);
    offset.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(amp < 0.002 ? 0 : amp);
    if (points) {
      const p = points.geometry.attributes.position;
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        pv[i * 3 + 1] -= drag[i] * dt;
        if (life[i] <= 0) p.setY(i, -1000);
        else p.setXYZ(i, p.getX(i) + pv[i * 3] * dt, p.getY(i) + pv[i * 3 + 1] * dt, p.getZ(i) + pv[i * 3 + 2] * dt);
      }
      p.needsUpdate = true;
    }
    return offset;
  },

  reset(scene) {
    t = 0; amp = 0; life.fill(0);
    if (!points) return;
    scene.remove(points);
    points.geometry.dispose();
    points.material.dispose();
    points = null;
  },
};
