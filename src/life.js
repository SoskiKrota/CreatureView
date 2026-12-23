// Живность: ячейки 60x60 вокруг игрока, стаи, испуг, возвращение, настроения и ночь.
// Модели — life-shapes*.js, расселение — life-spawn.js, движение — life-move.js и life-walk.js.
import { createMesh } from './life-shapes.js';
import { SPECIES, KIN, rand, clamp, presence } from './life-species.js';
import { createMotion } from './life-move.js';
import { createSpawner } from './life-spawn.js';
import { createBehaviour } from './life-behave.js';

const CELL = 60, LOAD = 150, DROP = 200, FAR = 80, FAR_EVERY = 6, RESPAWN = 20;
const PALETTE = {
  butterfly: [[1, 0.5, 0.08], [0.25, 0.55, 1], [1, 0.95, 0.9], [1, 0.85, 0.1], [0.9, 0.2, 0.3]],
  reefFish: [[1, 0.45, 0.05], [1, 0.9, 0.1], [0.15, 0.5, 1], [0.95, 0.2, 0.45], [0.2, 0.9, 0.7], [0.6, 0.3, 1]],
};

function seeded(i, j) {
  let s = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ 0x5bd1e995) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createLife(scene, world) {
  const uTime = { value: 0 };
  const level = world.waterLevel;
  const { fits, limitY, updateGroup } = createMotion(world);
  const behave = createBehaviour();
  const fill = createSpawner(world, CELL, makeGroup, fits);
  const meshes = {};
  for (const [name, sp] of Object.entries(SPECIES)) {
    sp.name = name;
    scene.add((meshes[name] = createMesh(name, sp.cap, uTime)));
  }
  const cells = new Map(), byId = new Map(), dead = [], pets = new Set(), loners = [], loaded = [];
  let companions = [], kind = null, nextId = 1, frame = 0, prev = null, pace = 0, course = 0, night = 0;

  function addAnimal(g, x, z) {
    const sp = g.sp, gh = world.heightAt(x, z);
    if (!sp.orbit && !fits(sp, gh)) return;
    const tone = rand(0.75, 1.2), colors = PALETTE[sp.name];
    const tint = colors ? colors[(Math.random() * colors.length) | 0]
      : [tone * rand(0.9, 1.1), tone, tone * rand(0.88, 1.12)];
    const a = {
      id: nextId++, g, sp, x, z, y: 0, vx: rand(-1, 1), vy: 0, vz: rand(-1, 1), tint, gh,
      scale: sp.scale * rand(0.8, 1.25), phase: rand(0, 6.28), act: 1, age: 0, fear: 0, fx: 0, fz: 0,
      wait: rand(0.3, 3), jump: 0, from: null, to: null,
      ox: rand(-1, 1), oy: rand(-1, 1), oz: rand(-1, 1), tick: (Math.random() * 4) | 0, roll: rand(0, 0.95),
    };
    if (sp.type === 'ground' || sp.type === 'walk') { a.y = gh; a.act = 0; }
    else if (sp.type === 'float') a.y = level;
    else a.y = limitY(sp, g.cy + a.oy * sp.spread * 0.4, gh);
    g.members.push(a);
    byId.set(a.id, a);
  }

  function makeGroup(sp, x, z, count, rng = Math.random) {
    const gh = world.heightAt(x, z);
    let cy = level;
    if (sp.type === 'fish') cy = Math.max(gh + 0.6, level - 0.6 - rng() * Math.min(5, level - gh));
    else if (sp.type === 'fly') cy = Math.max(gh, level) + sp.h[0] + rng() * (sp.h[1] - sp.h[0]);
    else if (sp.type !== 'float') cy = gh;
    const g = { sp, cx: x, cy, cz: z, hx: x, hy: cy, hz: z, members: [], acc: 0, fade: 1 };
    for (let i = 0; i < count; i++) {
      let ax = x + (rng() - 0.5) * sp.spread * 2, az = z + (rng() - 0.5) * sp.spread * 2;
      // на узкой кромке воды разброс уводит из среды — тогда ставим в саму проверенную точку
      if (!sp.orbit && !fits(sp, world.heightAt(ax, az))) { ax = x; az = z; }
      addAnimal(g, ax, az);
    }
    return g;
  }

  // кит далеко в море и орёл над горой — всегда на месте
  function addLoner(name, x, z, height) {
    const g = makeGroup(SPECIES[name], x, z, 1);
    g.hy = height;
    for (const a of g.members) Object.assign(a, { ox: 0, oy: 0, roll: 0, scale: g.sp.scale, y: height });
    loners.push(g);
  }
  function addLoners() {
    addLoner('whale', -430, 420, level - 3);
    addLoner('eagle', -230, -200, world.heightAt(-230, -200) + 30);
  }
  addLoners();

  const forget = (g) => g.members.forEach((a) => byId.delete(a.id));

  function stream(focus) {
    const ci = Math.floor(focus.x / CELL), cj = Math.floor(focus.z / CELL);
    const n = Math.ceil(LOAD / CELL);
    for (const [key, c] of cells) {
      if (Math.hypot((c.i + 0.5) * CELL - focus.x, (c.j + 0.5) * CELL - focus.z) > DROP) {
        c.groups.forEach(forget);
        cells.delete(key);
      }
    }
    // не больше двух ячеек за кадр, ближние первыми; на старте — все сразу
    let budget = cells.size ? 2 : Infinity;
    for (let r = 0; r <= n && budget > 0; r++) {
      for (let i = ci - r; i <= ci + r && budget > 0; i++) {
        for (let j = cj - r; j <= cj + r && budget > 0; j++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
          const key = `${i},${j}`;
          if (cells.has(key) || Math.hypot((i + 0.5) * CELL - focus.x, (j + 0.5) * CELL - focus.z) > LOAD) continue;
          cells.set(key, { i, j, groups: fill(i, j, seeded(i, j)) });
          budget--;
        }
      }
    }
  }

  // точка для стаи сородичей рядом с игроком
  function anchor(sp, p) {
    for (let k = 0; k < 12; k++) {
      // в движении — впереди по курсу, стоя — где угодно
      const a = pace > 1 && k < 8 ? course + rand(-0.6, 0.6) : rand(0, 6.28), d = sp.type === 'fish' ? rand(4, 14) : sp.name === 'songbird' ? rand(8, 22) : rand(2, 9);
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (fits(sp, world.heightAt(x, z))) return { x, z, dx: x - p.x, dz: z - p.z };
    }
    return null;
  }

  function placeCompanion(c, p) {
    const at = anchor(c.sp, p);
    if (c.g) forget(c.g);
    c.g = null;
    if (!at) return;
    c.g = makeGroup(c.sp, at.x, at.z, c.sp.n);
    for (const a of c.g.members) a.roll = 0; // свои видны всегда
    c.g.fade = 0;
    c.dx = at.dx; c.dz = at.dz; c.dy = rand(-2, 2);
  }

  function updateCompanions(dt, player) {
    if (player.kind !== kind) {
      companions.forEach((c) => c.g && forget(c.g));
      kind = player.kind;
      companions = (KIN[kind] ?? []).flatMap(([name, n]) => Array.from({ length: n }, () => ({ sp: SPECIES[name], g: null, retry: 0 })));
    }
    const p = player.pos;
    // скорость и курс игрока по смещению: стая должна поспевать
    if (prev && dt > 0) {
      const x = p.x - prev.x, z = p.z - prev.z, v = Math.hypot(x, z) / dt;
      if (v < 60) pace += (v - pace) * Math.min(1, dt * 4);
      if (v > 1 && v < 60) course = Math.atan2(z, x);
    }
    prev = { x: p.x, z: p.z };
    for (const c of companions) {
      if (!c.g) {
        if ((c.retry -= dt) <= 0) { c.retry = 1; placeCompanion(c, p); }
        continue;
      }
      const g = c.g, lost = Math.hypot(g.cx - p.x, g.cz - p.z) > Math.min(c.sp.view * 0.8, 60);
      g.fade = clamp(g.fade + (lost ? -dt : dt), 0, 1);
      if (lost && !g.fade) { placeCompanion(c, p); continue; }
      // стая держится возле игрока, на близкой высоте
      const x = p.x + c.dx, z = p.z + c.dz, gh = world.heightAt(x, z);
      if (fits(c.sp, gh)) { g.hx = x; g.hz = z; }
      g.follow = Math.max(c.sp.flee, pace * 1.1);
      g.hy = limitY(c.sp, p.y + c.dy * (c.sp.name === 'songbird' ? 1 : 0.3), gh);
    }
  }

  // на виду ли особь в это время суток: 0..1
  const awake = (a) => clamp((presence(a.sp, night) - a.roll) * 8, 0, 1);

  // дописывает видимых в буферы экземпляров
  function draw(g, focus) {
    const sp = g.sp, mesh = meshes[sp.name], M = mesh.instanceMatrix.array, C = mesh.instanceColor.array;
    const A = mesh.geometry.attributes.aAnim.array;
    const flat = sp.type === 'float' || sp.type === 'ground' || sp.type === 'walk' || sp.upright;
    for (const a of g.members) {
      const n = mesh.count;
      if (n >= sp.cap) return;
      const d = Math.hypot(a.x - focus.x, a.y - focus.y, a.z - focus.z);
      // плавное появление: по расстоянию и по возрасту
      const s = a.scale * clamp((sp.view - d) / (sp.view * 0.25), 0, 1) * Math.min(1, a.age / 1.2) * g.fade * awake(a);
      if (s <= 0.001) continue;
      const h = Math.hypot(a.vx, a.vz), yaw = Math.atan2(a.vx, a.vz);
      const pitch = a.tilt ?? (flat || a.perch ? 0 : clamp(Math.atan2(-a.vy, h), -0.8, 0.8));
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sn = Math.sin(pitch), o = n * 16;
      M[o] = cy * s; M[o + 1] = 0; M[o + 2] = -sy * s; M[o + 3] = 0;
      M[o + 4] = sy * sn * s; M[o + 5] = cp * s; M[o + 6] = cy * sn * s; M[o + 7] = 0;
      M[o + 8] = sy * cp * s; M[o + 9] = -sn * s; M[o + 10] = cy * cp * s; M[o + 11] = 0;
      M[o + 12] = a.x; M[o + 13] = a.y; M[o + 14] = a.z; M[o + 15] = 1;
      C[n * 3] = a.tint[0]; C[n * 3 + 1] = a.tint[1]; C[n * 3 + 2] = a.tint[2];
      A[n * 2] = a.phase; A[n * 2 + 1] = a.act;
      mesh.count = n + 1;
    }
  }

  function respawn(dt, focus) {
    for (let i = dead.length - 1; i >= 0; i--) {
      if ((dead[i].t -= dt) > 0) continue;
      const sp = dead[i].sp, pool = [];
      for (const c of cells.values()) {
        for (const g of c.groups) if (g.sp === sp && Math.hypot(g.cx - focus.x, g.cz - focus.z) > 30) pool.push(g);
      }
      if (!pool.length) { dead[i].t = 2; continue; }
      const g = pool[(Math.random() * pool.length) | 0];
      addAnimal(g, g.cx + rand(-1, 1), g.cz + rand(-1, 1));
      dead.splice(i, 1);
    }
  }

  function detach(a) {
    a.g.members.splice(a.g.members.indexOf(a), 1);
  }

  // животное с настроением получает свою группу и переживает выгрузку ячеек
  function adopt(a) {
    if (pets.has(a.g)) return;
    detach(a);
    a.g = { sp: a.sp, cx: a.x, cy: a.y, cz: a.z, hx: a.x, hy: a.y, hz: a.z, members: [a], acc: 0, fade: 1 };
    pets.add(a.g);
  }

  function updatePets(dt, t, focus) {
    for (const g of pets) {
      const a = g.members[0];
      // отпущенный и далеко ушедший из виду — забывается
      if (!a || (!a.mood && Math.hypot(a.x - focus.x, a.z - focus.z) > DROP)) {
        forget(g);
        pets.delete(g);
        continue;
      }
      updateGroup(g, dt, t, focus);
      draw(g, focus);
    }
  }

  return {
    // player: { kind, pos } — необязателен
    update(dt, focus, player) {
      frame++;
      uTime.value += dt;
      const t = uTime.value, who = player?.pos ?? focus;
      stream(focus);
      respawn(dt, focus);
      for (const mesh of Object.values(meshes)) mesh.count = 0;
      if (player) updateCompanions(dt, player);
      loaded.length = 0;
      for (const c of cells.values()) loaded.push(...c.groups);
      behave(loaded, dt);
      // свои и приручённые первыми: им место в буфере гарантировано
      updatePets(dt, t, focus);
      for (const c of companions) {
        if (!c.g) continue;
        updateGroup(c.g, dt, t);
        draw(c.g, focus);
      }
      for (const g of loners) {
        updateGroup(g, dt, t);
        draw(g, focus);
      }
      let k = 0;
      for (const g of loaded) {
        g.acc += dt;
        const far = Math.hypot(g.cx - focus.x, g.cz - focus.z) > FAR;
        if (!far || (frame + k++) % FAR_EVERY === 0) { updateGroup(g, Math.min(g.acc, 0.2), t, who); g.acc = 0; }
        draw(g, focus);
      }
      for (const mesh of Object.values(meshes)) {
        mesh.visible = mesh.count > 0;
        if (!mesh.count) continue;
        for (const [attr, size] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3], [mesh.geometry.attributes.aAnim, 2]]) {
          attr.clearUpdateRanges();
          attr.addUpdateRange(0, mesh.count * size);
          attr.needsUpdate = true;
        }
      }
    },
    // ближайшее животное; dir (необязателен) — только впереди, kinds — массив названий видов, ok — доп. фильтр
    nearest(pos, dir, range = Infinity, kinds, ok) {
      let best = null, bestD = range;
      const len = dir ? Math.hypot(dir.x, dir.y, dir.z) || 1 : 1;
      for (const a of byId.values()) {
        if ((kinds && !kinds.includes(a.sp.name)) || !awake(a) || (ok && !ok(a))) continue;
        const x = a.x - pos.x, y = a.y - pos.y, z = a.z - pos.z, d = Math.hypot(x, y, z);
        if (d > bestD || (dir && (x * dir.x + y * dir.y + z * dir.z) / (len * (d || 1)) < 0.35)) continue;
        best = a; bestD = d;
      }
      return best && {
        id: best.id, kind: best.sp.name, dist: bestD,
        pos: pos.clone().set(best.x, best.y, best.z), vel: pos.clone().set(best.vx, best.vy, best.vz),
      };
    },
    // mood: 'follow' | 'flee' | 'curious' | null; target — Vector3 (хранится ссылка: двигайте его, зверь пойдёт следом)
    setMood(id, mood, target) {
      const a = byId.get(id);
      if (!a || a.sp.orbit) return false;
      a.mood = mood && target ? mood : null;
      a.target = a.mood ? target : null;
      a.was = a.aim = a.prey = null;
      if (a.mood) {
        a.perch = a.roost = a.tree = null;
        a.climb = a.tilt = undefined;
        a.jump = 0;
        a.roll = 0;
        adopt(a);
      } else if (pets.has(a.g)) {
        const g = a.g;
        Object.assign(g, { cx: a.x, cy: a.y, cz: a.z, hx: a.x, hy: a.y, hz: a.z });
      }
      return true;
    },
    // 0 — день, 1 — ночь
    setNight(v) {
      night = clamp(+v || 0, 0, 1);
    },
    remove(id) {
      const a = byId.get(id);
      if (!a) return false;
      byId.delete(id);
      detach(a);
      dead.push({ sp: a.sp, t: RESPAWN });
      return true;
    },
    // увёртка: резкий бросок в сторону (dx, dz — единичный вектор); общий scare его не перебивает
    dodge(id, dx, dz) {
      const a = byId.get(id);
      if (!a) return false;
      a.fear = 0.8; a.hold = uTime.value + 0.6;
      a.fx = dx; a.fz = dz;
      a.vx = dx * a.sp.flee; a.vz = dz * a.sp.flee;
      return true;
    },
    scare(pos, r) {
      for (const a of byId.values()) {
        if (a.hold > uTime.value || a.mood === 'follow' || a.mood === 'curious' || a.sp.orbit) continue;
        const x = a.x - pos.x, z = a.z - pos.z, d = Math.hypot(x, a.y - pos.y, z);
        if (d > r) continue;
        const h = Math.hypot(x, z) || 1;
        a.fear = rand(1.5, 2.8);
        a.fx = x / h + rand(-0.3, 0.3);
        a.fz = z / h + rand(-0.3, 0.3);
      }
    },
    dispose() {
      for (const mesh of Object.values(meshes)) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.dispose();
      }
      cells.clear(); byId.clear(); pets.clear(); loners.length = 0; companions = []; dead.length = 0; kind = null;
    },
  };
}
