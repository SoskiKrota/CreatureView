// Дом у каждого зверя: появление рядом, светящийся след по G, отдых и находки
import * as THREE from 'three';
import { HOMES, place } from '../places.js';
import { keys } from '../input.js';
import { makeHome, makeFind, glow, label, store, rnd, FIND_COLOR } from '../home-shapes.js';

// water: нужна глубина [мин, макс]; иначе суша. up: высота пола дома над землёй.
// back / rise: где появляется зверь относительно дома; yaw — куда он смотрит при появлении
const KINDS = {
  bird: { from: 14, up: 13, back: 14, rise: 1.6, yaw: 0.7, reach: 9 },
  fish: { from: 0, water: [5, 12], up: 0.1, back: 9, rise: 2.2, yaw: 0.7, reach: 5 },
  insect: { from: 8, up: 0, back: 1.6, rise: 0.8, yaw: 0, reach: 2.5 },
  bat: { from: 12, up: 4, back: 6, rise: 0.3, yaw: 0.7, reach: 6 },
  spider: { from: 24, up: 0, back: 2.6, rise: 0.2, yaw: 0.7, reach: 2.2 },
  cat: { from: 20, up: 0, back: 3, rise: 0.4, yaw: 0.7, reach: 2.5 },
  octopus: { from: 0, water: [4, 14], up: 0, back: 5.5, rise: 0.2, yaw: 0, reach: 4 },
  // папоротник укоренён и сам не дойдёт: вырастает прямо на своей поляне
  fern: { from: 34, up: 0, back: 1.5, rise: 0.3, yaw: 0, reach: 6 },
};
const TYPES = ['feather', 'shell', 'crystal'];
const TRAIL = 36, FINDS = 25;

const saved = store('creatureview.home', { taken: [], carried: [], placed: {} });
const homes = {}, finds = [], trail = [];
let text, info, veil, rest = null, gWas = false, clock = 0;

// ближайшая к центру точка, где выполняется test
function spiral(cx, cz, from, test) {
  for (let r = from; r < from + 90; r += 3) {
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2 + r, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (test(x, z)) return [x, z];
    }
  }
  return null;
}

function findHome(world, kind, def) {
  const k = KINDS[kind], at = place(HOMES[kind]);
  const sx = Math.sin(k.yaw) * k.back, sz = Math.cos(k.yaw) * k.back;
  const fine = (x, z) => {
    const h = world.heightAt(x, z), d = world.waterLevel - h;
    return k.water ? d >= k.water[0] && d <= k.water[1] : h > world.waterLevel + 1.2;
  };
  const probe = new THREE.Vector3();
  const floor = (x, z) => world.heightAt(x, z) + k.up;
  const spawnY = (x, z, y) => {
    const s = Math.max(world.heightAt(x, z) + 0.15, y + k.rise);
    return k.water ? Math.min(s, world.waterLevel - 0.6) : s;
  };
  const test = (x, z) => {
    if (!fine(x, z) || !fine(x - sx, z - sz)) return false;
    const y = floor(x, z), pad = (def?.radius ?? 0.6) + 1.6;
    // суша не должна резко перепадать между домом и местом появления
    if (!k.water && Math.abs(world.heightAt(x - sx, z - sz) - world.heightAt(x, z)) > 2.5) return false;
    return !world.blocked(probe.set(x, y + 0.6, z), 1.5)
      && !world.blocked(probe.set(x - sx, spawnY(x - sx, z - sz, y), z - sz), pad);
  };
  const [x, z] = spiral(at.x, at.z, k.from, test) ?? spiral(at.x, at.z, k.from, fine) ?? [at.x, at.z];
  const y = floor(x, z);
  return { pos: new THREE.Vector3(x, y, z), spawn: [x - sx, spawnY(x - sx, z - sz, y), z - sz] };
}

function decorate(kind) {
  const home = homes[kind], list = saved.data.placed[kind] ?? [];
  for (let i = home.shown; i < list.length; i++) {
    const item = makeFind(list[i]), a = i * 2.4, r = home.slots.r * (0.65 + 0.35 * ((i % 3) / 2));
    item.position.set(Math.cos(a) * r, home.slots.y + 0.12, Math.sin(a) * r);
    item.scale.setScalar(home.scale);
    home.group.add(item);
  }
  home.shown = list.length;
}

function scatter(ctx) {
  const { world, scene } = ctx, spots = [];
  // по паре рядом с каждым домом, остальные по всему острову
  for (const h of Object.values(homes)) {
    for (let i = 0; i < 2; i++) {
      const water = h.pos.y < world.waterLevel;
      const p = spiral(h.pos.x, h.pos.z, 9 + i * 14 + rnd() * 5, (x, z) => (world.heightAt(x, z) < world.waterLevel) === water);
      if (p) spots.push(p);
    }
  }
  while (spots.length < FINDS) {
    const x = (rnd() - 0.5) * 760, z = (rnd() - 0.5) * 760;
    if (world.heightAt(x, z) > -12) spots.push([x, z]);
  }
  spots.slice(0, FINDS).forEach(([x, z], id) => {
    const h = world.heightAt(x, z), under = h < world.waterLevel;
    const type = under ? 'shell' : h > 25 ? 'crystal' : h < 2.2 ? 'shell' : TYPES[id % 3];
    const obj = makeFind(type);
    obj.add(glow(FIND_COLOR[type], 1.4, 0.45));
    obj.position.set(x, h + 0.55, z);
    obj.visible = !saved.data.taken.includes(id);
    scene.add(obj);
    finds.push({ id, type, obj });
  });
}

