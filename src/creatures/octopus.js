import * as THREE from 'three';
import { keys } from '../input.js';
import { makeOctopus } from '../octopus-body.js';
import { makeWater } from '../octopus-water.js';
import { makeInk } from '../ink.js';
import { makeHabits } from '../octopus-habits.js';

// Осьминог. На дне: W/S — ползти, Space — оторваться. В толще: W — толчки струёй, C — ко дну.
// Shift — сильный рывок, E — щель или ракушка рядом, иначе маскировка (она и от неподвижности), F или ЛКМ — чернила.
// Цвет и дальность подводного тумана по времени и глубине задаёт plugins/daytime.js
const UNDER = { color: 0x55c9cf, near: 10, far: 110 };
const LOOK = { focusRange: 45, bokeh: 2.5, bloom: 0.7, fogColor: 0xaecbe0, fogNear: 120, fogFar: 750, exposure: 0.55 };
// цвета кожи под окружение: основа, пятна, крапинки
const PALETTE = {
  sand: [0xc2a970, 0x8d7b52, 0xe0d2a4],
  bed: [0x3b4a3a, 0x525c3e, 0x7d8065],
  weed: [0x2f6b36, 0x274a2c, 0x6d9430],
  rock: [0x6f6a63, 0x45423f, 0xa9a7a2],
  mud: [0x4e5230, 0x33331f, 0x7a7448],
};
const UP = new THREE.Vector3(0, 1, 0), level0 = new THREE.Quaternion();
const fwd = new THREE.Vector3(), normal = new THREE.Vector3(), dir = new THREE.Vector3(), next = new THREE.Vector3();
const want = new THREE.Quaternion(), tilt = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ'), color = new THREE.Color();
const wetSpot = new THREE.Vector3();
let body, water, ink, habits, t, yaw, speed, vy, swim, camo, still, forced, land, moist, homing, pulse, beat, cool, inkWanted, keyE, keyF, shift, swimLead, kick, phase, breath, gait;

const clamp = THREE.MathUtils.clamp;
const damp = (from, to, rate, dt) => from + (to - from) * (1 - Math.exp(-rate * dt));
const onClick = (e) => { if (e.button === 0 && e.target.tagName === 'CANVAS') inkWanted = true; };

function surroundings(world, x, z) {
  const biome = world.biomeAt(x, z), depth = world.waterLevel - world.heightAt(x, z);
  if (biome === 'swamp') return PALETTE.mud;
  if (biome === 'rock' || Math.abs(world.heightAt(x + 1, z) - world.heightAt(x - 1, z)) + Math.abs(world.heightAt(x, z + 1) - world.heightAt(x, z - 1)) > 1.6) return PALETTE.rock;
  // те же пятна зарослей, что и у декораций
  if (depth > 4 && Math.sin(x * 0.21) + Math.sin(z * 0.17) > 0.2) return PALETTE.weed;
  // террейн переходит из песка в ил примерно на этой глубине
  return depth < 8 ? PALETTE.sand : PALETTE.bed;
}

