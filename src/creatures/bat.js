import * as THREE from 'three';
import { tumble, normalAt } from '../tumble.js';
import { keys } from '../input.js';
import { createEcho } from '../echo.js';
import { createPerch } from '../perch.js';

// Настройки полёта
const CRUISE = 7, THROTTLE = 3, BOOST = 13, GRIP = 7;
const TURN_RATE = 2.8, MOUSE_TURN = 0.0035, PITCH_RATE = 2.2, LIFT = 6;
const HOVER_MAX = 2.5;            // с, сколько можно висеть на месте
const CEILING = 80, EDGE = 0.6, SIT = 0.25, HARD_HIT = 4, CLEARANCE = 1;
const PING_EVERY = 2.5, CRY_COOLDOWN = 0.6;

let yaw, pitch, roll, speed, hover, sitting, phase, fold, time, pingT, cool, wantCry, keyWas;
let echo = null, body = null;
const perch = createPerch({ kinds: ['tree'], range: 10, drop: 0.2, touch: 1.3, hang: true, speed: 0 });
const vel = new THREE.Vector3(), forward = new THREE.Vector3();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const { clamp, lerp } = THREE.MathUtils;
const damp = (rate, dt) => 1 - Math.exp(-rate * dt);
const floorAt = (world, x, z) => Math.max(world.heightAt(x, z), world.waterLevel) + SIT;
const onClick = (e) => { if (e.button === 0 && e.target.tagName === 'CANVAS') wantCry = true; };

function hit(state, normal, { scene, world }) {
  const water = world.heightAt(state.pos.x, state.pos.z) < world.waterLevel;
  tumble.start(state, vel, normal, { scene, world, floor: (x, z) => floorAt(world, x, z), kind: 'dust', size: 0.1, shake: 0.3 });
  if (water) tumble.burst(scene, state.pos, 'splash', 40, 0.12);
}
function takeOff(state) {
  sitting = false; speed = 3; pitch = 0.3; hover = 0;
  vel.set(Math.sin(yaw) * 2, 4, Math.cos(yaw) * 2);
  state.pos.y += 0.4;
}

// ---------- тело ----------
const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
const PANELS = 4, N = 5, M = 6; // перепонка: панели и сетка (радиус x дуга)

// мохнатый эллипсоид: неровная поверхность + торчащие шерстинки
function furBall(radius, detail, sx, sy, sz, tufts, mat) {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    tmp.fromBufferAttribute(p, i);
    const n = Math.sin(tmp.x * 431 + tmp.y * 277 + tmp.z * 353);
    tmp.multiplyScalar(1 + n * 0.09);
    p.setXYZ(i, tmp.x * sx, tmp.y * sy, tmp.z * sz);
  }
  geo.computeVertexNormals();
  const hair = [], norm = [];
  for (let i = 0; i < tufts; i++) {
    const y = 1 - 2 * (i + 0.5) / tufts, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    const n = [Math.cos(a) * r, y, Math.sin(a) * r];
    const base = [n[0] * radius * sx, n[1] * radius * sy, n[2] * radius * sz];
    const w = radius * 0.13, len = radius * (0.3 + 0.15 * Math.sin(i * 7));
    hair.push(base[0] - w, base[1], base[2], base[0] + w, base[1], base[2],
      base[0] + n[0] * len, base[1] + n[1] * len, base[2] + n[2] * len - len);
    norm.push(...n, ...n, ...n);
  }
  const fur = new THREE.BufferGeometry();
  fur.setAttribute('position', new THREE.Float32BufferAttribute(hair, 3));
  fur.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.add(new THREE.Mesh(fur, mat));
  return mesh;
}