function startRest(ctx, kind, active) {
  const hour = ctx.daytime?.hour ?? 12;
  rest = { t: 0, kind, hour: hour >= 6 && hour < 17 ? 18.5 : 7, from: active.state.pos.clone(), done: false };
  text.say(rest.hour > 12 ? 'Дома тепло. Отдых до вечера…' : 'Дома тихо. Сон до утра…', 5);
  ctx.audio.play('catch');
}

export default {
  init(ctx) {
    const { world, scene } = ctx;
    for (const [kind, k] of Object.entries(KINDS)) {
      const def = ctx.creatures.find((d) => d?.name === kind);
      const site = findHome(world, kind, def);
      if (def) def.spawn = site.spawn;
      const home = makeHome(kind, k.up);
      home.group.position.copy(site.pos);
      scene.add(home.group);
      homes[kind] = { ...home, pos: site.pos, shown: 0 };
      decorate(kind);
    }
    scatter(ctx);
    for (let i = 0; i < TRAIL; i++) {
      const s = glow(0xffe2a0, 0.5, 0);
      s.visible = false;
      scene.add(s);
      trail.push(s);
    }
    veil = document.createElement('div');
    veil.style.cssText = 'position:fixed;inset:0;background:#05070f;opacity:0;pointer-events:none;z-index:4';
    document.body.appendChild(veil);
    text = label('font-size:16px');
    info = label('opacity:0;font-size:13px');
    ctx.homes = homes;
  },

  input(dt, active, ctx) {
    if (!rest) return;
    const i = ctx.input;
    i.forward = i.turn = i.pitch = i.up = i.mouseX = i.mouseY = 0;
    i.boost = false;
  },

  update(dt, active, ctx) {
    text.tick(dt); info.tick(dt);
    clock += dt;
    for (const f of finds) {
      f.obj.rotation.y += dt;
    }
    if (!active || ctx.paused) return;
    const kind = active.def.name, home = homes[kind], pos = active.state.pos;
    const g = keys.has('KeyG'), pressed = g && !gWas;
    gWas = g;

    for (const f of finds) {
      if (!f.obj.visible || f.obj.position.distanceTo(pos) > (kind === 'bird' ? 3.5 : 1.8)) continue;
      f.obj.visible = false;
      saved.data.taken.push(f.id);
      saved.data.carried.push(f.type);
      saved.save();
      ctx.audio.play('catch');
      text.say({ feather: 'Перо. Отнести бы домой', shell: 'Ракушка для дома', crystal: 'Кристалл для дома' }[f.type]);
    }
    if (!home) return;
    const dist = Math.hypot(home.pos.x - pos.x, home.pos.y - pos.y, home.pos.z - pos.z);
    const near = dist < KINDS[kind].reach;

    if (near && saved.data.carried.length) {
      (saved.data.placed[kind] ??= []).push(...saved.data.carried);
      text.say(`Дом украшен: +${saved.data.carried.length}`);
      saved.data.carried = [];
      saved.save();
      decorate(kind);
    }
    if (pressed && near && !rest) startRest(ctx, kind, active);

    if (rest && rest.kind !== kind) { rest = null; veil.style.opacity = 0; }
    if (rest) {
      rest.t += dt;
      const t = rest.t;
      const to = home.pos.clone();
      to.y += home.slots.y + (kind === 'fish' ? 0.5 : kind === 'bird' ? 0.45 : 0.05);
      pos.lerpVectors(rest.from, to, THREE.MathUtils.smoothstep(t, 0, 1.5));
      active.state.speed = 0;
      active.state.object.position.copy(pos);
      veil.style.opacity = 0.85 * THREE.MathUtils.smoothstep(t, 1, 2.5) * (1 - THREE.MathUtils.smoothstep(t, 3.5, 5));
      if (!rest.done && t > 3) { ctx.daytime?.setHour(rest.hour); rest.done = true; }
      if (t > 5) rest = null;
    } else veil.style.opacity = 0;

    const show = g && !rest;
    if (show) {
      const carried = saved.data.carried.length;
      info.say(near ? 'Ты дома. G — отдохнуть' : `Дом — ${Math.round(dist)} м${carried ? ` · несёшь находок: ${carried}` : ''}`, 0.4);
    }
    // след: огоньки плывут от зверя к дому, не дальше 60 м
    const len = Math.min(dist, 60), level = ctx.world.waterLevel, wet = home.pos.y < level;
    const size = { insect: 0.1, spider: 0.14 }[kind] ?? 0.55;
    trail.forEach((s, i) => {
      s.visible = show && !near;
      if (!s.visible) return;
      const k = ((i + (clock * 2) % 1) / TRAIL) * (len / dist);
      s.position.lerpVectors(pos, home.pos, k);
      s.position.y += Math.sin(k * Math.PI) * Math.min(4, dist * 0.08);
      const floor = ctx.world.heightAt(s.position.x, s.position.z) + size;
      s.position.y = Math.max(s.position.y, floor);
      if (wet && pos.y < level) s.position.y = Math.min(s.position.y, Math.max(floor, level - 0.3));
      s.scale.setScalar(size);
      s.material.opacity = 0.9 * Math.sin((i + 1) / (TRAIL + 1) * Math.PI);
    });
    // маяк над домом, пока держат G
    home.beacon ??= (() => { const b = glow(0xffd070, 1, 0.7); ctx.scene.add(b); return b; })();
    home.beacon.visible = show;
    home.beacon.position.set(home.pos.x, home.pos.y + 2 + Math.min(20, dist * 0.06), home.pos.z);
    home.beacon.scale.setScalar(Math.max(size * 2, Math.min(14, dist * 0.04)));
  },
};
