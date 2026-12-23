import { dens as reefDens } from './plugins/underwater.js';

// Повадки осьминога по E: втиснуться в щель и выглядывать, поиграть с ракушкой.
const near = (list, pos, reach, at = (o) => o) => {
  let best = null;
  for (const o of list) {
    const p = at(o), d = Math.hypot(p.x - pos.x, p.z - pos.z);
    if (d < reach) { reach = d; best = o; }
  }
  return best;
};

export function makeHabits(world, water) {
  let mode = null, target = null, time = 0, squeeze = 0;
  function drop(body) {
    if (mode === 'shell') {
      water.root.attach(target);
      target.position.y = world.heightAt(target.position.x, target.position.z) + 0.04;
      target.rotation.set(0, target.rotation.y, 0);
    }
    mode = null;
  }
  return {
    get mode() { return mode; },
    // true — нажатие E потрачено на повадку
    press(state, body, height) {
      if (mode) { drop(body); return true; }
      if (height > 0.6) return false;
      const shell = near(water.shells, state.pos, 2, (m) => m.position);
      const den = near(water.dens, state.pos, 2.8) ?? near(reefDens, state.pos, 2.8);
      if (!shell && !den) return false;
      mode = shell ? 'shell' : 'den';
      target = shell ?? den;
      time = 0;
      if (shell) state.object.add(shell);
      return true;
    },
    stop: drop,
    // возвращает курс, если повадка его задаёт
    update(state, body, dt) {
      time += dt;
      squeeze += ((mode === 'den' ? 1 : 0) - squeeze) * (1 - Math.exp(-1.6 * dt));
      body.root.scale.set(1 - 0.35 * squeeze, 1 - 0.3 * squeeze, 1 - 0.25 * squeeze);
      body.root.position.z = 0;
      if (mode === 'den') {
        const k = 1 - Math.exp(-1.4 * dt);
        state.pos.x += (target.x - state.pos.x) * k;
        state.pos.z += (target.z - state.pos.z) * k;
        // выглядывает: высунулся, замер, спрятался
        const peek = Math.min(1, Math.max(0, Math.sin((time - 2.5) * 0.9)) * 1.8);
        body.root.position.z = (time > 2.5 ? peek * 0.7 : 0) - 0.2 * squeeze;
        return target.yaw;
      }
      if (mode === 'shell') {
        // перекатывает перед собой, иногда подбрасывает
        const toss = Math.max(0, Math.sin(time * 1.3)) ** 6;
        target.position.set(Math.sin(time * 2.1) * 0.35, 0.3 + toss * 0.9 + Math.sin(time * 4) * 0.06, 0.95);
        target.rotation.set(time * 1.7 + toss * 4, time * 0.9, Math.sin(time * 2.1) * 0.6);
      }
      return null;
    },
  };
}