function createBody() {
  const root = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: 0x3b2a20, roughness: 1, side: THREE.DoubleSide });
  const skin = new THREE.MeshStandardMaterial({ color: 0x241712, roughness: 0.8 });
  const film = new THREE.MeshStandardMaterial({
    color: 0x2c1a15, emissive: 0x1a0805, roughness: 0.7, side: THREE.DoubleSide, transparent: true, opacity: 0.86,
  });
  const torso = furBall(0.11, 3, 0.85, 0.85, 1.5, 260, fur);
  const head = furBall(0.072, 2, 1, 0.95, 1.05, 90, fur);
  head.position.set(0, 0.035, 0.185);
  root.add(torso, head);

  const ear = new THREE.ConeGeometry(0.042, 0.13, 8, 3, true).translate(0, 0.065, 0).scale(1, 1, 0.35);
  const eye = new THREE.SphereGeometry(0.011, 6, 4);
  const black = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.15 });
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), skin);
  nose.position.set(0, -0.012, 0.07);
  nose.scale.set(1, 0.75, 1);
  head.add(nose);
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(ear, film);
    e.position.set(s * 0.04, 0.045, -0.005);
    e.rotation.set(-0.15, s * 0.35, -s * 0.4);
    const o = new THREE.Mesh(eye, black);
    o.position.set(s * 0.033, 0.018, 0.064);
    head.add(e, o);
  }

  const bone = new THREE.CylinderGeometry(0.5, 1, 1, 5, 1, true).translate(0, 0.5, 0);
  const wings = [-1, 1].map((side) => {
    const index = [];
    for (let k = 0; k < PANELS; k++) {
      for (let i = 0; i < N - 1; i++) {
        for (let j = 0; j < M - 1; j++) {
          const a = (k * N + i) * M + j, b = a + M;
          index.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PANELS * N * M * 3), 3));
    geo.setIndex(index);
    const skinMesh = new THREE.Mesh(geo, film);
    skinMesh.frustumCulled = false;
    const bones = Array.from({ length: 7 }, () => new THREE.Mesh(bone, skin));
    root.add(skinMesh, ...bones);
    // плечо, локоть, запястье, концы трёх пальцев, бедро, коготь
    const pts = Array.from({ length: 8 }, () => new THREE.Vector3());
    return { side, geo, bones, pts };
  });
  root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { root, wings };
}

function setBone(mesh, a, b, r) {
  tmp.subVectors(b, a);
  const len = tmp.length();
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(UP, tmp.divideScalar(len || 1));
  mesh.scale.set(r, len, r);
}

// open: 0 — крыло сложено, 1 — раскрыто; a — угол взмаха
function poseWings(a, f) {
  for (const { side, geo, bones, pts } of body.wings) {
    const [S, E, W, F1, F2, F3, H, C] = pts;
    const open = 1 - f;
    const seg = (out, from, angle, sweep, len) => out.set(
      from.x + side * Math.cos(angle) * Math.cos(sweep) * len,
      from.y + Math.sin(angle) * Math.cos(sweep) * len,
      from.z + Math.sin(sweep) * len);
    S.set(side * 0.07, 0.04, 0.07);
    H.set(side * 0.04, -0.02, -0.14);
    seg(E, S, a * 0.8, lerp(-1.2, -0.25, open), 0.17);
    seg(W, E, a, lerp(1.25, 0.35, open), 0.2);
    const tip = a * 1.25; // кисть запаздывает и гнётся сильнее
    seg(F1, W, tip, lerp(-1.35, -0.12, open), 0.33);
    seg(F2, W, tip * 0.95, lerp(-1.45, -0.75, open), 0.31);
    seg(F3, W, tip * 0.8, lerp(-1.55, -1.4, open), 0.27);
    seg(C, W, a + 0.2, 1.3, 0.04);

    const panels = [[W, F1, F2, 0.22], [W, F2, F3, 0.22], [W, F3, H, 0.16], [S, W, H, 0]];
    const p = geo.attributes.position;
    let v = 0;
    for (const [apex, from, to, scallop] of panels) {
      for (let i = 0; i < N; i++) {
        const u = i / (N - 1);
        for (let j = 0; j < M; j++) {
          const t = j / (M - 1);
          tmp2.lerpVectors(from, to, t).lerp(apex, Math.sin(Math.PI * t) * scallop);
          tmp.lerpVectors(apex, tmp2, u);
          p.setXYZ(v++, tmp.x, tmp.y, tmp.z);
        }
      }
    }
    p.needsUpdate = true;
    geo.computeVertexNormals();
    setBone(bones[0], S, E, 0.016);
    setBone(bones[1], E, W, 0.012);
    setBone(bones[2], W, F1, 0.007);
    setBone(bones[3], W, F2, 0.006);
    setBone(bones[4], W, F3, 0.006);
    setBone(bones[5], W, C, 0.006);
    setBone(bones[6], H, tmp2.set(side * 0.05, -0.05, -0.22), 0.008);
  }
}

