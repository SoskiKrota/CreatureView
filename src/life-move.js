// Движение живности: стаи, полёт, плавание, прыжки и границы земля/вода.
import { rand, clamp } from './life-species.js';
import { createWalkers } from './life-walk.js';
import { moodStep } from './life-mood.js';
import { createBirds, isBird, nextAct } from './life-acts.js';

export function createMotion(world) {
  const level = world.waterLevel;

  // подходит ли точка для вида
  function fits(sp, h) {
    if (sp.type === 'fish') return h < level - sp.depth;
    if (sp.type === 'float') return h < level - 0.25;
    if (sp.band) return h > level + sp.band[0] && h < level + sp.band[1];
    return true;
  }

  const { walk, climb, perch } = createWalkers(world, fits);
  const ground = createBirds(world);

  // высота для летуна или рыбы, не выходящая за землю и поверхность
  function limitY(sp, y, gh) {
    const r = sp.scale * 0.2;
    if (sp.type === 'fish') return clamp(y, gh + r, Math.max(gh + r, level - r - 0.1));
    const base = Math.max(gh, level);
    return Math.max(y, base + Math.min(sp.h?.[0] ?? 0.3, 0.3));
  }

  function moveGroup(g, dt, t) {
    const sp = g.sp;
    const wx = g.hx + Math.sin(t * 0.11 + g.hx) * sp.spread * 2, wz = g.hz + Math.cos(t * 0.09 + g.hz) * sp.spread * 2;
    const dx = wx - g.cx, dz = wz - g.cz, d = Math.hypot(dx, dz);
    const max = (g.follow || (sp.speed ?? 1) * 0.6) * dt;
    const k = d > max ? max / d : 1;
    const x = g.cx + dx * k, z = g.cz + dz * k;
    if (sp.type === 'fly' || fits(sp, world.heightAt(x, z))) { g.cx = x; g.cz = z; }
    g.cy += clamp(g.hy - g.cy, -max, max);
  }

  // кит, орёл и чайки ходят широкими кругами
  function circle(a, dt, t) {
    const sp = a.sp, g = a.g, r = sp.orbit * (1 + a.ox * 0.4), w = sp.speed / r;
    const u = t * w + a.phase;
    a.x = g.hx + Math.cos(u) * r; a.z = g.hz + Math.sin(u) * r;
    a.vx = -Math.sin(u) * sp.speed; a.vz = Math.cos(u) * sp.speed;
    const y = sp.name === 'whale'
      ? level - 3.4 + Math.sin(t * 0.17) * 3 // всплывает спиной и уходит вглубь
      : g.hy + a.oy * 3 + Math.sin(t * 0.3 + a.phase) * 2;
    a.vy = dt > 0 ? clamp((y - a.y) / dt, -2, 2) : 0;
    a.y = y;
    if (a.back > 0) { // после земли плавно возвращается на круг
      a.back -= dt / 5; const k = Math.max(0, a.back);
      a.x += (a.sx - a.x) * k; a.y += (a.sy - a.y) * k; a.z += (a.sz - a.z) * k;
    }
    a.act = sp.name === 'whale' ? 1 : clamp(Math.sin(t * 0.5 + a.phase) * 1.5, 0.1, 1);
  }

  function swimOrFly(a, dt, t) {
    const sp = a.sp, g = a.g;
    let dx, dy, dz, speed;
    if (a.fear > 0) {
      a.fear -= dt;
      dx = a.fx; dz = a.fz; dy = sp.type === 'fish' ? -0.2 : 0.35; speed = sp.flee;
    } else if (g.ball > 0) {
      // косяк сбился в шар и крутится
      const u = a.phase + t * 2.2, v = Math.acos(clamp(a.oy, -1, 1)), r = sp.spread * 0.4;
      dx = g.cx + Math.sin(v) * Math.cos(u) * r - a.x;
      dz = g.cz + Math.sin(v) * Math.sin(u) * r - a.z;
      dy = g.cy + a.oy * r - a.y;
      speed = Math.min(sp.flee, 1 + Math.hypot(dx, dy, dz) * 3);
    } else {
      // цель = место в стае, кружащее вокруг центра
      const w = t * (sp.speed / sp.spread) * (sp.name === 'bat' ? 2.5 : 0.8) + a.phase;
      dx = g.cx + a.ox * sp.spread + Math.sin(w) * sp.spread * 0.6 - a.x;
      dz = g.cz + a.oz * sp.spread + Math.cos(w * 0.83) * sp.spread * 0.6 - a.z;
      dy = g.cy + a.oy * sp.spread * 0.3 + Math.sin(w * 1.7) * sp.spread * 0.1 - a.y;
      if (sp.name === 'bat') dy += Math.sin(t * 5 + a.phase * 2) * 2; // рваный полёт
      const d = Math.hypot(dx, dy, dz);
      speed = g.follow ? Math.min(g.follow * 1.2, g.follow * 0.8 + sp.speed * d / sp.spread)
        : Math.min(sp.flee, sp.speed * (0.5 + d / sp.spread));
    }
    const d = Math.hypot(dx, dy, dz) || 1, steer = Math.min(1, dt * (a.fear > 0 || g.ball > 0 ? 8 : 2.5));
    a.vx += ((dx / d) * speed - a.vx) * steer;
    a.vy += ((dy / d) * speed - a.vy) * steer;
    a.vz += ((dz / d) * speed - a.vz) * steer;
    const x = a.x + a.vx * dt, z = a.z + a.vz * dt;
    // высота земли пересчитывается раз в 4 шага, при испуге и у рыб — каждый (чтобы не въехать в берег)
    if (sp.type === 'fish' || a.fear > 0 || (a.tick++ & 3) === 0) {
      const gh = world.heightAt(x, z);
      if (sp.type === 'fish' && gh > level - sp.scale * 0.4 - 0.1) { a.vx *= -1; a.vz *= -1; a.fx *= -1; a.fz *= -1; return; }
      a.gh = gh;
    }
    a.x = x; a.z = z;
    const was = a.y;
    a.y = limitY(sp, a.y + a.vy * dt, a.gh);
    // птицы у земли не скользят: держатся от 0,5 м, после взлёта набирают высоту плавно
    if (isBird(sp)) a.y = Math.max(a.y, Math.min(Math.max(a.gh, level) + 0.5, was + 3 * dt));
    a.act = sp.name === 'songbird' && a.fear <= 0 ? clamp(Math.sin(t * 0.7 + a.phase) * 2 + 0.8, 0.05, 1) : 1;
  }

  function float(a, dt, t) {
    const sp = a.sp, g = a.g;
    let dx = g.cx + a.ox * sp.spread - a.x, dz = g.cz + a.oz * sp.spread - a.z, speed = sp.speed;
    if (a.fear > 0) { a.fear -= dt; dx = a.fx; dz = a.fz; speed = sp.flee; }
    const d = Math.hypot(dx, dz) || 1;
    speed *= a.fear > 0 ? 1 : Math.min(1, d);
    if (sp.name === 'duck') {
      nextAct(a, dt);
      const calm = a.fear > 0 ? 'move' : a.do;
      if (calm !== 'move') speed *= 0.05;
      a.tilt = calm === 'graze' ? 0.9 : 0;
    }
    a.vx += ((dx / d) * speed - a.vx) * Math.min(1, dt * 2);
    a.vz += ((dz / d) * speed - a.vz) * Math.min(1, dt * 2);
    const x = a.x + a.vx * dt, z = a.z + a.vz * dt;
    if (world.heightAt(x, z) < level - 0.2) { a.x = x; a.z = z; }
    else { a.vx *= -0.5; a.vz *= -0.5; a.fx *= -1; a.fz *= -1; }
    a.y = level + Math.sin(t * 2 + a.phase) * 0.015;
  }

  function hop(a, dt) {
    const sp = a.sp;
    if (a.fear > 0) { a.fear -= dt; a.wait = Math.min(a.wait, 0.05); }
    if (a.jump > 0) {
      a.jump = Math.min(1, a.jump + dt / sp.time);
      const [x0, y0, z0] = a.from, [x1, y1, z1] = a.to, k = a.jump;
      a.x = x0 + (x1 - x0) * k; a.z = z0 + (z1 - z0) * k;
      // дуга поверх прямой; не ниже земли на перегибах
      a.y = Math.max(y0 + (y1 - y0) * k + Math.sin(Math.PI * k) * sp.jump, world.heightAt(a.x, a.z));
      a.act = k;
      if (k === 1) { a.jump = 0; a.act = 0; a.wait = a.fear > 0 || a.aim ? 0.05 : rand(0.6, 4); }
      return;
    }
    let dir, len = sp.hop * (a.fear > 0 ? 1.6 : rand(0.6, 1));
    if (a.aim && a.fear <= 0) {
      const dx = a.aim.x - a.x, dz = a.aim.z - a.z, d = Math.hypot(dx, dz);
      dir = Math.atan2(dx, dz);
      if (d <= a.stop + 0.2) { a.vx = dx * 0.001; a.vz = dz * 0.001; return; }
      // догоняет длинными прыжками
      len = Math.min(d - a.stop, Math.max(sp.hop, a.pace * sp.time * 1.3));
      a.wait = 0;
    }
    if (a.fear > 0 || a.aim) a.tilt = 0;
    else {
      if (nextAct(a, dt)) a.wait = Math.min(a.wait, 0.3);
      a.tilt = a.do === 'graze' ? 0.3 : a.do === 'look' ? -0.35 : 0;
      if (a.do !== 'move') return;
      a.wait = Math.min(a.wait, 0.4);
    }
    if ((a.wait -= dt) > 0) return;
    if (dir === undefined) {
      dir = a.fear > 0 ? Math.atan2(a.fx, a.fz) : rand(0, 6.28);
      if (a.fear <= 0 && Math.hypot(a.x - a.g.hx, a.z - a.g.hz) > sp.spread) dir = Math.atan2(a.g.hx - a.x, a.g.hz - a.z);
    }
    for (let k = 0; k < 4; k++, dir += 1.6) {
      const x = a.x + Math.sin(dir) * len, z = a.z + Math.cos(dir) * len, h = world.heightAt(x, z);
      if (!fits(sp, h)) continue;
      a.from = [a.x, a.y, a.z]; a.to = [x, h, z];
      a.vx = x - a.x; a.vz = z - a.z; a.jump = 0.001;
      return;
    }
    a.wait = 0.5;
  }

  // player — позиция игрока (необязательна)
  function updateGroup(g, dt, t, player) {
    moveGroup(g, dt, t);
    for (const a of g.members) {
      a.age += dt;
      if (a.mood && moodStep(a, dt, limitY, world)) { if (a.gs) { a.gs = 0; a.tilt = undefined; } continue; }
      const type = a.sp.type;
      if (isBird(a.sp) && ground(a, dt, player)) continue;
      if (a.sp.orbit) circle(a, dt, t);
      else if (type === 'walk') walk(a, dt, t, player);
      else if (type === 'ground') { if (!climb(a, dt, player)) hop(a, dt); }
      else if (type === 'float') float(a, dt, t);
      else if (!perch(a, dt, player)) swimOrFly(a, dt, t);
    }
  }

  return { fits, limitY, updateGroup };
}
