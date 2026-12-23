// Ходоки (олени, лисы, цапли, крабы, жуки, пауки), белки на стволах и птицы на ветках.
import { rand, clamp } from './life-species.js';
import { nextAct } from './life-acts.js';

export function createWalkers(world, fits) {
  const level = world.waterLevel;

  // ближайшая кромка воды рядом с домом стада — туда ходят пить
  function findWater(g) {
    for (let d = 6; d <= 36; d += 6) {
      for (let k = 0; k < 8; k++) {
        const u = k * 0.785, dx = Math.cos(u), dz = Math.sin(u);
        if (world.heightAt(g.hx + dx * d, g.hz + dz * d) >= level) continue;
        for (let back = d - 0.6; back > d - 7; back -= 0.6) {
          const x = g.hx + dx * back, z = g.hz + dz * back;
          if (world.heightAt(x, z) > level + 0.15) return { x, z, dir: Math.atan2(dx, dz) };
        }
      }
    }
    return false;
  }

  // новое занятие: куда идти и какая поза
  function choose(a) {
    const sp = a.sp, g = a.g;
    a.goal2 = null; a.drink = undefined;
    a.pose = a.do === 'graze' || a.do === 'sniff' ? -1 : 0;
    let x, z;
    if (a.do === 'drink') {
      if (!(g.water ??= findWater(g))) { a.do = 'graze'; a.pose = -1; return; }
      a.goal2 = { x: g.water.x + a.ox * 2, z: g.water.z + a.oz * 2, drink: g.water.dir };
      return;
    }
    if (a.do === 'move') { x = g.cx + rand(-1, 1) * sp.spread; z = g.cz + rand(-1, 1) * sp.spread; }
    else if (a.do === 'follow') {
      const m = g.members[0];
      x = (m && m !== a ? m.x : g.cx) + rand(-2.5, 2.5); z = (m && m !== a ? m.z : g.cz) + rand(-2.5, 2.5);
    } else return;
    if (fits(sp, world.heightAt(x, z))) a.goal2 = { x, z };
  }

  // шаг в сторону dir; false — туда нельзя
  function step(a, speed, dt) {
    const x = a.x + Math.sin(a.dir) * speed * dt, z = a.z + Math.cos(a.dir) * speed * dt, h = world.heightAt(x, z);
    if (!fits(a.sp, h)) return false;
    a.x = x; a.z = z; a.y = h;
    return true;
  }

  function walk(a, dt, t, player) {
    const sp = a.sp;
    let speed = 0, pose = 0;
    a.dir ??= rand(0, 6.28);
    if (a.fear > 0) {
      a.fear -= dt;
      a.dir = Math.atan2(a.fx, a.fz);
      speed = sp.flee; a.goal2 = null; a.wait = rand(1, 3);
    } else if (a.aim) {
      const dx = a.aim.x - a.x, dz = a.aim.z - a.z, d = Math.hypot(dx, dz);
      a.dir = Math.atan2(dx, dz);
      if (d > a.stop) speed = Math.min(sp.flee, a.pace + (d - a.stop) * 1.5);
    } else {
      let d = 99, rush = false;
      if (sp.name === 'deer' && player) {
        d = Math.hypot(player.x - a.x, player.z - a.z);
        rush = a.pd !== undefined && a.pd - d > 3.5 * dt && a.pd - d < 2;
        a.pd = d;
        a.shy -= dt;
      }
      if (d < 4.5 || (rush && d < 10)) { // явная угроза
        a.fear = rand(2, 3.5); a.fx = (a.x - player.x) / (d || 1); a.fz = (a.z - player.z) / (d || 1);
      } else if ((d < 9 || (rush && d < 22)) && !(a.shy > 0)) { // коротко взглянуть и вернуться к делам
        a.stare = rand(1.2, 2.5); a.shy = a.stare + rand(6, 12);
      }
      if (a.stare > 0) {
        a.stare -= dt;
        a.dir = Math.atan2(player.x - a.x, player.z - a.z);
      } else {
        if (nextAct(a, dt)) choose(a);
        if (a.goal2) {
          const dx = a.goal2.x - a.x, dz = a.goal2.z - a.z;
          if (Math.hypot(dx, dz) < 0.5) {
            a.drink = a.goal2.drink;
            if (a.drink !== undefined) { a.dir = a.drink; a.pose = -1; } else a.left = 0;
            a.goal2 = null;
          } else { a.dir = Math.atan2(dx, dz); speed = sp.speed; }
        } else {
          pose = a.pose && Math.sin(t * 0.5 + a.phase * 3) > -0.7 ? a.pose : 0;
          if (a.do === 'look') a.dir += Math.sin(t * 0.35 + a.phase * 5) * dt * 0.5;
        }
      }
    }

    if (speed > 0 && !step(a, speed, dt)) {
      a.dir += 1.9; a.goal2 = null; speed = 0;
      a.fx = Math.sin(a.dir); a.fz = Math.cos(a.dir);
    }
    a.act += ((speed > 0 ? clamp(speed / sp.speed, 0.6, 1.5) : pose) - a.act) * Math.min(1, dt * 4);
    // крабы ходят боком; стоящий сохраняет направление взгляда
    a.sink = (a.sink ?? 0) + ((a.do === 'lie' && !speed && !(a.stare > 0) && a.fear <= 0 ? 1 : 0) - (a.sink ?? 0)) * Math.min(1, dt * 1.5);
    if (a.sink > 0.01) a.y = world.heightAt(a.x, a.z) - a.sink * a.scale * (sp.name === 'deer' ? 0.6 : 0.2);

    const face = a.dir + (sp.side ? 1.5708 : 0), v = Math.max(speed, 0.001);
    a.vx = Math.sin(face) * v; a.vz = Math.cos(face) * v;
  }

  // белка: прыгает по земле, от испуга и иногда сама взбегает по стволу
  function climb(a, dt, player) {
    const t = a.tree;
    if (!t) return false;
    if (a.climb === undefined) {
      const scared = a.fear > 0 || (player && Math.hypot(player.x - a.x, player.z - a.z) < 7);
      if (a.jump > 0 || a.aim || (!scared && Math.random() > dt * 0.05)) return false;
      a.climb = 0; a.up = rand(2, 4.5); a.rest = rand(3, 9);
      a.side = Math.atan2(a.x - t.x, a.z - t.z);
      a.ground = world.heightAt(t.x, t.z);
    }
    a.fear = Math.max(0, a.fear - dt);
    const going = a.rest > 0 ? (a.climb < a.up ? 1 : 0) : -1;
    if (!going) a.rest -= dt;
    a.climb = clamp(a.climb + going * dt * 3, 0, a.up);
    const r = t.r * 0.85 + 0.05;
    a.x = t.x + Math.sin(a.side) * r; a.z = t.z + Math.cos(a.side) * r;
    a.y = a.ground + a.climb;
    a.vx = -Math.sin(a.side) * 0.01; a.vz = -Math.cos(a.side) * 0.01;
    a.tilt = going < 0 ? 1.45 : -1.45;
    a.act = going ? 0.5 : 0;
    if (going < 0 && a.climb <= 0) { a.climb = a.tilt = undefined; a.act = 0; a.wait = 1; }
    return true;
  }

  // птица на ветке: сидит, пока не спугнут, потом возвращается
  function perch(a, dt, player) {
    if (!a.roost) return false;
    if (a.perch) {
      const close = player && Math.hypot(player.x - a.x, player.y - a.y, player.z - a.z) < 13;
      if (close || a.fear > 0) {
        a.perch = null; a.calm = rand(15, 30);
        a.fear = Math.max(a.fear, rand(1.2, 2.5));
        const u = player ? Math.atan2(a.x - player.x, a.z - player.z) + rand(-0.8, 0.8) : rand(0, 6.28);
        a.fx = Math.sin(u); a.fz = Math.cos(u);
        a.vx = a.fx * 4; a.vy = 5; a.vz = a.fz * 4;
        return false;
      }
      a.act = -1;
      return true;
    }
    if (a.fear > 0 || (a.calm -= dt) > 0) return false;
    const dx = a.roost.x - a.x, dy = a.roost.y - a.y, dz = a.roost.z - a.z, d = Math.hypot(dx, dy, dz);
    if (d < 0.4) {
      a.perch = a.roost;
      Object.assign(a, { x: a.roost.x, y: a.roost.y, z: a.roost.z, vy: 0, act: -1 });
      return true;
    }
    const k = Math.min(6, 1 + d) / d;
    a.vx = dx * k; a.vy = dy * k; a.vz = dz * k;
    a.x += a.vx * dt; a.y += a.vy * dt; a.z += a.vz * dt;
    a.act = 1;
    return true;
  }

  return { walk, climb, perch };
}
