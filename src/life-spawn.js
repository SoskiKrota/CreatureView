// Расселение по средам обитания: что появляется в ячейке и где.
import { SPECIES } from './life-species.js';
import { PLACES } from './places.js';
import { createTreeIndex } from './life-trees.js';

const at = (id) => PLACES.find((p) => p.id === id);

export function createSpawner(world, CELL, makeGroup, fits) {
  const level = world.waterLevel, trees = createTreeIndex(world, CELL);

  return function fill(i, j, rng) {
    const groups = [], half = world.size * 0.6;
    const cx = (i + 0.5) * CELL, cz = (j + 0.5) * CELL;
    // match(h, биом, x, z); center и radius — искать только вокруг особого места
    const spawn = (name, chance, match, center, radius) => {
      if (rng() > chance) return null;
      const sp = SPECIES[name];
      const tries = name === 'heron' ? 40 : 8; // цапле нужна узкая кромка воды
      for (let k = 0; k < tries; k++) {
        const x = center ? center.x + (rng() - 0.5) * radius * 2 : (i + rng()) * CELL;
        const z = center ? center.z + (rng() - 0.5) * radius * 2 : (j + rng()) * CELL;
        if (Math.abs(x) > half || Math.abs(z) > half) continue;
        const h = world.heightAt(x, z);
        if (!fits(sp, h) || !match(h, world.biomeAt?.(x, z), x, z)) continue;
        const g = makeGroup(sp, x, z, Math.max(1, Math.round(sp.n * (0.6 + rng() * 0.6))), rng);
        groups.push(g);
        return g;
      }
      return null;
    };
    const land = (h) => h > level + 0.6, shore = (h) => h > level - 1 && h < level + 2, water = (h) => h < level - 1;
    const sea = (h) => h < level - 4;
    const green = (h, b) => b === 'meadow' || b === 'forest';
    const forest = (h, b) => b === 'forest' || b === 'swamp';
    const beach = (h, b) => b !== 'swamp' && h < level + 1.4;
    const any = () => true;
    const meadow = world.biomeAt?.(cx, cz) === 'meadow' ? 1.5 : 1;

    spawn('songbird', 0.6, land);
    spawn('butterfly', 0.7 * meadow, land);
    spawn('butterfly', 0.35 * meadow, land);
    spawn('bee', 0.55 * meadow, land);
    spawn('rabbit', 0.55, land);
    spawn('deer', 0.07 * meadow, green);
    spawn('fox', 0.13, green);
    spawn('beetle', 0.55, forest);
    spawn('spider', 0.4, forest);
    spawn('firefly', 0.3, shore);
    spawn('frog', 0.75, shore);
    spawn('dragonfly', 0.65, shore);
    spawn('crab', 0.6, beach);
    spawn('heron', 0.3, any);
    spawn('gull', 0.07, shore);
    spawn('duck', 0.45, (h) => h < level - 0.25 && h > level - 8);
    spawn('fishSmall', 0.8, water);
    spawn('fishSmall', 0.4, water);
    spawn('fishMedium', 0.55, water);
    spawn('fishLarge', 0.35, sea);
    spawn('jellyfish', 0.2, sea);
    spawn('turtle', 0.12, sea);
    spawn('ray', 0.1, sea);

    // деревья: белки у стволов, стайки на ветках
    const here = trees(i, j);
    if (here.length) {
      const pick = () => here[(rng() * here.length) | 0];
      for (let n = 0; n < Math.min(2, Math.ceil(here.length / 6)); n++) {
        if (rng() > 0.6) continue;
        const tree = pick(), h = world.heightAt(tree.x + 1.2, tree.z);
        if (!fits(SPECIES.squirrel, h)) continue;
        const g = makeGroup(SPECIES.squirrel, tree.x + 1.2, tree.z, 1, rng);
        for (const a of g.members) a.tree = tree;
        groups.push(g);
      }
      if (rng() < 0.35) {
        const tree = pick(), g = makeGroup(SPECIES.songbird, tree.x, tree.z, 6, rng);
        const { r, y0, y1 } = tree.crown;
        for (const a of g.members) {
          const u = rng() * 6.283, k = 0.3 + rng() * 0.5, wide = tree.crown.cone ? r * (1 - k) + 0.2 : r * 0.9;
          a.perch = { x: tree.x + Math.cos(u) * wide, y: y0 + (y1 - y0) * k, z: tree.z + Math.sin(u) * wide };
          a.roost = a.perch;
          Object.assign(a, { x: a.perch.x, y: a.perch.y, z: a.perch.z, act: 0 });
        }
        groups.push(g);
      }
    }

    // особые места
    const near = (p, r = p.r) => Math.hypot(cx - p.x, cz - p.z) < r;
    const home = (p) => Math.floor(p.x / CELL) === i && Math.floor(p.z / CELL) === j;
    const reef = at('reef'), cave = at('cave'), pillars = at('pillars'), shroom = at('mushrooms'), grass = at('meadow');
    if (near(reef, reef.r + 30)) {
      for (let k = 0; k < 3; k++) spawn('reefFish', 0.9, any, { x: cx, z: cz }, 30);
      spawn('jellyfish', 0.4, any);
    }
    if (home(reef)) {
      spawn('turtle', 1, any, reef, 30);
      spawn('turtle', 1, any, reef, 40);
      spawn('ray', 1, any, reef, 40);
      spawn('reefFish', 1, any, reef, 12);
      spawn('reefFish', 1, any, reef, 12);
    }
    if (near(cave, 75)) spawn('bat', 0.9, any, cave, 40);
    if (near(pillars, 110)) spawn('gull', 0.8, any);
    if (home(pillars)) spawn('gull', 1, any, pillars, 25);
    if (near(shroom, 90)) {
      spawn('firefly', 0.9, any);
      spawn('firefly', 0.9, any);
    }
    if (home(grass)) spawn('deer', 1, land, grass, 25);
    return groups;
  };
}
