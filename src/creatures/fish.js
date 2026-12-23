import * as THREE from 'three';
import { tumble, normalAt } from '../tumble.js';
import { flop } from '../flop.js';
import { createPerch } from '../perch.js';

const { clamp } = THREE.MathUtils;
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const dir = new THREE.Vector3(), vel = new THREE.Vector3();
const UNDER = { color: 0x14606a, near: 2, far: 60 };
const LOOK = { focusRange: 45, bokeh: 2.5, bloom: 0.7, fogColor: 0xaecbe0, fogNear: 120, fogFar: 750, exposure: 0.55 };
const SPECKS = 700, BUBBLES = 120, BOX = 30;
let yaw, pitch, roll, yawVel, airborne, next, root, specks, bubbles, life, uTime;
const HARD_HIT = 6, UP = new THREE.Vector3(0, 1, 0); // без инстинктов: порог удара
let beached = false;
let weedSpots = [], peck = 0;
let want, heave, pitchRate, mouseYaw, bend, lastYaw, phase, freq, amp, bones;
const { damp, euclideanModulo } = THREE.MathUtils;
const SPINE = [['Spine1', 0.35], ['Spine2', 0.6], ['Spine3', 0.85], ['Tail', 1.1], ['Face', -0.18]];
const AXIS = new THREE.Vector3(), q = new THREE.Quaternion();

// Ось поворота кости задаётся в осях тела, чтобы не зависеть от локальных осей модели
function findBones(object) {
  object.updateWorldMatrix(false, true);
  const body = object.getWorldQuaternion(new THREE.Quaternion());
  return [...SPINE, ['Bone', 0], ['Bone001', 0]].map(([name, k], i) => {
    const bone = object.getObjectByName(name);
    if (!bone) return null;
    const inv = bone.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(body);
    const axis = new THREE.Vector3(0, i < SPINE.length ? 1 : 0, i < SPINE.length ? 0 : 1).applyQuaternion(inv);
    return { bone, k, lag: i * 0.8, axis, rest: bone.quaternion.clone(), fin: i < SPINE.length ? 0 : i - SPINE.length ? -1 : 1 };
  }).filter(Boolean);
}

// Волна тела: фаза копится, размах растёт к хвосту, изгиб — в сторону поворота
function swim(state, dt, f, a) {
  freq = damp(freq, f, 3, dt);
  amp = damp(amp, a, 4, dt);
  phase = (phase + 6.283 * freq * dt) % 6283;
  bones ??= findBones(state.object);
  for (const b of bones) {
    const angle = b.fin ? b.fin * (0.12 + amp * 0.3) * Math.sin(phase * 0.5 + 1.7)
      : b.k * amp * Math.sin(b.lag > 3 ? phase + 0.8 : phase - b.lag) - b.k * bend * 0.09;
    b.bone.quaternion.copy(b.rest).multiply(q.setFromAxisAngle(AXIS.copy(b.axis), angle));
  }
  state.animSpeed = 0; // клип модели стоит, кости ведём сами
}
// У самого дна — копаться в нём, выше — прятаться в водорослях
const perch = createPerch({ range: 12, speed: 0.5, extra: (pos, world) => {
  const bed = world.heightAt(pos.x, pos.z);
  if (bed < -2 && pos.y - bed < 3) return [{ type: 'bottom', radius: 2, p: new THREE.Vector3(pos.x, bed + 0.55, pos.z) }];
  return weedSpots.filter((w) => Math.abs(w.x - pos.x) < 12 && Math.abs(w.z - pos.z) < 12).map((w) => ({ type: 'weed', p: w }));
} });
const shallow = (world, x, z) => world.heightAt(x, z) > world.waterLevel - 1.6;

function dotTexture(ring) {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  g.beginPath(); g.arc(16, 16, 13, 0, 7);
  g.fillStyle = ring ? 'rgba(220,250,255,0.25)' : '#fff'; g.fill();
  if (ring) { g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); }
  return new THREE.CanvasTexture(c);
}