export default {
  name: 'octopus',
  model: null,
  scale: 1,
  spawn: [55, -8, -5],
  speeds: [4, 13],
  camera: { distance: 5, height: 2.1, fov: 65, lag: 0.2, dive: true, clearance: 0.7 },
  look: LOOK,

  init(ctx) {
    body = makeOctopus();
    water = makeWater(ctx.scene, ctx.world, this.spawn);
    habits = makeHabits(ctx.world, water);
    ink = makeInk(ctx.scene);
    t = speed = vy = swim = camo = still = land = pulse = beat = cool = 0;
    moist = 1;
    swimLead = kick = phase = breath = gait = 0;
    homing = false;
    yaw = null;
    wetSpot.set(55, -8, -5);
    forced = inkWanted = keyE = keyF = shift = false;
    addEventListener('mousedown', onClick);
  },

  update(state, input, dt, ctx) {
    const { world, camera, scene, life } = ctx, { pos } = state, level = world.waterLevel, u = body.u;
    if (body.root.parent !== state.object) state.object.add(body.root);
    if (yaw === null) yaw = euler.setFromQuaternion(state.quat).y;
    dt = Math.min(dt, 1 / 20);
    t += dt;
    cool -= dt;

    const ground = world.heightAt(pos.x, pos.z), onBottom = pos.y <= ground + 0.15;
    // суша: запас влаги на 25 с, в воде восстанавливается за 3 с
    const onLand = ground > level - 0.35 && pos.y < ground + 0.6;
    moist = clamp(moist + (onLand ? -dt / 25 : dt / 3), 0, 1);
    land = damp(land, onLand ? 1 : 0, 4, dt);
    if (ground < level - 1) { wetSpot.copy(pos); homing = false; }
    if (onLand && moist < 0.2 && ctx.settings.instincts) homing = true;
    if (homing) {
      // сам ползёт обратно к воде
      const turn = Math.atan2(wetSpot.x - pos.x, wetSpot.z - pos.z) - yaw;
      yaw += clamp(Math.atan2(Math.sin(turn), Math.cos(turn)), -2 * dt, 2 * dt);
      input = { ...input, forward: 1, turn: 0, up: 0, boost: false };
    }
    if (onLand) input = { ...input, up: 0, boost: false };
    const moving = input.forward !== 0 || input.turn !== 0 || input.up > 0 || input.boost;
    yaw += input.turn * (onBottom ? 1.7 : 2.1) * dt;
    fwd.set(Math.sin(yaw), 0, Math.cos(yaw));

    // рывок: мантия сжимается, струя толкает вперёд
    if (input.boost && !shift) { speed = 13; pulse = 1; vy += onBottom ? 2.5 : 0.5; }
    shift = input.boost;
    const jetting = !onBottom && input.forward > 0;
    beat = jetting || input.boost ? beat - dt : 0;
    if (beat < 0) {
      beat = input.boost ? 0.45 : 0.85;
      pulse = 1;
      speed = Math.max(speed, input.boost ? 11 : 6);
    }
    pulse = damp(pulse, 0, 4, dt);
    if (onBottom && speed <= 2) speed = damp(speed, input.forward * (input.forward > 0 ? 1.8 : 1.1), 6, dt);
    else speed = damp(speed, input.forward < 0 ? -1 : 0, onBottom ? 3 : 1.1, dt);

    // вертикаль: в толще медленно тонет, Space/C — вверх/вниз
    const walking = onBottom && input.up <= 0 && !input.boost && speed <= 2;
    vy = damp(vy, input.up > 0 ? 3 : input.up < 0 ? -3 : onBottom ? 0 : jetting || input.boost ? input.pitch * 3 : -0.5, 3, dt);

    // на суше тянется щупальцами рывками и слабеет по мере высыхания
    if (onLand) {
      const pace = (0.3 + 0.7 * moist) * (input.forward > 0 ? 1.3 : 0.8);
      speed = damp(speed, input.forward * pace * (0.55 + 0.9 * Math.max(0, Math.sin(t * 4))), 8, dt);
      vy = 0;
    }
    next.copy(pos).addScaledVector(fwd, speed * dt);
    pos.x = next.x; pos.z = next.z;
    const floor = world.heightAt(pos.x, pos.z);
    // пешком не отрывается от склона
    if ((walking || onLand) && pos.y - floor < 0.6) { pos.y = floor; vy = 0; }
    pos.y = clamp(pos.y + vy * dt, floor, Math.max(floor, level - 0.6));
    const height = pos.y - floor;

    // повадки и маскировка
    const eDown = keys.has('KeyE');
    if (eDown && !keyE && !habits.press(state, body, height)) forced = !forced;
    keyE = eDown;
    if (moving) { forced = false; still = 0; habits.stop(body); } else still += dt;
    const hiding = !moving && habits.mode !== 'shell' && (forced || (still > 1.5 && height < 0.3));
    // в щели маскируется лишь наполовину, чтобы было видно, как выглядывает
    camo = clamp(camo + (hiding ? dt / 1.6 : -dt / 0.5), 0, habits.mode === 'den' ? 0.5 : 1);
    const palette = surroundings(world, pos.x, pos.z), mix = 1 - Math.exp(-4 * dt);
    [u.uColorA, u.uColorB, u.uColorC].forEach((c, i) => c.value.lerp(color.setHex(palette[i]), camo < 0.05 ? 1 : mix));

    // чернила
    const fDown = keys.has('KeyF');
    if (fDown && !keyF) inkWanted = true;
    keyF = fDown;
    if (inkWanted && cool <= 0 && dt > 0 && !onLand) {
      cool = 0.8;
      dir.copy(fwd).negate();
      ink.emit(next.copy(pos).addScaledVector(dir, 0.9).setY(Math.min(pos.y + 0.7, level - 0.3)), dir);
      life.scare(pos, 14);
      speed = Math.max(speed, 9);
      pulse = 1;
      camo = still = 0;
      forced = false;
      habits.stop(body);
    }
    inkWanted = false;

    // ориентация: на дне по рельефу, в толще по курсу
    // равномерный ход 0,6 с с мягким стартом и остановкой
    swimLead += clamp(Math.max(clamp((height - 0.15) / 0.6, 0, 1), clamp((Math.abs(speed) - 2) / 1.5, 0, 1)) - swimLead, -dt / 0.6, dt / 0.6);
    swim = THREE.MathUtils.smoothstep(swimLead, 0, 1);
    want.setFromEuler(euler.set(clamp(-vy * 0.12, -0.5, 0.5) * swim, yaw, 0));
    const e = 0.8;
    normal.set(world.heightAt(pos.x - e, pos.z) - world.heightAt(pos.x + e, pos.z), 2 * e, world.heightAt(pos.x, pos.z - e) - world.heightAt(pos.x, pos.z + e)).normalize();
    tilt.setFromUnitVectors(UP, normal);
    want.premultiply(tilt.slerp(level0, swim));
    state.quat.slerp(want, 1 - Math.exp(-8 * dt));
    body.root.rotation.y = swim * Math.PI; // плывёт мантией вперёд
    body.root.position.y = 0.06 + swim * 0.1;
    const denYaw = habits.update(state, body, dt);
    if (denYaw !== null) yaw = denYaw;
    // на суше расплющен по земле
    body.root.scale.x *= 1 + 0.12 * land;
    body.root.scale.y *= 1 - 0.28 * land;
    body.root.scale.z *= 1 + 0.08 * land;
    u.uLand.value = land;
    u.uDry.value = 1 - moist;
    // пешая походка: переваливается с щупальца на щупальце
    const step = u.uCrawl.value * (1 - swim);
    body.root.position.y += Math.abs(Math.sin(gait)) * 0.09 * step;
    body.root.rotation.z = Math.sin(gait) * 0.07 * step;
    state.speed = Math.abs(speed);
    state.animSpeed = 1;

    // фазы копятся: смена частоты не даёт скачка; на суше всё тяжелее и медленнее
    gait += dt * (6 - 2.5 * land);
    phase += dt * (1.3 + u.uCrawl.value * 4) * (1 - 0.35 * land);
    breath += dt * (2.2 - camo);
    kick = damp(kick, pulse, 12, dt); // щупальца собираются и раскрываются без щелчка
    u.uTime.value = t;
    u.uPhase.value = phase;
    u.uSwim.value = swim;
    u.uCrawl.value = damp(u.uCrawl.value, onBottom ? clamp(Math.abs(speed) / 1.8 + Math.abs(input.turn) * 0.6, 0, 1) : 0, 5, dt);
    u.uPulse.value = kick;
    u.uBreath.value = Math.sin(breath);
    u.uCamo.value = camo;
    u.uBump.value = 0.15 + camo * 0.85;

    ink.update(dt, level);
    const under = camera.position.y < level;
    scene.fog.color.set(under ? UNDER.color : LOOK.fogColor);
    scene.fog.near = under ? UNDER.near : LOOK.fogNear;
    scene.fog.far = under ? UNDER.far : LOOK.fogFar;
    water.update(dt, pos, under, scene.userData.dayLight ?? 1, ctx.daytime?.night ?? 0);
  },

  dispose() {
    removeEventListener('mousedown', onClick);
    habits.stop(body);
    body.root.removeFromParent();
    body.root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    water.dispose();
    ink.dispose();
    body = water = ink = habits = null;
  },
};
