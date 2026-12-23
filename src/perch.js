// Посадка: куда опустился, туда и сел (ветка, ствол, камень, земля и свои точки зверя), ходьба по опоре, взлёт
import * as THREE from 'three';
import { normalAt } from './tumble.js';
import { nearestTree, nearestSolid } from './perch-surface.js';

const KEY = 'KeyB', PAUSE = 1.2, GHOST = 1.5; // с: не садиться после взлёта; не толкаться о крону
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const UP = new THREE.Vector3(0, 1, 0);
const dir = new THREE.Vector3(), up = new THREE.Vector3(), side = new THREE.Vector3(), cand = new THREE.Vector3();
const yawQ = new THREE.Quaternion(), surfQ = new THREE.Quaternion(), basis = new THREE.Matrix4(), IDENT = new THREE.Quaternion();

// Складывание крыльев подменой геометрии (размах = локальная X): 'tuck' прижимает к бокам, 'raise' поднимает над спиной
export function foldWings(object, on, style = 'tuck') {
  object.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const data = mesh.userData;
    if (!on) {
      if (data.open) { mesh.geometry.dispose(); mesh.geometry = data.open; data.open = null; }
      return;
    }
    mesh.skeleton?.pose(); // костям — исходную позу, миксер при animSpeed = 0 её не трогает
    if (data.open) return;
    data.open = mesh.geometry;
    const geo = mesh.geometry.clone();
    geo.morphAttributes = {};
    const p = geo.attributes.position;
    let half = 0;
    for (let i = 0; i < p.count; i++) half = Math.max(half, Math.abs(p.getX(i)));
    const w = half * (style === 'tuck' ? 0.14 : 0.04);
    let mid = 0, n = 0;
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < w) { mid += p.getY(i); n++; }
    mid /= n || 1;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), over = Math.abs(x) - w;
      if (over <= 0) continue;
      if (style === 'tuck') p.setXYZ(i, Math.sign(x) * (w + over * 0.08), lerp(p.getY(i), mid, 0.5), p.getZ(i) - over * 0.65);
      else p.setXYZ(i, Math.sign(x) * (w + over * 0.14), p.getY(i) + over * 0.98, p.getZ(i));
    }
    p.needsUpdate = true;
    mesh.geometry = geo;
  });
}

// Насколько низ туловища (лапы) ниже центра модели
export function measureDrop(object) {
  const v = new THREE.Vector3(), inv = new THREE.Matrix4(), points = [], size = new THREE.Vector3();
  object.updateWorldMatrix(true, true);
  inv.copy(object.matrixWorld).invert();
  object.traverse((mesh) => {
    if (!mesh.isMesh) return;
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
      // без скелета берём базовую позу: она же остаётся после складывания крыльев и не зависит от фазы взмаха
      if (mesh.isSkinnedMesh) mesh.getVertexPosition(i, v);
      else v.fromBufferAttribute(mesh.geometry.attributes.position, i);
      v.applyMatrix4(mesh.matrixWorld).applyMatrix4(inv);
      points.push(v.x, v.y, v.z);
      size.set(Math.max(size.x, Math.abs(v.x)), 0, Math.max(size.z, Math.abs(v.z)));
    }
  });
  let low = 0;
  for (let i = 0; i < points.length; i += 3) {
    if (Math.abs(points[i]) < size.x * 0.12 && Math.abs(points[i + 2]) < size.z * 0.3) low = Math.min(low, points[i + 1]);
  }
  return -low;
}

// Пока зверь сидит, крона его не выталкивает и не прижимает к нему камеру
function ghostsOf(world) {
  if (world.ghosts) return world.ghosts;
  const ghosts = new Set(), collide = world.collide, free = world.freeFraction;
  world.collide = (p, r) => (ghosts.has(p) ? false : collide(p, r));
  world.freeFraction = (from, to, pad) => (ghosts.has(from) && world.blocked(from, 0.05) ? 1 : free(from, to, pad));
  return (world.ghosts = ghosts);
}

/**
 * kinds: 'tree' | 'stone' | 'ground'; extra(pos, world) -> [{type, p, radius?}] — свои места зверя.
 * drop — от центра до лап (null: измерить по модели), touch — дистанция касания для автопосадки (0: нет),
 * hang — висеть под веткой, any — ходить по поверхности с любым наклоном, speed — шаг.
 * update() -> 'free' (летим как обычно) | 'held' (позой управляет perch) | 'left' (только что снялись)
 */
