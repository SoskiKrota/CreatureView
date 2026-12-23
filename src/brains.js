// Мозги автопилота: по состоянию зверя решают, какие «клавиши» держать. Физику не трогают.
import * as THREE from 'three';
import { PLACES } from './places.js';

const INSECTS = ['butterfly', 'dragonfly', 'bee', 'firefly'];
// turn: знак поворота; look/pad: щупы; agl: высота полёта; stuck: минимум метров за 4 с
const TRAITS = {
  bird: { turn: -1, look: 26, pad: 1.2, agl: 14, stuck: 8, prey: ['fishSmall', ...INSECTS], sight: 45,
    places: ['tree', 'arch', 'pillars', 'meadow', 'whale', 'mushrooms', 'skyland', 'crater'] },
  bat: { turn: -1, look: 12, pad: 0.5, agl: 7, stuck: 3, prey: INSECTS, sight: 30, skill: ['KeyE'],
    places: ['cave', 'tree', 'mushrooms', 'meadow', 'arch'] },
  insect: { turn: -1, look: 3, pad: 0.15, agl: 1.4, stuck: 1, places: ['meadow', 'mushrooms', 'tree', 'arch'] },
  spider: { turn: -1, look: 2.5, pad: 0.15, stuck: 0.6, prey: INSECTS, sight: 10, skill: ['KeyF'],
    places: ['tree', 'meadow', 'mushrooms'] },
  cat: { turn: -1, look: 3, pad: 0.3, stuck: 0.8, places: ['meadow', 'mushrooms', 'tree'] },
  fish: { turn: -1, look: 9, pad: 0.7, stuck: 3, prey: ['fishSmall'], sight: 30, water: 1.8,
    places: ['kelp', 'reef'] },
  octopus: { turn: 1, look: 6, pad: 0.7, stuck: 1.2, prey: ['fishSmall'], sight: 18, water: 1, skill: ['KeyF'],
    places: ['reef', 'kelp'] },
};

const { clamp } = THREE.MathUtils;
const rand = (a, b) => a + Math.random() * (b - a);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const fwd = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3();

export const hasBrain = (name) => name in TRAITS;

