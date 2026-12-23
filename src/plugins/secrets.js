// Открытие мест из PLACES и шесть тайников с загадками; за все — сияние и кит на горизонте
import * as THREE from 'three';
import { PLACES, place } from '../places.js';
import { keys } from '../input.js';
import { glow, label, store, mat, mesh, crystalGeo } from '../home-shapes.js';

const saved = store('creatureview.secrets', { places: [], solved: [] });
const SMALL = ['insect', 'spider', 'fern'];
const secrets = [], sky = [];
let title, hint, counter, whale, night = 0, clicked = false, was = {}, clock = 0, jump = 8;

// test(s, e) — условие разгадки; e: { pos, kind, d (до тайника), cry, call, speed, night, dt }
const DEFS = [
  { id: 'crystals', at: 'cave', dx: 9, dz: 9, color: 0x6fd8ff, riddle: 'Камни молчат, пока их не позовёт голос ночи.',
    done: 'Кристаллы запели в ответ', test: (s, e) => e.kind === 'bat' && e.cry && e.d < 25 },
  { id: 'flower', at: 'meadow', dx: -12, dz: 14, color: 0xfff0a8, riddle: 'Этот бутон ждёт, когда уснут пчёлы.',
    done: 'Ночной цветок раскрылся', test: (s, e) => e.night > 0.5 && e.d < 6 },
  { id: 'roots', at: 'tree', dx: -14, dz: -10, color: 0x9dffb0, riddle: 'Под корнями есть ход для тех, кто мал.',
    done: 'Под корнями горит тайный огонёк', test: (s, e) => SMALL.includes(e.kind) && e.d < 1.3 },
  { id: 'ribs', at: 'whale', dx: 6, dz: 6, color: 0xbfe4ff, riddle: 'Старые кости помнят того, кто не спешил уйти.',
    done: 'Эхо китовой песни', test: (s, e) => { s.wait = e.d < 6 ? s.wait + e.dt : 0; return s.wait > 6; } },
  { id: 'pearl', at: 'reef', dx: 14, dz: -10, color: 0xffd0ee, riddle: 'Жемчужина открывается тому, кто замер.',
    done: 'Жемчужина засияла', test: (s, e) => { s.wait = e.d < 4 && e.speed < 1.2 ? s.wait + e.dt : 0; return s.wait > 3; } },
  { id: 'organ', at: 'pillars', dx: 12, dz: 12, color: 0xffc070, riddle: 'Великан ждёт, чтобы его позвали. (X)',
    done: 'Орган отозвался', test: (s, e) => e.call && e.d < 40 },
];

const MODEL = {
  crystals(g) {
    for (let i = 0; i < 9; i++) {
      const c = mesh(g, crystalGeo, mat(0x55788c), Math.sin(i * 2.4) * i * 0.18, 0.5, Math.cos(i * 2.4) * i * 0.18, [0.2, 0.9 - i * 0.06, 0.2]);
      c.rotation.set(Math.sin(i) * 0.4, i, Math.cos(i) * 0.4);
    }
  },
  flower(g) {
    mesh(g, new THREE.CylinderGeometry(0.05, 0.08, 0.9), mat(0x3f7a2c), 0, 0.45, 0);
    g.userData.petals = Array.from({ length: 7 }, (_, i) => {
      const hinge = new THREE.Group();
      hinge.position.y = 0.95;
      hinge.rotation.y = i / 7 * Math.PI * 2;
      mesh(hinge, new THREE.SphereGeometry(1, 8, 6), mat(0xf4f0ff), 0, 0.28, 0.06, [0.14, 0.34, 0.04]);
      g.add(hinge);
      return hinge;
    });
  },
  roots(g) {
    for (let i = 0; i < 3; i++) {
      mesh(g, new THREE.TorusGeometry(1.1, 0.24, 6, 14, Math.PI), mat(0x4a3524), 0, -0.1, (i - 1) * 0.9, [1, 1 - i * 0.1, 1]);
    }
  },
  ribs(g) {
    for (let i = 0; i < 3; i++) mesh(g, new THREE.DodecahedronGeometry(0.4), mat(0xe8e0cc), Math.sin(i * 2.1) * 1.6, 0.25, Math.cos(i * 2.1) * 1.6);
  },
  pearl(g) {
    mesh(g, new THREE.SphereGeometry(0.9, 12, 6, 0, Math.PI * 2, Math.PI / 2), mat(0xb58a9c, { side: THREE.DoubleSide }), 0, 0.45, 0, [1, 0.45, 1]);
    mesh(g, new THREE.SphereGeometry(0.28, 14, 10), mat(0xfff6f2, { emissive: 0x554450 }), 0, 0.42, 0);
  },
  organ(g) {
    for (let i = 0; i < 5; i++) mesh(g, new THREE.CylinderGeometry(0.3, 0.35, 1, 6), mat(0x77706a), (i - 2) * 0.7, 0.6 + (i % 3) * 0.4, 0, [1, 1.2 + (i % 3) * 0.8, 1]);
  },
};

