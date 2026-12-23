import * as THREE from 'three';
import { keys } from '../input.js';
import { makeFrondMaterial, makeFronds } from '../fern-body.js';
import { createSpores } from '../spores.js';
import { createPerch } from '../perch.js';

// Настройки растения
const GROW = 0.012;                       // рост в секунду при обычном времени
const FAST = 14, SLOW = 0.2;              // множители времени по W и S
const HOURS = 1.2;                        // лишние игровые часы в секунду при таймлапсе
const FRONDS = 11, BIRTH = 0.11, UNFURL = 0.34; // вай, задержка между ними, длительность развёртывания
const MAX_AGE = 1.8, ADULT = 0.75, MAX_PLANTS = 30, DAUGHTER_FRONDS = 6;
const LEAN = 0.45, WIND = 3.2, SINK = 0.3;
const GROUND_CAM = { distance: 1.7, height: 0.75, fov: 50, lag: 0.35, clearance: 0.2, lookAhead: 0.15 };
const FLIGHT_CAM = { distance: 1.1, height: 0.35, fov: 60, lag: 0.18, clearance: 0.15, lookAhead: 0.8 };

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const UP = new THREE.Vector3(0, 1, 0);
const v = new THREE.Vector3(), p = new THREE.Vector3(), s = new THREE.Vector3(), lean = new THREE.Vector2();
const q = new THREE.Quaternion(), tilt = new THREE.Quaternion(), turn = new THREE.Quaternion(), m = new THREE.Matrix4();
const wind = new THREE.Vector3(), vel = new THREE.Vector3();

let root = null, mats, own, grove, fx, hud;
const perch = createPerch({});
let folded = false, touched = 0;
let plant, others, flying, yaw, heading, time, airTime, cooldown, was, savedShadow, fresh;

// Матрицы и параметры вай одного растения; возвращает следующий свободный индекс
function lay(target, at, plantData, count, quat) {
  const { age, seed } = plantData;
  const size = lerp(0.55, 1, smoothstep(age, 0, 0.9)) * (plantData.size ?? 1);
  const old = smoothstep(age, 1.25, MAX_AGE);
  for (let i = 0; i < count; i++) {
    const g = clamp((age - i * BIRTH * (FRONDS / count) ** 0.5) / UNFURL, 0, 1) * (1 - 0.75 * (plantData.curl ?? 0));
    if (g <= 0 && i > 0) continue;
    const r = hash(seed + i * 3.7), rank = i / Math.max(count - 1, 1);
    // первые вайи внешние и пологие, молодые встают в середине
    const theta = lerp(0.85, 1.38, rank) + (r - 0.5) * 0.2 - old * (1 - rank) * 0.35;
    const k = size * (0.82 + 0.3 * hash(seed + i)) * lerp(0.8, 1, Math.min(1, i / 3));
    q.copy(quat).multiply(turn.setFromAxisAngle(UP, seed + i * 2.39996));
    p.set(0, 0, 0.012).applyQuaternion(q).add(at);
    const j = target.mesh.count++;
    target.mesh.setMatrixAt(j, m.compose(p, q, s.setScalar(k)));
    target.frond.setXYZW(j, Math.max(g, 0.02), r, theta, old * clamp(1 - rank * 2.2, 0, 1));
  }
}

function commit(target) {
  target.mesh.instanceMatrix.needsUpdate = true;
  target.frond.needsUpdate = true;
}

function spot(world, x, z) {
  return new THREE.Vector3(x, world.heightAt(x, z) - 0.02, z);
}

const fertile = (world, x, z) => world.heightAt(x, z) > world.waterLevel + 0.08 && world.biomeAt(x, z) !== 'rock';

function nearWater(world, at) {
  if (world.biomeAt(at.x, at.z) === 'swamp') return true;
  for (let i = 0; i < 16; i++) {
    const a = i / 8 * Math.PI, r = i < 8 ? 4 : 9;
    if (world.heightAt(at.x + Math.cos(a) * r, at.z + Math.sin(a) * r) < world.waterLevel) return true;
  }
  return false;
}

