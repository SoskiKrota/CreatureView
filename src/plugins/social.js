// Общение: X — зов, сородичи пристраиваются, растёт дружба, друзья здороваются и ведут к тайникам
import * as THREE from 'three';
import { KIN } from '../life-species.js';
import { keys } from '../input.js';
import { label, store } from '../home-shapes.js';

// follow — летят/плывут следом; curious — подходят посмотреть
const WHO = {
  bird: { color: 0xfff0a0, follow: KIN.bird.map((k) => k[0]), curious: ['duck', 'butterfly'] },
  fish: { color: 0x80d8ff, follow: KIN.fish.map((k) => k[0]), curious: ['duck', 'frog'] },
  insect: { color: 0xffb0e0, follow: KIN.insect.map((k) => k[0]), curious: ['rabbit', 'firefly'] },
  bat: { color: 0xb8a0ff, follow: ['firefly'], curious: ['songbird', 'frog'] },
  spider: { color: 0xe8f4ff, follow: ['firefly'], curious: ['bee', 'frog', 'butterfly'] },
  octopus: { color: 0xff9a80, follow: ['fishSmall'], curious: ['fishMedium', 'fishLarge'] },
  cat: { color: 0xffc46b, follow: ['butterfly'], curious: ['bee', 'frog', 'rabbit'] },
  fern: { color: 0xa8ff90, follow: ['butterfly'], curious: ['rabbit', 'bee', 'frog'] },
};
const NAMES = {
  songbird: 'Птички', duck: 'Утки', fishSmall: 'Мальки', fishMedium: 'Рыбки', fishLarge: 'Большие рыбы', butterfly: 'Бабочки',
  dragonfly: 'Стрекозы', bee: 'Пчёлы', firefly: 'Светлячки', frog: 'Лягушки', rabbit: 'Кролики',
};
const SHY = ['fishSmall', 'butterfly', 'bee', 'firefly', 'frog', 'rabbit', 'songbird'];
const FRIEND = 40; // секунд рядом (с учётом числа соседей)

const saved = store('creatureview.friends', { score: {} });
const rings = [], company = new Map(); // id -> { kind, mode, t }
let text, xWas = false, wasBoost = false, greetIn = 6, saveIn = 5, lead = 0;
const target = new THREE.Vector3(), way = new THREE.Vector3();

// до count соседей нужных видов
function around(life, pos, kinds, range, count) {
  const out = [], seen = new Set();
  while (out.length < count) {
    const a = life.nearest(pos, null, range, kinds, (c) => !seen.has(c.id));
    if (!a) break;
    seen.add(a.id);
    out.push(a);
  }
  return out;
}

function join(list, mode, seconds) {
  for (const a of list) company.set(a.id, { kind: a.kind, mode, t: seconds });
}

function ring(pos, color, scale, delay) {
  let r = rings.find((q) => q.t >= 1);
  if (!r) return;
  r.t = -delay; r.scale = scale;
  r.mesh.position.copy(pos);
  r.mesh.material.color.set(color);
}

function call(ctx, kind, pos) {
  const who = WHO[kind], size = kind === 'insect' || kind === 'spider' ? 0.25 : 1;
  for (let i = 0; i < 3; i++) ring(pos, who.color, 9 * size, i * 0.18);
  ctx.audio.play('catch');
  const kin = around(ctx.life, pos, who.follow, 45, 18);
  join(kin, 'follow', 25);
  const guests = around(ctx.life, pos, who.curious, 30, 6);
  join(guests, 'curious', 10);
  const first = kin[0] ?? guests[0];
  text.say(first ? `${NAMES[first.kind]} услышали тебя` : 'Тихо… никого рядом', 3);
}

export default {
  init(ctx) {
    const geo = new THREE.TorusGeometry(1, 0.025, 6, 48);
    for (let i = 0; i < 9; i++) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      mesh.visible = false;
      ctx.scene.add(mesh);
      rings.push({ mesh, t: 1, scale: 1 });
    }
    text = label();
  },

  update(dt, active, ctx) {
    ctx.life.setNight?.(ctx.daytime?.night ?? 0);
    text.tick(dt);
    for (const r of rings) {
      if (r.t < 1) r.t += dt / 1.2;
      r.mesh.visible = r.t > 0 && r.t < 1;
      if (!r.mesh.visible) continue;
      r.mesh.scale.setScalar(0.1 + r.t * r.scale);
      r.mesh.quaternion.copy(ctx.camera.quaternion);
      r.mesh.material.opacity = 0.8 * (1 - r.t);
    }
    const x = keys.has('KeyX'), pressed = x && !xWas;
    xWas = x;
    if (!active || ctx.paused) return;
    const kind = active.def.name, pos = active.state.pos, who = WHO[kind], { life } = ctx;
    if (!who) return;
    if (pressed) call(ctx, kind, pos);

    // быстрый рывок пугает мелких спутников
    const boost = ctx.input.boost && !wasBoost;
    wasBoost = ctx.input.boost;
    if (boost) {
      for (const [id, c] of company) {
        if (!SHY.includes(c.kind) || (saved.data.score[c.kind] ?? 0) >= FRIEND) continue;
        life.setMood?.(id, 'flee', pos);
        company.delete(id);
      }
    }

    // друзья сами здороваются и иногда ведут к тайнику
    if ((greetIn -= dt) <= 0) {
      greetIn = 20;
      const friends = [...who.follow, ...who.curious].filter((s) => (saved.data.score[s] ?? 0) >= FRIEND);
      const near = friends.length ? around(life, pos, friends, 20, 5) : [];
      const secret = ctx.secrets?.nearest(pos);
      if (near.length) {
        join(near, 'follow', 14);
        lead = secret && Math.random() < 0.5 ? 14 : 0;
        ring(near[0].pos, who.color, 2, 0);
        text.say(lead ? `${NAMES[near[0].kind]} зовут за собой` : `${NAMES[near[0].kind]} узнали тебя`, 4);
      }
    }
    lead -= dt;
    target.copy(pos);
    const secret = lead > 0 && ctx.secrets?.nearest(pos);
    if (secret) target.addScaledVector(way.subVectors(secret, pos).normalize(), Math.min(9, secret.distanceTo(pos)));

    let close = false;
    for (const [id, c] of company) {
      c.t -= dt;
      if (c.t <= 0) { life.setMood?.(id, null); company.delete(id); continue; }
      life.setMood?.(id, c.mode, c.mode === 'follow' ? target : pos);
    }
    // дружба растёт, пока кто-то из знакомых видов рядом
    for (const a of around(life, pos, [...who.follow, ...who.curious], 7, 3)) {
      const s = saved.data.score, before = s[a.kind] ?? 0;
      s[a.kind] = before + dt * (company.has(a.id) ? 1 : 0.3);
      close = true;
      if (before < FRIEND && s[a.kind] >= FRIEND) text.say(`Теперь вы друзья: ${NAMES[a.kind].toLowerCase()}`, 5);
    }
    if (close && (saveIn -= dt) <= 0) { saveIn = 5; saved.save(); }
  },
};