function points(count, size, opacity, ring) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const mesh = new THREE.Points(geo, new THREE.PointsMaterial({
    map: dotTexture(ring), size, opacity, color: 0xcdeef0, transparent: true, depthWrite: false,
  }));
  mesh.frustumCulled = false;
  return mesh;
}

// Поверхность воды, видимая только снизу
function makeSurface(lake, level) {
  const mat = new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime },
    vertexShader: `#include <fog_pars_vertex>
      varying vec3 vWorld;
      void main() {
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        vec4 mvPosition = viewMatrix * vec4(vWorld, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `#include <fog_pars_fragment>
      uniform float uTime; varying vec3 vWorld;
      void main() {
        vec2 p = vWorld.xz;
        float w = sin(p.x * 0.7 + uTime * 1.3 + sin(p.y * 0.4)) * sin(p.y * 0.9 - uTime + sin(p.x * 0.5));
        float up = normalize(vWorld - cameraPosition).y;
        float window = smoothstep(0.45, 0.85, up + w * 0.12);
        vec3 col = mix(vec3(0.02, 0.17, 0.2), vec3(0.45, 0.75, 0.85), window);
        gl_FragColor = vec4(col + pow(max(w, 0.0), 3.0) * 0.35, 1.0);
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(lake.radius * 1.7, 64).rotateX(Math.PI / 2), mat);
  mesh.position.set(lake.x, level - 0.05, lake.z);
  return mesh;
}

// Каустика: сетка по дну (шаг и узлы как у рельефа), аддитивный узор
function makeCaustics(world) {
  const geo = new THREE.PlaneGeometry(152, 152, 76, 76).rotateX(-Math.PI / 2)
    .translate(Math.round(world.lake.x / 2) * 2, 0, Math.round(world.lake.z / 2) * 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, world.heightAt(p.getX(i), p.getZ(i)) + 0.06);
  return new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    polygonOffset: true, polygonOffsetFactor: -2, uniforms: { uTime },
    vertexShader: `varying vec3 vWorld;
      void main() { vWorld = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime; varying vec3 vWorld;
      void main() {
        vec2 p = vWorld.xz * 1.375, q = p;
        for (int i = 1; i < 4; i++) q += vec2(sin(q.y * 1.3 + uTime * 0.7), cos(q.x * 1.1 - uTime * 0.6)) * 0.6;
        float c = pow(1.0 - abs(sin(q.x) * sin(q.y)), 16.0);
        float fade = smoothstep(-0.3, -3.0, vWorld.y) * (1.0 - smoothstep(-8.0, -25.0, vWorld.y) * 0.6) * (1.0 - smoothstep(6.0, 40.0, distance(vWorld, cameraPosition)));
        gl_FragColor = vec4(vec3(0.35, 0.7, 0.6) * c * fade * 0.25, 1.0);
      }`,
  }));
}