function makeSky(scene) {
  for (let i = 0; i < 3; i++) {
    const geo = new THREE.PlaneGeometry(900, 90, 60, 1);
    const p = geo.attributes.position;
    for (let k = 0; k < p.count; k++) p.setZ(k, Math.sin(p.getX(k) / 70 + i * 2) * 60);
    const ribbon = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color: [0x3cffa0, 0x4ac8ff, 0xa070ff][i], transparent: true, opacity: 0, fog: false,
      depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }));
    ribbon.visible = false;
    scene.add(ribbon);
    sky.push(ribbon);
  }
  whale = new THREE.Group();
  const skin = new THREE.MeshBasicMaterial({ color: 0x1d3550, fog: false });
  const ball = new THREE.SphereGeometry(1, 16, 10);
  mesh(whale, ball, skin, 0, 0, 0, [7, 8, 20]);
  mesh(whale, ball, skin, 0, 0, -22, [2.5, 2.5, 8]);
  mesh(whale, ball, skin, 0, 0, -30, [11, 1, 4]);
  whale.visible = false;
  scene.add(whale);
}

function reward(dt, ctx) {
  if (saved.data.solved.length < DEFS.length) return;
  const cam = ctx.camera.position;
  sky.forEach((r, i) => {
    r.visible = night > 0.2;
    r.material.opacity = night * (0.16 + 0.07 * Math.sin(clock * 0.6 + i * 2));
    r.position.set(cam.x + Math.sin(clock * 0.05 + i) * 60, 230 + i * 35, cam.z - 420 + i * 110);
  });
  if ((jump -= dt) > 0) return;
  const t = -jump / 4;
  if (t > 1) { jump = 20; whale.visible = false; return; }
  if (!whale.visible) {
    const a = Math.atan2(cam.z, cam.x) || 0;
    whale.userData.from = [Math.cos(a) * 640, Math.sin(a) * 640];
    whale.visible = true;
  }
  const [x, z] = whale.userData.from;
  whale.position.set(x, Math.sin(t * Math.PI) * 45 - 15, z + (t - 0.5) * 60);
  whale.rotation.x = (t - 0.5) * 2;
}

export default {
  init(ctx) {
    const { world, scene, renderer } = ctx;
    title = label('font-size:30px;font-weight:300;letter-spacing:3px');
    hint = label('font-style:italic');
    counter = document.createElement('div');
    counter.style.cssText = 'position:fixed;right:12px;top:42px;z-index:5;pointer-events:none;color:#fff;'
      + 'font:13px/1.5 system-ui,sans-serif;text-align:right;text-shadow:0 0 4px #000';
    document.body.appendChild(counter);
    for (const d of DEFS) {
      const at = place(d.at), x = at.x + d.dx, z = at.z + d.dz, group = new THREE.Group();
      MODEL[d.id](group);
      group.position.set(x, world.heightAt(x, z), z);
      const light = glow(d.color, 6, 0);
      light.position.y = 1;
      group.add(light);
      scene.add(group);
      secrets.push({ ...d, group, light, wait: 0, open: saved.data.solved.includes(d.id) ? 1 : 0 });
    }
    makeSky(scene);
    addEventListener('mousedown', (e) => { if (e.button === 0 && e.target === renderer.domElement) clicked = true; });
    ctx.secrets = {
      list: secrets,
      nearest: (pos) => secrets.filter((s) => !saved.data.solved.includes(s.id))
        .sort((a, b) => a.group.position.distanceTo(pos) - b.group.position.distanceTo(pos))[0]?.group.position,
    };
  },

  update(dt, active, ctx) {
    title.tick(dt); hint.tick(dt);
    clock += dt;
    night = ctx.daytime?.night ?? 0;
    for (const s of secrets) {
      const done = saved.data.solved.includes(s.id);
      if (done && s.open < 1) s.open = Math.min(1, s.open + dt / 2);
      s.light.material.opacity = s.open * (0.55 + 0.2 * Math.sin(clock * 2)) + (done ? 0 : 0.08);
      s.light.scale.setScalar(2 + s.open * 6);
      // ночной цветок живёт по ночам: днём снова складывается
      for (const p of s.group.userData.petals ?? []) p.rotation.x = 0.1 + s.open * (0.2 + night * 1.1);
    }
    const found = saved.data.places.length, solved = saved.data.solved.length;
    const text = `Места ${found}/${PLACES.length} · тайники ${solved}/${DEFS.length}`;
    if (counter.textContent !== text) counter.textContent = text;
    reward(dt, ctx);
    const cry = keys.has('KeyE'), call = keys.has('KeyX');
    const pressedCry = (cry && !was.cry) || clicked, pressedCall = call && !was.call;
    was = { cry, call };
    clicked = false;
    if (!active || ctx.paused) return;
    const pos = active.state.pos, kind = active.def.name;

    for (const p of PLACES) {
      if (saved.data.places.includes(p.id) || Math.hypot(pos.x - p.x, pos.z - p.z) > p.r) continue;
      if (p.y && Math.abs(pos.y - p.y) > p.r) continue;
      saved.data.places.push(p.id);
      saved.save();
      title.say(p.name, 5);
      ctx.audio.play('catch');
    }
    for (const s of secrets) {
      if (saved.data.solved.includes(s.id)) continue;
      const d = pos.distanceTo(s.group.position);
      const solvedNow = s.test(s, { pos, kind, d, dt, night, cry: pressedCry, call: pressedCall, speed: active.state.speed });
      if (!solvedNow) { if (d < 25) hint.say(s.riddle, 0.5); continue; }
      saved.data.solved.push(s.id);
      saved.save();
      ctx.audio.play('catch');
      const all = saved.data.solved.length === DEFS.length;
      hint.say(all ? 'Все тайники открыты. Посмотри ночью на небо и море' : s.done, 6);
      jump = 4;
    }
  },
};