export function createBrain(name, ctx) {
  const t = TRAITS[name], { world } = ctx, level = world.waterLevel;
  const goal = { x: 0, z: 0, y: null, r: 10 };
  let mode = '', left = 0, side = 1, skillT = rand(5, 10), escape = 0, clock = 0, sampleT = 0, swung = false;
  const trail = [];

  // Можно ли этому зверю находиться над точкой
  const passable = (x, z) => {
    if (Math.max(Math.abs(x), Math.abs(z)) > world.size * 0.45) return false;
    if (t.water) return world.heightAt(x, z) < level - t.water;
    return (name !== 'spider' && name !== 'cat') || world.heightAt(x, z) > level + 0.3;
  };
  const reachable = (pos, x, z) => {
    const n = Math.ceil(Math.hypot(x - pos.x, z - pos.z) / 6);
    for (let i = 1; i <= n; i++) if (!passable(pos.x + (x - pos.x) * i / n, pos.z + (z - pos.z) * i / n)) return false;
    return true;
  };

  function travel(pos) {
    mode = 'travel';
    left = rand(30, 60);
    const near = PLACES.filter((p) => t.places.includes(p.id))
      .map((p) => ({ p, d: Math.hypot(p.x - pos.x, p.z - pos.z) }))
      .filter((c) => c.d > c.p.r && ((!t.water && name !== 'spider' && name !== 'cat') || reachable(pos, c.p.x, c.p.z)))
      .sort((a, b) => a.d - b.d).slice(0, 3);
    if (near.length && Math.random() < 0.75) {
      const { p } = near[Math.floor(Math.random() * near.length)];
      Object.assign(goal, { x: p.x, z: p.z, y: p.y ?? null, r: p.r });
      return;
    }
    // своих мест рядом нет: случайная точка, до которой есть дорога
    const reach = name === 'spider' || name === 'insect' ? 14 : name === 'bird' ? 120 : 35;
    for (let i = 0; i < 40; i++) {
      const a = rand(0, Math.PI * 2), d = rand(reach * 0.4, reach) * (i < 25 ? 1 : 0.35);
      const x = pos.x + Math.cos(a) * d, z = pos.z + Math.sin(a) * d;
      if (!reachable(pos, x, z)) continue;
      Object.assign(goal, { x, z, y: null, r: reach * 0.15 });
      return;
    }
    Object.assign(goal, { x: world.lake.x, z: world.lake.z, y: null, r: 8 });
  }

  function next(pos) {
    side = Math.random() < 0.5 ? 1 : -1;
    swung = false;
    const roll = Math.random();
    if (mode === 'travel') { mode = 'circle'; left = rand(10, 20); return; }
    if (mode !== 'hunt' && t.prey && roll < 0.35) { mode = 'hunt'; left = rand(8, 15); return; }
    if (mode !== 'rest' && roll < 0.65) { mode = 'rest'; left = rand(5, 9); return; }
    travel(pos);
  }

  function stuckCheck(pos, dt) {
    if ((sampleT += dt) < 0.5) return false;
    sampleT = 0;
    trail.push(pos.clone());
    if (trail.length <= 8) return false;
    const old = trail.shift();
    return old.distanceTo(pos) < t.stuck && mode !== 'rest';
  }

  // Доля щупа, свободная от препятствий и неподходящего рельефа
  function clear(pos, yaw, dist) {
    from.copy(pos);
    if (name === 'spider') from.y += 0.15;
    to.set(pos.x + Math.sin(yaw) * dist, from.y, pos.z + Math.cos(yaw) * dist);
    let free = world.freeFraction(from, to, t.pad);
    for (let i = 1; i <= 4; i++) {
      const x = pos.x + Math.sin(yaw) * dist * i / 4, z = pos.z + Math.cos(yaw) * dist * i / 4;
      if ((t.water || name === 'spider' || name === 'cat') && !passable(x, z)) { free = Math.min(free, (i - 1) / 4); break; }
    }
    return free;
  }

  // Желаемый курс с учётом препятствий: пять лучей веером, берём свободный, ближний к цели
  function avoid(pos, yaw, want) {
    const diff = wrap(want - yaw);
    let best = 0, score = -Infinity;
    for (const off of [clamp(diff, -1.2, 1.2), 0, 0.6 * side, -0.6 * side, 1.4 * side, -1.4 * side]) {
      const s = clear(pos, yaw + off, t.look) * 4 - Math.abs(wrap(diff - off)) * 0.5;
      if (s > score + 1e-3) { score = s; best = off; }
    }
    return Math.abs(best - clamp(diff, -1.2, 1.2)) < 1e-3 ? diff : best * 1.5;
  }

  return {
    get mode() { return mode; },
    think(state, dt) {
      const { pos } = state, cmd = { forward: 1, turn: 0, pitch: 0, up: 0, boost: false, press: [] };
      clock += dt; left -= dt; skillT -= dt;
      fwd.set(0, 0, 1).applyQuaternion(state.quat);
      const yaw = Math.atan2(fwd.x, fwd.z), ground = world.heightAt(pos.x, pos.z);
      if (!mode) travel(pos);

      if (stuckCheck(pos, dt)) {
        trail.length = 0;
        escape = 1.8;
        side = -side;
        travel(pos);
        if (name === 'spider') cmd.press.push('KeyC', 'Space');
      }

      let tx = goal.x, tz = goal.z, y = goal.y ?? Math.max(ground, level) + (t.agl ?? 0), agl = t.agl;
      const dist = Math.hypot(tx - pos.x, tz - pos.z);
      if (left <= 0) next(pos);
      if (mode === 'travel' && dist < Math.max(goal.r * 0.7, 2)) next(pos);

      if (mode === 'circle' || (mode === 'rest' && (name === 'bird' || name === 'bat'))) {
        // точка впереди на окружности вокруг места
        const r = clamp(goal.r * 0.6, name === 'insect' || name === 'spider' ? 2 : 8, 40);
        const a = Math.atan2(pos.z - goal.z, pos.x - goal.x) + 0.6 * side;
        tx = goal.x + Math.cos(a) * r; tz = goal.z + Math.sin(a) * r;
        if (mode === 'rest') { cmd.forward = 0; cmd.pitch = 0; }
      }

      let prey = null;
      if (mode === 'hunt') {
        prey = ctx.life?.nearest(pos, null, t.sight, t.prey,
          (a) => (t.water ? a.y < level - 0.5 : name !== 'spider' || a.y < ground + 3));
        if (prey) {
          tx = prey.pos.x; tz = prey.pos.z; y = prey.pos.y; agl = y - Math.max(ground, level);
          cmd.boost = prey.dist < t.sight * 0.3 && prey.dist > 2 && clock % 3 < 0.6;
        } else left = Math.min(left, 1);
      }
      // рыба присоединяется к косяку
      if (name === 'fish' && (mode === 'circle' || mode === 'rest')) {
        const mate = ctx.life?.nearest(pos, null, 30, ['fishSmall']);
        if (mate) { tx = mate.pos.x + mate.vel.x * 2; tz = mate.pos.z + mate.vel.z * 2; y = mate.pos.y; cmd.forward = mate.dist > 4 ? 0.6 : 0; }
      }

      const want = Math.atan2(tx - pos.x, tz - pos.z) + Math.sin(clock * 0.4) * 0.25;
      let diff = avoid(pos, yaw, want);
      cmd.turn = clamp(diff * 1.2 * t.turn, -0.8, 0.8);

      if (name === 'bird' || name === 'bat' || name === 'fish' || name === 'octopus') {
        // гора впереди — набираем высоту заранее
        if (!t.water) {
          for (const d of [t.look * 0.5, t.look, t.look * 2]) {
            y = Math.max(y, world.heightAt(pos.x + fwd.x * d, pos.z + fwd.z * d) + 4);
          }
        } else y = clamp(mode === 'hunt' || name === 'fish' ? y : ground + 3, ground + 1.2, Math.max(ground + 1.2, level - 1));
        const now = Math.asin(clamp(fwd.y, -1, 1));
        const aim = clamp(Math.atan2(y - pos.y, 14), -0.45, 0.55);
        cmd.pitch = clamp((aim - now) * 2.5, -1, 1);
        if (y - pos.y > 8 && !t.water) cmd.up = 1;
      }

      if (name === 'octopus') {
        const h = pos.y - ground;
        cmd.pitch = clamp((y - pos.y) * 0.5, -1, 1);
        cmd.up = h < 0.8 && y > pos.y + 0.5 ? 1 : 0;
        if (mode === 'rest') { cmd.forward = cmd.turn = cmd.pitch = cmd.up = 0; cmd.boost = false; }
      }
      if (name === 'insect') {
        const now = pos.y - Math.max(ground, level);
        const aim = mode === 'rest' ? 0.35 : clamp(agl ?? t.agl, 0.3, 6) + Math.sin(clock * 1.7) * 0.4;
        cmd.up = clamp((aim - now) * 1.5, -1, 1);
        if (mode === 'rest') { cmd.forward = 0; cmd.turn = Math.sin(clock * 0.8) * 0.15; }
      }
      if (name === 'spider') {
        cmd.pitch = 0;
        if (mode === 'rest') {
          // нить вверх и качание; не зацепилась — просто замирает
          cmd.forward = 0;
          cmd.turn = Math.sin(clock * 1.6) * 0.5;
          if (!swung) { swung = true; cmd.press.push('KeyE'); }
          if (left < dt * 2) cmd.press.push('Space');
        }
      }
      if (name === 'fish' && mode === 'rest') cmd.forward = Math.min(cmd.forward, 0.2);

      if (escape > 0) {
        escape -= dt;
        cmd.turn = side * 0.9;
        cmd.forward = 1;
        if (name !== 'spider') cmd.up = 1;
        cmd.boost = false;
      }
      if (t.skill && skillT <= 0) {
        if (mode === 'hunt' || mode === 'circle') { cmd.press.push(...t.skill); skillT = name === 'bat' ? rand(7, 12) : rand(25, 45); }
        else skillT = 3;
      }
      return cmd;
    },
  };
}