function makeWeeds(world) {
  const geo = new THREE.PlaneGeometry(0.35, 1, 1, 8).translate(0, 0.5, 0);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - p.getY(i) * 0.8));
  const mat = new THREE.MeshLambertMaterial({ color: 0x3f8f4a, emissive: 0x0b2a14, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = 'uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
      float ph = instanceMatrix[3].x * 0.4 + instanceMatrix[3].z * 0.3;
      transformed.x += sin(uTime * 1.2 + ph + position.y * 2.5) * 0.7 * position.y * position.y;`);
  };
  const mesh = new THREE.InstancedMesh(geo, mat, 1500);
  const d = new THREE.Object3D(), { lake } = world;
  let n = 0;
  weedSpots = [];
  for (let clump = 0; clump < 600 && n < 1500; clump++) {
    const a = Math.random() * 6.283, r = Math.sqrt(Math.random()) * lake.radius * 0.9;
    for (let k = 0; k < 7 && n < 1500; k++) {
      const x = lake.x + Math.cos(a) * r + Math.random() * 2, z = lake.z + Math.sin(a) * r + Math.random() * 2;
      const h = world.heightAt(x, z);
      if (h > -4) continue;
      d.position.set(x, h - 0.1, z);
      d.rotation.y = Math.random() * 6.283;
      d.scale.set(1, 1 + Math.random() * Math.min(5, -h * 0.4), 1);
      d.updateMatrix();
      mesh.setMatrixAt(n++, d.matrix);
      if (k === 0 && d.scale.y > 2) weedSpots.push(new THREE.Vector3(x, h + d.scale.y * 0.4, z));
    }
  }
  mesh.count = n;
  mesh.computeBoundingSphere();
  return mesh;
}

function emit(pos, spread) {
  const i = next++ % BUBBLES, p = bubbles.geometry.attributes.position;
  p.setXYZ(i, pos.x + (Math.random() - 0.5) * spread, pos.y + (Math.random() - 0.5) * spread * 0.5,
    pos.z + (Math.random() - 0.5) * spread);
  life[i] = 1.5 + Math.random() * 1.5;
}

function hit(state, velocity, normal, { scene, world }) {
  const wet = !shallow(world, state.pos.x, state.pos.z);
  const floor = wet ? (x, z) => Math.min(world.heightAt(x, z) + 0.9, world.waterLevel - 0.5) : (x, z) => world.heightAt(x, z) + 0.3;
  tumble.start(state, velocity, normal, { scene, world, floor, water: wet, gravity: wet ? 1 : 13, kind: wet ? 'splash' : 'dust', size: 0.15, shake: 0.35 });
  airborne = false;
}

export default {
  name: 'fish',
  model: '/models/fish.glb',
  scale: 0.5,
  spawn: [55, -8, 40],
  camera: { distance: 7, height: 1.6, fov: 68, lag: 0.18, dive: true },
  look: LOOK,

  init({ scene, world }) {
    yaw = 0.7; pitch = 0; roll = 0; yawVel = 0; airborne = false; next = 0;
    beached = false;
    want = 4.5; heave = pitchRate = mouseYaw = bend = phase = amp = 0; freq = 1; lastYaw = yaw; bones = null;
    perch.dispose(scene);
    uTime = { value: 0 };
    life = new Float32Array(BUBBLES);
    root = new THREE.Group();
    specks = points(SPECKS, 0.09, 0.5, false);
    const p = specks.geometry.attributes.position;
    for (let i = 0; i < p.array.length; i++) p.array[i] = Math.random() * BOX;
    bubbles = points(BUBBLES, 0.28, 0.85, true);
    bubbles.geometry.attributes.position.array.fill(-1000);
    root.add(makeSurface(world.lake, world.waterLevel), makeCaustics(world), makeWeeds(world), specks, bubbles);
    scene.add(root);
  },

  bump(state, normal, ctx) {
    if (perch.active) return;
    if (tumble.active) tumble.deflect(normal);
    else if (!ctx.settings.instincts && !beached && -vel.dot(normal) > HARD_HIT) hit(state, vel, normal, ctx);
  },

  update(state, input, dt, ctx) {
    const { scene, camera, world } = ctx, wild = !ctx.settings.instincts;
    const level = world.waterLevel, pos = state.pos;
    const isLand = (x, z) => world.heightAt(x, z) > level - 1.6;
    uTime.value += dt;
    yawVel = damp(yawVel, -input.turn * 1.9, 4, dt);
    mouseYaw -= input.mouseX * 0.0025;
    const turned = mouseYaw * (1 - Math.exp(-dt * 12));
    mouseYaw -= turned;
    yaw += yawVel * dt + turned;
    // изгиб и крен по фактической скорости разворота
    const turnSpeed = dt ? Math.atan2(Math.sin(yaw - lastYaw), Math.cos(yaw - lastYaw)) / dt : 0;
    lastYaw = yaw;
    bend = damp(bend, clamp(turnSpeed, -2.5, 2.5), 5, dt);
    roll = damp(roll, -bend * 0.25, 4, dt);

    const perched = tumble.active || beached || airborne ? 'free' : perch.update(state, input, dt, ctx);
    if (perched === 'left') { yaw = perch.yaw; pitch = 0; yawVel = 0; state.speed = 2; }

    if (perched === 'held') {
      const { info } = perch;
      if (info.settled) {
        const bottom = info.spot.type === 'bottom';
        peck += dt;
        const nod = bottom ? Math.max(0, Math.sin(peck * 3)) : 0; // клюёт корм со дна
        state.quat.setFromEuler(euler.set(nod * 0.7, perch.yaw, 0));
        if (nod > 0.98 && Math.random() < dt * 6) tumble.burst(scene, pos, 'dust', 5, 0.04);
      }
    } else if (tumble.active) {
      if (tumble.update(state, dt)) {
        yaw = euler.setFromQuaternion(state.quat).y; pitch = 0; roll = 0; yawVel = 0;
        if (shallow(world, pos.x, pos.z)) { beached = true; flop.start(); }
      }
    } else if (beached) {
      const r = flop.update(state, input, dt, yaw, (x, z) => !shallow(world, x, z), ctx);
      yaw = r.yaw;
      if (r.wet) {
        beached = false; pitch = -0.6; state.speed = 4;
        for (let i = 0; i < 40; i++) emit(pos, 2);
      }
    } else if (airborne) {
      vel.y -= 13 * dt;
      pitch = Math.atan2(vel.y, Math.hypot(vel.x, vel.z));
      if (!wild && isLand(pos.x + vel.x * dt, pos.z + vel.z * dt)) vel.x = vel.z = 0;
      pos.addScaledVector(vel, dt);
      state.speed = vel.length();
      if (isLand(pos.x, pos.z) && pos.y <= world.heightAt(pos.x, pos.z) + 0.3 && vel.y < 0) {
        // упала на берег
        pos.y = world.heightAt(pos.x, pos.z) + 0.3;
        const normal = normalAt(world, pos.x, pos.z);
        if (-vel.dot(normal) > HARD_HIT) hit(state, vel, normal, ctx);
        else { airborne = false; beached = true; flop.start(0.5); }
      } else if (pos.y < level - 0.4 && vel.y < 0 && !isLand(pos.x, pos.z)) {
        airborne = false;
        pitch = Math.max(pitch, -1);
        for (let i = 0; i < 40; i++) emit(pos, 2);
      }
    } else {
      pitchRate = damp(pitchRate, input.pitch * 1.4, 6, dt);
      pitch = clamp(pitch + pitchRate * dt - input.mouseY * 0.002, -1.1, 1.1);
      if (!input.pitch && !input.mouseY && !wild) pitch *= Math.exp(-dt * 0.8);
      const target = input.boost ? 17 : Math.max(0, 4.5 + input.forward * 4.5);
      want = damp(want, target, 5, dt);
      // разгон быстрее, чем выбег после гребка; S тормозит плавниками
      state.speed = damp(state.speed, want, want > state.speed ? 1.6 : input.forward < 0 ? 1.4 : 0.7, dt);
      heave = damp(heave, input.up * 5, 4, dt);
      dir.set(0, 0, 1).applyEuler(euler.set(-pitch, yaw, 0));
      vel.copy(dir).multiplyScalar(state.speed);
      vel.y += heave;
      const x = pos.x + vel.x * dt, z = pos.z + vel.z * dt;
      if (!isLand(x, z)) { pos.x = x; pos.z = z; }
      else if (wild) {
        want = 0;
        // без инстинктов: быстро — выбрасывает на берег, медленно — просто упёрлась
        if (state.speed > HARD_HIT + 2) {
          airborne = true; vel.y = 7; pos.y = Math.max(pos.y, level + 0.05);
          tumble.burst(scene, pos, 'splash', 60, 0.15);
        } else state.speed = 0;
      } else {
        // у берега тормозим и плавно разворачиваемся к центру озера
        state.speed *= Math.exp(-dt * 3);
        const to = Math.atan2(world.lake.x - pos.x, world.lake.z - pos.z);
        yaw += Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw)) * Math.min(1, dt * 2);
      }
      // берег впереди: заранее и мягко отворачиваем
      const look = 3 + state.speed * 0.5;
      if (!wild && isLand(pos.x + Math.sin(yaw) * look, pos.z + Math.cos(yaw) * look)) {
        const to = Math.atan2(world.lake.x - pos.x, world.lake.z - pos.z);
        yaw += clamp(Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw)), -1, 1) * 1.5 * dt;
      }
      if (!airborne) pos.y += vel.y * dt;
      const floor = Math.min(world.heightAt(pos.x, pos.z) + 0.9, level - 0.5);
      if (!airborne && pos.y < floor) {
        pos.y = Math.max(damp(pos.y, floor, 12, dt), floor - 0.4);
        if (!wild) pitch = damp(pitch, Math.max(pitch, 0), 8, dt);
        else if (-vel.y > HARD_HIT) hit(state, vel, UP, ctx); // нырок в дно
      }
      if (!airborne && pos.y > level - 0.4) {
        if (state.speed > 11 && vel.y > 2) {
          airborne = true;
          vel.y = clamp(vel.y + 4, 7, 11);
          pos.y = level + 0.05;
        } else {
          pos.y = Math.min(damp(pos.y, level - 0.4, 12, dt), level - 0.15);
          if (!wild) pitch = damp(pitch, Math.min(pitch, 0), 8, dt);
        }
      }
      if (input.boost && dt) {
        dir.multiplyScalar(-1.2).add(pos);
        emit(dir, 0.8); emit(dir, 0.8);
      }
    }
    if (!tumble.active && !beached && perched !== 'held') {
      state.quat.setFromEuler(euler.set(-pitch, yaw, roll));
    }

    const held = perched === 'held' && perch.info.settled;
    if (beached || tumble.active) swim(state, dt, 2.5, 0.16);
    else if (airborne) swim(state, dt, 2.2, 0.14);
    else if (held) swim(state, dt, 0.5, 0.025);
    else {
      // гребёт, пока разгоняется; на выбеге волна слабее
      const effort = input.boost ? 1 : input.forward < 0 ? 0.2 : input.forward > 0 ? 0.8 : 0.5;
      swim(state, dt, 0.7 + state.speed * 0.09, 0.035 + effort * Math.min(state.speed / 12, 1) * 0.11);
    }

    const b = bubbles.geometry.attributes.position;
    for (let i = 0; i < BUBBLES; i++) {
      life[i] -= dt;
      const y = b.getY(i) + 2.2 * dt;
      b.setY(i, life[i] > 0 && y < level - 0.1 ? y : -1000);
    }
    b.needsUpdate = true;
    // взвесь: бесконечный куб вокруг рыбы
    const s = specks.geometry.attributes.position.array;
    for (let i = 0; i < s.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        const c = pos.getComponent(k);
        s[i + k] = c + euclideanModulo(s[i + k] - c + BOX / 2, BOX) - BOX / 2;
      }
      if (s[i + 1] > level - 0.2) s[i + 1] -= BOX / 2;
      s[i + 1] -= dt * 0.1;
    }
    specks.geometry.attributes.position.needsUpdate = true;

    const under = camera.position.y < level;
    scene.fog.color.set(under ? UNDER.color : LOOK.fogColor);
    scene.fog.near = under ? UNDER.near : LOOK.fogNear;
    scene.fog.far = under ? UNDER.far : LOOK.fogFar;
    specks.visible = under;
  },

  dispose({ scene }) {
    perch.dispose(scene);
    scene.remove(root);
    root.traverse((o) => {
      o.geometry?.dispose();
      o.material?.map?.dispose();
      o.material?.dispose();
      if (o.isInstancedMesh) o.dispose();
    });
    root = specks = bubbles = null;
  },
};
