// Охота без крови: рывок (Shift) рядом с добычей впереди — поимка; бабочка пьёт нектар, зависнув у цветка.
import * as THREE from 'three';
import { createHuntFx } from '../hunt-fx.js';

const KEY = 'creatureview.hunt';
const INSECTS = ['butterfly', 'dragonfly', 'bee', 'firefly'];
const DEFAULT = { kinds: [...INSECTS, 'fishSmall'], radius: 1 };
const HUNTERS = {
  bird: { kinds: ['fishSmall', ...INSECTS], radius: 2.8 },
  fish: { kinds: ['fishSmall', ...INSECTS], radius: 1.5 },
  bat: { kinds: INSECTS, radius: 1.4 },
};
const SIGHT = 14, HUNGER = 1 / 120, MEAL = 0.25, STREAK_TIME = 30, DODGE = 0.7;
const SIP_TIME = 1.2, SIP_REACH = 0.3, HOVER = 0.6;

const cfg = { on: true };
try { cfg.on = localStorage.getItem(KEY) !== '0'; } catch { /* без хранилища */ }

let fx, satiety = 0, count = 0, streak = 0, since = 1e9, rest = 0, sip = 0, dodged = 0;
const fwd = new THREE.Vector3(), to = new THREE.Vector3(), aim = new THREE.Vector3();

function reward(ctx) {
  count++;
  streak = since < STREAK_TIME ? streak + 1 : 1;
  since = 0;
  satiety = Math.min(1, satiety + MEAL);
  ctx.audio.play('catch');
}

function nectar(ctx, state, dt) {
  const { pos } = state, { flowers, mark, puffs } = fx;
  let best = null, bestD = 3;
  for (const f of flowers.list) {
    if (f.empty > 0) continue;
    const d = f.pos.distanceTo(pos);
    if (d < bestD) { best = f; bestD = d; }
  }
  mark.visible = !!best;
  if (!best) { sip = 0; return; }
  mark.position.copy(best.pos);
  const flat = Math.hypot(best.pos.x - pos.x, best.pos.z - pos.z);
  if (flat > SIP_REACH || Math.abs(best.pos.y - pos.y) > SIP_REACH || state.speed > HOVER) { sip = 0; return; }
  // мягко держит над цветком, высоту ведёт сама бабочка
  const k = 1 - Math.exp(-3 * dt);
  pos.x += (best.pos.x - pos.x) * k;
  pos.z += (best.pos.z - pos.z) * k;
  mark.material.rotation += dt * 4;
  if ((sip += dt) < SIP_TIME) return;
  sip = 0;
  flowers.drink(best);
  puffs.burst(best.pos, 'pollen', 30, 0.3);
  reward(ctx);
}

function chase(ctx, name, state, dt) {
  const { pos } = state, { life, world, input } = ctx, level = world.waterLevel;
  const { kinds, radius } = HUNTERS[name] ?? DEFAULT;
  // птица достаёт рыбу только у поверхности, рыба — мошек только над водой
  const ok = (a) => (a.sp.type === 'fish'
    ? name !== 'bird' || a.y > level - 2
    : name !== 'fish' || (a.y > level - 0.1 && a.y < level + 4));
  fwd.set(0, 0, 1).applyQuaternion(state.quat);
  const prey = rest <= 0 ? life.nearest(pos, fwd, SIGHT, kinds, ok) : null;
  fx.mark.visible = !!prey;
  if (!prey) return;
  fx.mark.position.copy(prey.pos);
  if (!input.boost) return;

  to.copy(prey.pos).sub(pos).divideScalar(prey.dist || 1);
  const away = prey.vel.length() > 0.3 ? aim.copy(prey.vel).normalize().dot(to) : 0;
  const stealth = away > 0.5 || to.y < -0.4; // сзади или сверху
  const reach = radius * (stealth ? 1.25 : 1);

  if (!stealth && prey.id !== dodged && prey.dist < reach * 3 && prey.dist > reach * 1.3) {
    dodged = prey.id; // одна попытка увернуться на цель
    const h = Math.hypot(to.x, to.z) || 1, side = Math.random() < 0.5 ? 1 : -1;
    if (Math.random() < DODGE) life.dodge(prey.id, (-to.z / h) * side, (to.x / h) * side);
  }

  if (prey.dist < reach * 2.2) {
    // лёгкое притяжение на последних метрах, не под землю и не сквозь поверхность воды
    const wet = pos.y < level;
    pos.lerp(prey.pos, 1 - Math.exp(-3.5 * dt));
    let floor = world.heightAt(pos.x, pos.z) + 0.3;
    if (name !== 'fish') floor = Math.max(floor, level + 0.5);
    else if (wet && prey.pos.y < level) pos.y = Math.min(pos.y, level - 0.4);
    pos.y = Math.max(pos.y, floor);
  }

  if (pos.distanceTo(prey.pos) > reach) return;
  life.remove(prey.id);
  rest = 0.5;
  if (INSECTS.includes(prey.kind)) fx.puffs.burst(prey.pos, 'pollen', 30, name === 'bird' ? 1.5 : 1);
  else fx.puffs.burst(prey.pos, 'bubble', 40);
  if (name === 'bird') {
    fx.puffs.burst(pos, 'feather', 14);
    if (prey.pos.y < level) fx.puffs.burst(aim.set(prey.pos.x, level + 0.1, prey.pos.z), 'bubble', 30, 1.3);
  }
  reward(ctx);
}

export default {
  init(ctx) {
    fx = createHuntFx(ctx.scene, ctx.world);
    fx.flowers.group.visible = false;
    ctx.gui.add(cfg, 'on').name('Охота').onChange((on) => {
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* без хранилища */ }
    });
  },

  update(dt, active, ctx) {
    const on = cfg.on && !!active;
    const insect = on && active.def.name === 'insect';
    fx.flowers.group.visible = insect;
    if (!on) {
      fx.mark.visible = false;
      fx.hud.set(false);
      fx.puffs.frame(dt);
      return;
    }
    if (ctx.paused) return;
    const { state, def } = active;
    since += dt; rest -= dt;
    satiety = Math.max(0, satiety - HUNGER * dt);
    if (since > STREAK_TIME) streak = 0;
    if (insect) {
      fx.flowers.frame(dt, state.pos);
      nectar(ctx, state, dt);
    } else {
      // сытость чуть ускоряет рывок (до +12%)
      if (ctx.input.boost && satiety > 0) {
        state.pos.addScaledVector(fwd.set(0, 0, 1).applyQuaternion(state.quat).setY(0), state.speed * 0.12 * satiety * dt);
      }
      chase(ctx, def.name, state, dt);
    }
    fx.puffs.frame(dt);
    fx.hud.set(true, satiety, count, streak, insect ? 'Нектар' : 'Поймано');
  },
};
