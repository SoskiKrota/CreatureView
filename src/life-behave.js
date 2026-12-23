// Отношения между животными: лиса гоняет кролика, крупная рыба сбивает мелочь в шар.
import { rand } from './life-species.js';

const SHOAL = ['fishSmall', 'reefFish'], HUNTERS = ['fishLarge', 'ray'];

export function createBehaviour() {
  let wait = 0;

  function chase(fox, rabbits, dt) {
    if ((fox.cool = (fox.cool ?? rand(2, 8)) - dt) > 0 && !fox.prey) return;
    if (!fox.prey) {
      const prey = rabbits.find((r) => Math.hypot(r.x - fox.x, r.z - fox.z) < 22);
      if (!prey) { fox.cool = 2; return; }
      fox.prey = prey; fox.chasing = 6;
    }
    const r = fox.prey, dx = r.x - fox.x, dz = r.z - fox.z, d = Math.hypot(dx, dz) || 1;
    // не догоняет: вблизи или устав — бросает
    if ((fox.chasing -= dt) <= 0 || d < 2.5 || d > 30 || fox.fear > 0 || fox.mood) {
      fox.prey = null; fox.cool = rand(10, 20);
      if (!fox.mood) fox.aim = null;
      return;
    }
    if (!r.mood) { r.fear = Math.max(r.fear, 0.6); r.fx = dx / d; r.fz = dz / d; }
    fox.aim = r; fox.stop = 2.3; fox.pace = 4.5;
  }

  // groups — все загруженные стаи; вызывается каждый кадр, тяжёлая часть реже
  return function behave(groups, dt) {
    const slow = (wait -= dt) <= 0;
    if (slow) wait = 0.4;
    const foxes = [], rabbits = [], shoals = [], hunters = [];
    for (const g of groups) {
      const name = g.sp.name;
      if (name === 'fox') foxes.push(...g.members);
      else if (name === 'rabbit') rabbits.push(...g.members);
      else if (SHOAL.includes(name)) { shoals.push(g); if (g.ball > 0) g.ball -= dt; }
      else if (HUNTERS.includes(name)) hunters.push(g);
    }
    for (const fox of foxes) chase(fox, rabbits, dt);
    if (!slow) return;
    for (const h of hunters) {
      let best = null, bestD = 30;
      for (const s of shoals) {
        const d = Math.hypot(s.cx - h.cx, s.cy - h.cy, s.cz - h.cz);
        if (d < 9) s.ball = 2.5;
        if (d < bestD) { best = s; bestD = d; }
      }
      // хищник подплывает к косяку, косяк никуда не девается
      if (best && bestD > 3) { h.hx += (best.cx - h.hx) * 0.08; h.hz += (best.cz - h.hz) * 0.08; }
    }
  };
}