export function createPerch({ kinds = [], extra, range = 10, drop = null, touch = 0, hang = false, any = false, speed = 0.8, run = speed, roam = false }) {
  // roam: WASD относительно камеры. yaw ведёт камеру (state.quat), head — куда повёрнуто тело
  let head = 0;
  const gait = new THREE.Vector3(), want = new THREE.Vector3(), moveBy = new THREE.Vector3();
  let spot = null, t = 0, dur = 1, yaw = 0, hintAt = 0, hint = null, cool = 0, ghost = 0, last = null, foot = drop, held = null;
  const from = new THREE.Vector3(), fromQ = new THREE.Quaternion(), toQ = new THREE.Quaternion(), prev = new THREE.Vector3();
  const info = { spot: null, moving: false, still: 0, settled: false, water: false, note: '', tilt: new THREE.Quaternion(), fwd: new THREE.Vector3() };
  let tapped = false; // нажатие запоминаем: при редких кадрах короткий тап не теряется
  addEventListener('keydown', (e) => { if (e.code === KEY && !e.repeat) tapped = true; });

  // Ближайшее место на настоящей поверхности; auto — только то, чего зверь уже коснулся
  function find(pos, ctx, auto, radius) {
    const { world, scene } = ctx;
    const ground = world.heightAt(pos.x, pos.z), gap = pos.y - ground;
    let best = null;
    const offer = (s) => { if (s && (!best || s.dist < best.dist)) best = s; };
    const pressing = auto && world.blocked(pos, radius + 0.3); // упёрлись в крону — ветка чуть глубже
    const reach = auto ? (pressing ? Math.max(touch, 4) : touch) : Math.min(range, 8);
    if (kinds.includes('tree')) {
      offer(nearestTree(scene, pos, reach, (p, n) => (hang ? n.y < -0.25 : n.y > -0.3) && (!auto || p.y < pos.y + (hang ? 1.2 : 0.4))));
    }
    if (kinds.includes('stone') && !hang) offer(nearestSolid(world, scene, pos, auto ? touch : range));
    if (kinds.includes('ground') && ground > world.waterLevel && gap < (auto ? touch : range * 0.8)) {
      offer({ type: 'ground', point: new THREE.Vector3(pos.x, ground, pos.z), normal: normalAt(world, pos.x, pos.z).clone(), dist: Math.max(gap, 0) });
    }
    for (const s of extra?.(pos, world) ?? []) {
      const dist = pos.distanceTo(s.p);
      if (dist < (auto ? touch + 0.1 : range)) offer({ ...s, p: s.p.clone(), dist });
    }
    return best;
  }

  const NAMES = { tree: hang ? 'повиснуть на ветке' : 'сесть на дерево', stone: 'сесть на камень', ground: 'сесть на землю', flower: 'сесть на цветок', weed: 'спрятаться в водорослях', bottom: 'покопаться на дне', web: 'засесть в сети' };

  function show(text) {
    if (!hint) {
      hint = document.createElement('div');
      hint.style.cssText = 'position:fixed;left:50%;bottom:110px;transform:translateX(-50%);padding:3px 12px;border-radius:12px;background:rgba(0,0,0,.35);color:#fff;font:13px system-ui,sans-serif;pointer-events:none';
      document.body.appendChild(hint);
    }
    if (hint.textContent !== text) hint.textContent = text;
    hint.style.display = text ? '' : 'none';
  }

  // Добавляет «B — сесть» в список умений на полосе клавиш
  function skill() {
    const list = document.querySelector('#hk-skills .hk-items');
    if (!list || list.querySelector('[data-k="KeyB"]')) return;
    list.insertAdjacentHTML('beforeend', '<div class="hk-it"><span class="hk-kc" data-k="KeyB">B</span><span class="hk-cap">сесть</span></div>');
  }

  // Положение тела и наклон по нормали опоры; info.tilt — поворот модели относительно state.quat
  function seat(pos, k) {
    const { point, normal } = spot;
    if (!point) return;
    const steep = !hang && normal.y < 0.5;
    if (hang) up.copy(UP);
    else if (steep || any) up.copy(normal);
    else up.copy(UP).lerp(normal, 0.7).normalize();
    if (steep) { yaw = head = Math.atan2(-normal.x, -normal.z); dir.copy(UP); } // на стволе — головой вверх
    else { if (!roam) head = yaw; dir.set(Math.sin(head), 0, Math.cos(head)); }
    dir.addScaledVector(up, -dir.dot(up)).normalize();
    info.fwd.copy(dir);
    surfQ.setFromRotationMatrix(basis.makeBasis(side.crossVectors(up, dir), up, dir));
    yawQ.setFromEuler(euler.set(0, yaw, 0));
    info.tilt.copy(yawQ).invert().multiply(surfQ);
    if (k < 1) info.tilt.slerp(IDENT, 1 - k);
    if (hang) spot.p.copy(point).y -= foot;
    else spot.p.copy(point).addScaledVector(up, foot);
  }

  // Шаг по поверхности: вдоль ветки по её форме, по земле по уклону
  function walk(move, dt, ctx) {
    const { world, scene } = ctx, { point, normal } = spot;
    const steep = !hang && normal.y < 0.5, far = move.length();
    if (!far) return false;
    cand.copy(point).add(move);
    if (spot.type === 'ground') {
      if (world.heightAt(cand.x, cand.z) <= world.waterLevel) return false;
      point.set(cand.x, world.heightAt(cand.x, cand.z), cand.z);
      normal.lerp(normalAt(world, cand.x, cand.z), 1 - Math.exp(-10 * dt)).normalize();
      return true;
    }
    const q = spot.type === 'tree' ? nearestTree(scene, cand, 0.7, (p, n) => n.dot(normal) > 0.4)
      : nearestSolid(world, scene, cand, 0.7);
    if (!q || (!any && !steep && q.normal.y < 0.3)) return false; // дальше склон круче — не идём
    cand.addScaledVector(q.normal, -side.subVectors(cand, q.point).dot(q.normal));
    if (cand.distanceTo(point) < far * 0.2) return false;
    point.copy(cand);
    normal.lerp(q.normal, 0.3).normalize();
    return true;
  }

  // Ходьба относительно камеры: тело доворачивается по ходу, разгон и остановка за ~0,2 с
  function stroll(input, dt, ctx) {
    ctx.camera.getWorldDirection(want);
    const seen = Math.atan2(want.x, want.z);
    const base = Math.cos(seen - yaw) > 0.92 ? yaw : seen; // погоня отстаёт на пару градусов — не даём дрейфовать
    const f = input.forward, r = input.turn, len = Math.max(1, Math.hypot(f, r));
    want.set(Math.sin(base) * f - Math.cos(base) * r, 0, Math.cos(base) * f + Math.sin(base) * r)
      .multiplyScalar((input.boost ? run : speed) / len);
    gait.lerp(want, 1 - Math.exp(-15 * dt));
    if (gait.length() < 0.08) { gait.set(0, 0, 0); return 0; }
    const turn = Math.atan2(gait.x, gait.z) - head;
    head += Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - Math.exp(-14 * dt));
    return walk(moveBy.copy(gait).multiplyScalar(dt), dt, ctx) ? gait.length() : 0;
  }

  function leave(state) {
    if (roam && !(spot.normal && spot.normal.y < 0.5)) yaw = head; // взлёт туда, куда смотрит тело
    if (spot.normal && spot.normal.y < 0.5 && !hang) yaw = Math.atan2(spot.normal.x, spot.normal.z); // от ствола
    spot = info.spot = null;
    cool = PAUSE; ghost = GHOST;
    state.quat.setFromEuler(euler.set(0, yaw, 0));
    show('');
    return 'left';
  }

  return {
    info,
    get active() { return !!spot; },
    get yaw() { return yaw; },
    request() { tapped = true; }, // как нажатие B
    get foot() { return foot; },

    update(state, input, dt, ctx, canAuto = true) {
      const { world } = ctx, { pos } = state;
      const ghosts = ghostsOf(world), radius = 0.3;
      skill();
      let pressed = tapped && dt > 0;
      if (dt > 0) tapped = false;
      cool -= dt;

      if (!spot) {
        if (held && (ghost -= dt) <= 0 && !world.blocked(held, 0.6)) { ghosts.delete(held); held = null; }
        // скорость по смещению: вниз медленно — садимся сами
        let vy = 0, flat = 0;
        if (dt > 0) {
          if (last) { vy = (pos.y - prev.y) / dt; flat = Math.hypot(pos.x - prev.x, pos.z - prev.z) / dt; }
          prev.copy(pos); last = true;
        }
        const down = input.up < -0.3 || input.pitch < -0.3 || (vy < -0.2 && flat < 4);
        let found = null;
        if (dt && canAuto && touch && cool <= 0 && down && vy > -12 && vy < 0.3) found = find(pos, ctx, true, radius);
        if (!found && pressed) found = find(pos, ctx, false, radius);
        if (!found) {
          if ((hintAt -= dt) <= 0) {
            hintAt = 0.3;
            const near = find(pos, ctx, false, radius);
            show(near ? `B — ${NAMES[near.type]}` : '');
          }
          return 'free';
        }
        spot = info.spot = found;
        if (foot == null) foot = measureDrop(state.object);
        from.copy(pos);
        fromQ.copy(state.quat);
        yaw = head = euler.setFromQuaternion(state.quat).y;
        gait.set(0, 0, 0);
        spot.p ??= new THREE.Vector3();
        seat(pos, 0);
        toQ.setFromEuler(euler.set(0, yaw, 0));
        ghosts.add(held = pos);
        t = 0;
        dur = clamp(from.distanceTo(spot.p) / 6, 0.25, 1.2);
        info.still = 0;
        info.settled = false;
        pressed = false; // этим же нажатием не слезать
      }

      if (dt && (pressed || input.up > 0.5 || (spot.type === 'weed' && input.forward > 0.5))) return leave(state);

      if (t < 1) { // подлёт по дуге с мягким торможением
        t = Math.min(1, t + dt / dur);
        const k = smoothstep(t, 0, 1);
        seat(pos, k);
        pos.lerpVectors(from, spot.p, k);
        pos.y += Math.sin(Math.PI * k) * Math.min(0.4, from.distanceTo(spot.p) * 0.1);
        state.quat.slerpQuaternions(fromQ, toQ, k);
        state.speed = (1 - k) * 4;
        state.animSpeed = 1.6;
        show('');
        return 'held';
      }

      info.settled = true;
      const steep = spot.normal && !hang && spot.normal.y < 0.5;
      const free = roam && !steep && !!spot.point;
      yaw -= (steep || free ? 0 : input.turn * 1.8 * dt) + input.mouseX * 0.003;
      let moved = false, pace = 0;
      if (spot.point) {
        seat(pos, 1);
        if (free) moved = !!(pace = stroll(input, dt, ctx));
        else if (!hang) { // вдоль носа; на стволе A/D — вбок
          const go = input.boost ? run : speed;
          moveBy.copy(info.fwd).multiplyScalar(input.forward * go * dt);
          if (steep) moveBy.addScaledVector(side.crossVectors(up, info.fwd), -input.turn * go * dt);
          moved = walk(moveBy, dt, ctx);
          pace = moved ? go : 0;
        }
        seat(pos, 1);
        pos.copy(spot.p);
      } else if (spot.radius) { // цветок
        const step = input.forward * speed * dt;
        const x = pos.x + Math.sin(yaw) * step, z = pos.z + Math.cos(yaw) * step;
        if (Math.hypot(x - spot.p.x, z - spot.p.z) <= spot.radius) { pos.x = x; pos.z = z; moved = Math.abs(step) > 1e-4; }
        pos.y = spot.p.y;
        info.tilt.identity();
      } else pos.copy(spot.p);
      info.water = spot.type === 'ground'
        && world.heightAt(pos.x + Math.sin(head) * 1.4, pos.z + Math.cos(head) * 1.4) <= world.waterLevel;
      info.moving = moved;
      info.still = moved ? 0 : info.still + dt;
      state.speed = moved ? pace || speed : 0;
      state.quat.setFromEuler(euler.set(0, yaw, 0));
      show(info.note || (info.still < 4 ? 'B или Space — слезть' : ''));
      return 'held';
    },

    dispose(scene) {
      spot = info.spot = null;
      tapped = false; last = null; cool = 0; foot = drop;
      held = null; // позиция старого зверя из набора «призраков» никому больше не мешает
      hint?.remove();
      hint = null;
    },
  };
}
