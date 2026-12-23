// Занятия зверей: общая таблица «вид → что делает», а также посадка и ходьба птиц.
import { rand, clamp } from './life-species.js';

// занятие: [вес, от, до секунд]
const ACTS = {
  deer: { graze: [4, 5, 12], move: [2, 4, 10], look: [1.5, 2, 5], lie: [0.8, 12, 25], follow: [1.5, 4, 9], drink: [0.7, 20, 30] },
  fox: { move: [4, 4, 10], sniff: [2, 2, 5], look: [2, 2, 4], lie: [1, 8, 18] },
  heron: { look: [3, 4, 10], graze: [3, 2, 6], move: [2, 3, 7] },
  rabbit: { graze: [4, 3, 9], move: [3, 2, 6], look: [2, 1, 4] },
  squirrel: { graze: [3, 2, 6], move: [4, 2, 5], look: [2, 1, 3] },
  duck: { move: [5, 4, 10], graze: [2, 1.5, 4], look: [2, 3, 8] },
};
const OTHER = { move: [3, 2, 6], look: [2, 2, 6] };

// когда время занятия вышло, берётся следующее по весам
export function nextAct(a, dt) {
  if (a.do && (a.left -= dt) > 0) return false;
  const table = ACTS[a.sp.name] ?? OTHER;
  let sum = 0;
  for (const k in table) sum += table[k][0];
  let r = Math.random() * sum, name;
  for (name in table) if ((r -= table[name][0]) <= 0) break;
  const [, lo, hi] = table[name];
  // первое занятие начинается «с середины», чтобы стадо не было в одной фазе
  a.left = rand(lo, hi) * (a.do ? 1 : Math.random());
  a.do = name;
  return true;
}

const BIRDS = new Set(['songbird', 'gull']);
export const isBird = (sp) => BIRDS.has(sp.name);

export function createBirds(world) {
  const level = world.waterLevel;
  const dry = (x, z) => world.heightAt(x, z) > level + 0.08;

  function takeOff(a) {
    a.gs = 0; a.tilt = undefined; a.act = 1; a.vy = 3; a.left = rand(8, 25);
    a.vx = Math.sin(a.dir) * 3; a.vz = Math.cos(a.dir) * 3;
    a.back = 1; a.sx = a.x; a.sy = a.y; a.sz = a.z;
  }

  // true — птица садится или ходит по земле, обычный полёт пропускается
  return function ground(a, dt, player) {
    if (a.perch) return false;
    if (!a.gs) {
      a.left ??= rand(2, 20);
      if ((a.left -= dt) > 0 || a.fear > 0 || a.g.follow || a.roost) return false;
      a.left = rand(1, 2);
      const x = a.x + a.vx, z = a.z + a.vz;
      if (!dry(x, z) || (player && Math.hypot(player.x - x, player.z - z) < 12)) return false;
      a.gs = 1; a.tx = x; a.tz = z; a.dir = Math.atan2(a.vx, a.vz);
    }
    const near = player && Math.hypot(player.x - a.x, player.y - a.y, player.z - a.z) < 7;
    if (a.fear > 0 || near || a.g.follow) {
      if (near) a.dir = Math.atan2(a.x - player.x, a.z - player.z);
      takeOff(a);
      return false;
    }
    const foot = a.scale * 0.08;
    if (a.gs === 1) { // снижение
      const dx = a.tx - a.x, dz = a.tz - a.z, dy = world.heightAt(a.tx, a.tz) + foot - a.y;
      const d = Math.hypot(dx, dy, dz);
      if (d < 0.2) { a.gs = 2; a.stay = rand(8, 22); a.think = 0; a.run = 0; return true; }
      const v = Math.min(a.sp.speed, d * 1.5 + 0.5) / d;
      a.vx = dx * v; a.vy = dy * v; a.vz = dz * v;
      a.x += a.vx * dt; a.z += a.vz * dt;
      a.y = Math.max(a.y + a.vy * dt, world.heightAt(a.x, a.z) + foot);
      a.act = d < 1.2 ? 1 : 0.5; a.tilt = d < 1.2 ? -0.4 : undefined; a.dir = Math.atan2(a.vx, a.vz);
      return true;
    }
    if ((a.stay -= dt) <= 0) { takeOff(a); return false; }
    if ((a.think -= dt) <= 0) { // перебежка, клевание или постоять
      const r = Math.random();
      a.run = r < 0.45 ? 1 : r < 0.8 ? 2 : 0;
      a.think = a.run === 1 ? rand(0.4, 1.2) : rand(0.8, 2);
      if (a.run === 1) a.dir += rand(-1.6, 1.6);
    }
    let v = 0.001;
    if (a.run === 1) {
      const x = a.x + Math.sin(a.dir) * 0.7 * dt, z = a.z + Math.cos(a.dir) * 0.7 * dt;
      if (dry(x, z)) { a.x = x; a.z = z; v = 0.7; } else a.dir += 2.5;
    }
    a.hopT = (a.hopT ?? a.phase) + dt * 14;
    a.y = world.heightAt(a.x, a.z) + foot + (v > 0.1 ? Math.abs(Math.sin(a.hopT)) * 0.05 : 0);
    a.vx = Math.sin(a.dir) * v; a.vy = 0; a.vz = Math.cos(a.dir) * v;
    a.tilt = a.run === 2 ? Math.max(0, Math.sin(a.hopT * 0.7)) * 0.8 : 0;
    a.act = -1; // крылья сложены
    return true;
  };
}