// Старое растение остаётся в заросли
function keep(old) {
  others.push({ at: old.at.clone(), age: Math.max(old.age, 0.2), seed: old.seed, size: 0.85 });
  if (others.length > MAX_PLANTS) others.shift();
}

function sprout(world) {
  if (others.length >= MAX_PLANTS) return;
  const bases = [plant, ...others];
  for (let i = 0; i < 24; i++) {
    const from = i < 8 ? plant : bases[Math.floor(Math.random() * bases.length)];
    const a = Math.random() * 6.28, r = 0.7 + Math.random() * 0.9;
    const x = from.at.x + Math.cos(a) * r, z = from.at.z + Math.sin(a) * r;
    if (!fertile(world, x, z) || bases.some((b) => Math.hypot(b.at.x - x, b.at.z - z) < 0.6)) continue;
    const at = spot(world, x, z);
    if (world.blocked(v.copy(at).setY(at.y + 0.2), 0.15)) continue;
    others.push({ at, age: 0.08, seed: Math.random() * 100, size: 0.55 + Math.random() * 0.3 });
    fx.roots(from.at, [at]);
    return;
  }
}

function launch(state) {
  flying = true;
  airTime = 0;
  heading = yaw;
  vel.set(Math.sin(heading) * 1.2, 2.6, Math.cos(heading) * 1.2);
  fx.burst(plant.at, wind);
  state.pos.copy(plant.at).y += 0.55 * lerp(0.55, 1, smoothstep(plant.age, 0, 0.9));
  fx.hero.visible = true;
  keep(plant);
  plant = null;
  Object.assign(def.camera, FLIGHT_CAM);
}

function land(state, world) {
  flying = false;
  fx.hero.visible = false;
  const at = spot(world, state.pos.x, state.pos.z);
  state.pos.copy(at);
  plant = { at, age: 0, seed: Math.random() * 100 };
  lean.set(0, 0);
  folded = false; touched = 0;
  yaw = heading;
  Object.assign(def.camera, GROUND_CAM);
}

function fly(state, input, dt, world) {
  airTime += dt;
  heading -= input.turn * 1.4 * dt + input.mouseX * 0.003;
  // далеко от середины мира ветер сам несёт назад
  const { pos } = state;
  if (Math.hypot(pos.x, pos.z) > world.size * 0.38) {
    const home = Math.atan2(-pos.x, -pos.z);
    heading += Math.atan2(Math.sin(home - heading), Math.cos(home - heading)) * dt;
  }
  const k = 1 - Math.exp(-dt * 0.9);
  const speed = WIND + Math.sin(time * 0.7) * 0.6;
  vel.x += (Math.sin(heading) * speed - vel.x) * k;
  vel.z += (Math.cos(heading) * speed - vel.z) * k;
  const sink = SINK + smoothstep(airTime, 25, 40) * 1.5;
  vel.y += (input.up * 1.6 - sink + Math.sin(time * 2.3) * 0.25 - vel.y) * (1 - Math.exp(-dt * 1.5));
  pos.addScaledVector(vel, dt);
  const floor = world.heightAt(pos.x, pos.z);
  if (pos.y > Math.max(floor, world.waterLevel) + 25) { pos.y = Math.max(floor, world.waterLevel) + 25; vel.y = Math.min(vel.y, 0); }
  if (dt && pos.y <= Math.max(floor, world.waterLevel) + 0.06) {
    if (airTime > 2 && fertile(world, pos.x, pos.z)) { land(state, world); return; }
    pos.y = Math.max(floor, world.waterLevel) + 0.08;
    vel.y = 2.4; // ветер подхватывает снова
  }
  fx.hero.position.copy(pos);
  state.speed = vel.length();
  state.quat.setFromAxisAngle(UP, heading);
}

function stage(age) {
  if (age < 0.04) return 'спора';
  if (age < 0.35) return 'завиток';
  if (age < ADULT) return 'молодая розетка';
  return age < 1.35 ? 'розетка · споры созрели (F)' : 'старый папоротник';
}

