import * as THREE from 'three';
import { size } from './terrain.js';
import { place } from './places.js';
import { tropicality } from './regions.js';

// Где зверь начинает: 20% — у своего дома, иначе случайное подходящее ему место карты
const HOME_CHANCE = 0.2;
// up — высота над землёй или водой; depth — глубина воды; slope — допустимый перепад на 4 м
const HABITAT = {
  bird: { up: [14, 30], ahead: 45 },
  bat: { up: [8, 14], ahead: 30 },
  insect: { up: [1, 1.6], slope: 1.6, dry: true },
  spider: { up: [0.4, 0.4], slope: 1.6, dry: true },
  cat: { up: [0.3, 0.3], slope: 0.9, dry: true },
  fern: { up: [0.6, 0.6], slope: 1.6, dry: true },
  fish: { depth: [5, 30], lift: 0.45 },
  octopus: { depth: [4, 24], lift: 0.12 },
};
// ареал: попугай, паук и папоротник — тропики; кот — хвойный лес и луга
const TROPIC = new Set(['bird', 'spider', 'fern']);
const fits = (world, name, x, z) => {
  if (TROPIC.has(name)) return tropicality(x, z) > 0.8;
  if (name === 'cat') return tropicality(x, z) < 0.1 && ['forest', 'meadow'].includes(world.biomeAt(x, z));
  return true;
};
const WATERS = [['kelp', 45], ['reef', 60], ['whale', 60]];
const rand = (a, b) => a + Math.random() * (b - a);

export function pickSpawn(world, def, home) {
  const need = HABITAT[def.name];
  if (!need || Math.random() < HOME_CHANCE) return home;
  const p = new THREE.Vector3(), level = world.waterLevel, half = size * 0.4;
  for (let i = 0; i < 300; i++) {
    let x, z;
    if (need.depth) { // под водой жизнь есть в озере, на рифе и у скелета кита
      const [id, r] = WATERS[Math.floor(Math.random() * WATERS.length)], at = place(id);
      x = at.x + rand(-r, r); z = at.z + rand(-r, r);
    } else if (TROPIC.has(def.name)) {
      const at = place('tree');
      x = at.x + rand(-170, 170); z = at.z + rand(-170, 170);
    } else { x = rand(-half, half); z = rand(-half, half); }
    if (!fits(world, def.name, x, z)) continue;

    const ground = world.heightAt(x, z), deep = level - ground;
    if (need.depth) {
      if (deep < need.depth[0] || deep > need.depth[1]) continue;
      p.set(x, Math.min(ground + Math.max(1, deep * need.lift), level - 1.2), z);
    } else {
      if (need.dry && (deep > -1 || world.biomeAt(x, z) === 'rock')) continue;
      if (need.slope && Math.abs(world.heightAt(x + 4, z) - ground) + Math.abs(world.heightAt(x, z + 4) - ground) > need.slope) continue;
      p.set(x, Math.max(ground, level) + rand(...need.up), z);
      // летуны смотрят вдоль +Z: впереди не должно быть склона
      if (need.ahead && [0.3, 0.6, 1].some((k) => world.heightAt(x, z + need.ahead * k) > p.y - 4)) continue;
    }
    if (!world.blocked(p, (def.radius ?? 0.6) + 1.6)) return p.toArray();
  }
  return home;
}