function animate(dt, rate) {
  phase += dt * rate * Math.PI * 2 * 4;
  const hanging = perch.active && perch.info.settled;
  fold = lerp(fold, sitting || hanging || tumble.active ? 0.95 : 0, damp(8, dt));
  body.root.rotation.x = lerp(body.root.rotation.x, hanging ? Math.PI / 2 : 0, damp(6, dt)); // вниз головой
  // на подъёме крыло подбирается
  const up = Math.max(0, Math.cos(phase)) * 0.45 * (1 - fold);
  poseWings(sitting || hanging ? -0.9: Math.sin(phase) * 0.85 * (1 - fold) - fold * 0.5, fold + up);
  body.root.position.y = -Math.sin(phase) * 0.025 * (1 - fold);
}

export default {
  name: 'bat',
  model: null,
  scale: 1,
  radius: 0.25,
  spawn: [-20, 9, -45],
  camera: { distance: 2.6, height: 0.8, fov: 66, lag: 0.1, clearance: 0.5 },
  look: { focusRange: 60, bokeh: 1, bloom: 0.4, fogColor: 0x0a1222, fogNear: 60, fogFar: 450, exposure: 0.5 },

  init(ctx) {
    yaw = 0.7; pitch = roll = hover = phase = fold = time = cool = 0;
    speed = CRUISE; sitting = wantCry = keyWas = false; pingT = 0.6;
    vel.set(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
    body = createBody();
    echo = createEcho(ctx);
    perch.dispose(ctx.scene);
    addEventListener('mousedown', onClick);
  },

  bump(state, normal, ctx) {
    if (perch.active) return;
    if (tumble.active) tumble.deflect(normal);
    else if (!ctx.settings.instincts && !sitting && -vel.dot(normal) > HARD_HIT) hit(state, normal, ctx);
  },

  update(state, input, dt, ctx) {
    const { pos } = state, { world } = ctx, wild = !ctx.settings.instincts;
    if (body.root.parent !== state.object) state.object.add(body.root);
    time += dt;

    // Крик (ЛКМ или E) и слабый автоматический писк
    const key = keys.has('KeyE');
    if (key && !keyWas) wantCry = true;
    keyWas = key;
    cool -= dt; pingT -= dt;
    echo.update(dt, pos);
    if (wantCry && cool <= 0) { echo.ping(pos, 1, 140); cool = CRY_COOLDOWN; pingT = PING_EVERY; }
    else if (pingT <= 0) { echo.ping(pos, 0.3, 40); pingT = PING_EVERY; }
    wantCry = false;

    if (tumble.active) {
      animate(dt, 0.3);
      if (tumble.update(state, dt)) {
        yaw = euler.setFromQuaternion(state.quat).y; pitch = roll = hover = 0; speed = 3;
        if (world.heightAt(pos.x, pos.z) < world.waterLevel) takeOff(state);
        else if (pos.y - floorAt(world, pos.x, pos.z) < 1) sitting = true;
        else vel.set(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
      }
      return;
    }
    const perched = perch.update(state, input, dt, ctx);
    if (perched === 'held') {
      sitting = false; state.animSpeed = perch.info.settled ? 0 : 1.5;
      animate(dt, state.animSpeed);
      return;
    }
    if (perched === 'left') { // отпускает ветку и падает в полёт
      yaw = perch.yaw; pitch = -0.3; speed = 4; hover = 0;
      vel.set(Math.sin(yaw) * 3, -4, Math.cos(yaw) * 3);
    }
    if (sitting) {
      if (!wild || input.forward > 0 || input.up > 0) takeOff(state);
      else {
        yaw -= input.turn * TURN_RATE * dt + input.mouseX * MOUSE_TURN;
        pos.y = floorAt(world, pos.x, pos.z);
        state.speed = 0; state.animSpeed = 0;
        state.quat.setFromEuler(euler.set(0, yaw, 0));
        animate(dt, 0);
        return;
      }
    }

    const limit = world.size * EDGE;
    let turn = input.turn * TURN_RATE * dt + input.mouseX * MOUSE_TURN;
    if (Math.max(Math.abs(pos.x), Math.abs(pos.z)) > limit - 60) {
      const home = Math.atan2(-pos.x, -pos.z) - yaw;
      turn = -clamp(Math.atan2(Math.sin(home), Math.cos(home)), -1, 1) * TURN_RATE * dt;
    }
    yaw -= turn;
    roll += (clamp(input.turn + input.mouseX * 0.05, -1, 1) * 0.7 - roll) * damp(9, dt);
    pitch = clamp(pitch + input.pitch * PITCH_RATE * dt - input.mouseY * 0.0025, -1.1, 1);
    if (!input.pitch && !wild) pitch *= Math.exp(-1.5 * dt);

    // S — торможение до зависания, ненадолго
    let target = input.forward < 0 ? CRUISE * (1 + input.forward) : CRUISE + input.forward * THROTTLE;
    if (input.boost) target = BOOST;
    hover = speed < 1.5 ? hover + dt : Math.max(0, hover - dt * 2);
    const tired = hover > HOVER_MAX;
    if (tired && !input.boost) target = Math.max(target, 3);
    speed += (target - speed) * damp(2.5, dt);

    forward.set(0, 0, 1).applyEuler(euler.set(-pitch, yaw, 0)).multiplyScalar(speed);
    forward.y += input.up * LIFT - (tired && wild ? 3 : 0);
    // порхание: мелкие рывки в стороны и по высоте
    forward.x += Math.sin(time * 7.3) * Math.cos(yaw) * 0.6;
    forward.z -= Math.sin(time * 7.3) * Math.sin(yaw) * 0.6;
    forward.y += Math.sin(time * 9.1) * 0.5;
    vel.lerp(forward, damp(GRIP, dt));

    if (!wild) {
      const ground = Math.max(world.heightAt(pos.x, pos.z), world.heightAt(pos.x + vel.x * 0.5, pos.z + vel.z * 0.5), world.waterLevel);
      const gap = pos.y - ground - CLEARANCE;
      const minVy = -gap * (gap > 0 ? 2 : 4);
      if (vel.y < minVy) vel.y = lerp(vel.y, minVy, damp(10, dt));
    }
    if (pos.y > CEILING - 10) vel.y = Math.min(vel.y, (CEILING - pos.y) * 0.5);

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
          if (world.heightAt(pos.x, pos.z) < world.waterLevel) tumble.burst(ctx.scene, pos, 'splash', 30, 0.12);
        }
        state.speed = speed = 0;
        return;
      }
    }
    pos.y = clamp(pos.y, floorAt(world, pos.x, pos.z), CEILING);

    state.speed = speed;
    state.animSpeed = lerp(state.animSpeed, input.boost || input.up > 0 || speed < 2 ? 1.5 : 1, damp(5, dt));
    state.quat.setFromEuler(euler.set(-pitch, yaw, roll));
    animate(dt, state.animSpeed);
  },

  dispose({ scene }) {
    perch.dispose(scene);
    removeEventListener('mousedown', onClick);
    echo?.dispose();
    echo = null;
    body?.root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    body?.root.removeFromParent();
    body = null;
  },
};