const def = {
  name: 'fern',
  model: null,
  scale: 1,
  radius: 0.04,
  speeds: [50, 60],
  spawn: [135, 7, -220],
  camera: { ...GROUND_CAM },
  look: { focusRange: 1.6, bokeh: 3.5, bloom: 0.5, fogColor: 0xb4cbbd, fogNear: 6, fogFar: 160, exposure: 0.55 },

  init({ scene, world }) {
    mats = makeFrondMaterial();
    own = makeFronds(FRONDS, false, mats);
    grove = makeFronds(MAX_PLANTS * DAUGHTER_FRONDS, true, mats);
    fx = createSpores(world);
    root = new THREE.Group();
    root.add(own.mesh, grove.mesh, fx.group);
    scene.add(root);
    hud = document.createElement('div');
    hud.style.cssText = 'position:fixed;right:24px;top:96px;color:#eef7e6;font:15px/1.5 sans-serif;text-align:right;text-shadow:0 0 6px #000;pointer-events:none';
    document.body.appendChild(hud);
    savedShadow = scene.userData.shadowHalf;
    scene.userData.shadowHalf = 7; // чёткие тени в масштабе растения
    Object.assign(def.camera, GROUND_CAM);
    plant = null; others = []; flying = false; fresh = true;
    folded = false; touched = 0; perch.dispose(scene);
    time = 0; airTime = 0; cooldown = 0; lean.set(0, 0);
    was = { Space: keys.has('Space'), KeyE: keys.has('KeyE'), KeyF: keys.has('KeyF') };
    // солнце сбоку-спереди: край листьев на просвет, без засветки объектива
    const sun = scene.userData.sunDir;
    yaw = Math.atan2(sun.x, sun.z) + 1.9;
  },

  bump(state) {
    if (flying) vel.y = 2;
    else if (plant) state.pos.copy(plant.at);
  },

  update(state, input, dt, ctx) {
    const { world, scene, daytime } = ctx;
    const { pos } = state;
    if (fresh) {
      fresh = false;
      for (let k = 0; k < 60 && !fertile(world, pos.x, pos.z); k++) pos.x -= 3;
      plant = { at: spot(world, pos.x, pos.z), age: 0.23, seed: 4.2 };
      pos.copy(plant.at);
    }
    const pressed = (code) => { const now = keys.has(code), hit = now && !was[code]; was[code] = now; return hit; };
    const space = pressed('Space'), e = pressed('KeyE'), f = pressed('KeyF'), b = pressed('KeyB') && dt > 0;
    perch.update(state, input, dt, ctx); // только пункт «B» в списке умений
    if (flying) {
      // B у самой земли — осесть сразу
      if (b && pos.y - world.heightAt(pos.x, pos.z) < 2 && fertile(world, pos.x, pos.z)) land(state, world);
    } else {
      // листья сворачиваются от прикосновения зверя или по B
      if (b) folded = !folded;
      touched = ctx.life?.nearest(plant.at, null, 1.5) ? 2.5 : touched - dt;
      plant.curl = lerp(plant.curl ?? 0, folded || touched > 0 ? 1 : 0, 1 - Math.exp(-dt * 5));
    }

    // Течение времени: W быстрее, S медленнее; солнце только пока растение на земле
    const w = Math.max(input.forward, 0), slow = Math.max(-input.forward, 0);
    const rate = flying ? 1 : lerp(lerp(1, FAST, w), SLOW, slow);
    if (daytime && !flying && !ctx.paused) daytime.hour = (daytime.hour + dt * (w * HOURS - slow * 0.027) + 24) % 24;
    time += dt * (flying ? 1 : lerp(lerp(1, 2.5, w), 0.4, slow));
    wind.set(Math.sin(0.9 + Math.sin(time * 0.05)), 0, Math.cos(0.9 + Math.sin(time * 0.05))).multiplyScalar(WIND);

    const sunDir = scene.userData.sunDir;
    const night = daytime?.night ?? 0;
    const sunUp = (1 - night) * smoothstep(sunDir.y, 0, 0.3);

    let light = 0, wet = false;
    if (flying) {
      fly(state, input, dt, world);
    } else {
      // A/D и мышь наклоняют розетку (вправо/влево и от себя/к себе)
      const side = input.turn * 0.6 * dt + input.mouseX * 0.002, ahead = -input.mouseY * 0.002;
      lean.x += -Math.cos(yaw) * side + Math.sin(yaw) * ahead;
      lean.y += Math.sin(yaw) * side + Math.cos(yaw) * ahead;
      lean.clampLength(0, LEAN);
      v.set(lean.x, 1, lean.y).normalize();
      light = sunUp * clamp(0.25 + (v.dot(sunDir) - sunDir.y) * 2.5 + 0.45, 0.15, 1);
      wet = nearWater(world, plant.at);
      const grow = GROW * rate * (0.3 + 1.1 * light) * (wet ? 1.6 : 1) * dt;
      plant.age = Math.min(MAX_AGE, plant.age + grow);
      for (const o of others) o.age = Math.min(1.3, o.age + GROW * rate * (0.3 + 0.8 * sunUp) * dt);

      cooldown -= dt;
      if (space && cooldown <= 0 && plant.age > 0.3) { sprout(world); cooldown = 0.5; }
      if (e) {
        const near = others.map((o) => o.at).filter((a) => a.distanceTo(plant.at) < 14);
        for (let i = 0; near.length < 7 && i < 20; i++) {
          const a = i * 2.4 + plant.seed, r = 2.5 + hash(plant.seed + i) * 5;
          const x = plant.at.x + Math.cos(a) * r, z = plant.at.z + Math.sin(a) * r;
          if (fertile(world, x, z)) near.push(spot(world, x, z));
        }
        fx.roots(plant.at, near);
      }
      pos.copy(plant.at);
      // камера отъезжает по мере роста: завиток виден крупно
      const big = smoothstep(plant.age, 0.15, 0.8);
      def.camera.distance = lerp(0.75, GROUND_CAM.distance, big);
      def.camera.height = lerp(0.36, GROUND_CAM.height, big);
      state.speed = 0;
      state.quat.setFromAxisAngle(UP, yaw);
      if (f && plant.age >= ADULT) launch(state);
    }

    // Розетка тянется к выбранной стороне
    own.mesh.count = 0;
    if (plant) {
      tilt.setFromUnitVectors(UP, v.set(lean.x, 1, lean.y).normalize());
      lay(own, plant.at, plant, FRONDS, tilt);
    }
    commit(own);
    grove.mesh.count = 0;
    tilt.identity();
    for (const o of others) lay(grove, o.at, o, DAUGHTER_FRONDS, tilt);
    commit(grove);

    // только что осевшая спора видна, пока не проклюнется
    if (!flying) {
      fx.hero.visible = !!plant && plant.age < 0.06;
      if (fx.hero.visible) fx.hero.position.copy(plant.at).y += 0.06;
    }
    fx.update(dt, wind, time);
    mats.uniforms.uTime.value = time;
    mats.uniforms.uSunDir.value.copy(sunDir);
    mats.uniforms.uSun.value.copy(world.sun.color).multiplyScalar(Math.min(1, world.sun.intensity / 2.5));

    const text = flying ? 'спора летит по ветру<br>A/D, Space/C — подруливать'
      : `${stage(plant.age)}<br>свет ${'●'.repeat(Math.round(light * 5)).padEnd(5, '○')}${wet ? ' · вода рядом' : ''}<br>заросль ${others.length}/${MAX_PLANTS}`;
    if (hud.innerHTML !== text) hud.innerHTML = text;
  },

  dispose({ scene }) {
    if (!root) return;
    perch.dispose(scene);
    scene.remove(root);
    for (const t of [own, grove]) { t.mesh.geometry.dispose(); t.mesh.dispose(); }
    mats.material.dispose(); mats.depth.dispose();
    fx.dispose();
    hud.remove();
    scene.userData.shadowHalf = savedShadow;
    Object.assign(def.camera, GROUND_CAM);
    root = null; plant = null; others = []; flying = false;
  },
};

export default def;
