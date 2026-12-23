// Картинка охоты: пуфы частиц, метка цели, цветы с нектаром, HUD.
import * as THREE from 'three';

const N = 150;
// цвета, разлёт, тяжесть (минус — вверх), торможение, жизнь, размер
const KINDS = {
  feather: { colors: [0xf4efe6, 0xc9b9a0, 0x8f7a63], v: 1.6, g: 0.7, drag: 2.5, life: 1.6, size: 0.16 },
  bubble: { colors: [0xe8f8ff, 0xbfe6ff], v: 1.2, g: -1.4, drag: 3, life: 1.2, size: 0.14 },
  pollen: { colors: [0xffe36b, 0xffc93a, 0xfff6c0], v: 0.9, g: 0.25, drag: 3, life: 1.1, size: 0.08 },
};

function dot(draw) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  draw(c.getContext('2d'));
  return new THREE.CanvasTexture(c);
}

function makePuffs(scene) {
  const tex = dot((g) => {
    const r = g.createRadialGradient(32, 32, 4, 32, 32, 31);
    r.addColorStop(0, '#fff'); r.addColorStop(0.6, '#fffc'); r.addColorStop(1, '#fff0');
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  });
  // у каждого вида свой пул: размер точки задаётся материалом
  const pools = Object.fromEntries(Object.entries(KINDS).map(([name, k]) => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(N * 3).fill(-1000), color = new Float32Array(N * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    const points = new THREE.Points(geo, new THREE.PointsMaterial({ size: k.size, map: tex, vertexColors: true, transparent: true, depthWrite: false }));
    points.frustumCulled = false;
    points.visible = false;
    scene.add(points);
    return [name, { k, points, pos, color, vel: new Float32Array(N * 3), life: new Float32Array(N), next: 0, live: 0 }];
  }));
  const col = new THREE.Color();
  return {
    burst(at, kind, count, size = 1) {
      const p = pools[kind], { k } = p;
      p.points.material.size = k.size * size;
      p.points.visible = true;
      p.live = k.life;
      for (let n = 0; n < count; n++) {
        const i = p.next = (p.next + 1) % N, o = i * 3;
        col.setHex(k.colors[n % k.colors.length]).toArray(p.color, o);
        for (let a = 0; a < 3; a++) {
          p.pos[o + a] = at.getComponent(a) + (Math.random() - 0.5) * 0.3 * size;
          p.vel[o + a] = (Math.random() - 0.5) * 2 * k.v * size;
        }
        p.life[i] = k.life * (0.6 + Math.random() * 0.4);
      }
      p.points.geometry.attributes.color.needsUpdate = true;
    },
    frame(dt) {
      for (const p of Object.values(pools)) {
        if (!p.points.visible) continue;
        const damp = Math.exp(-p.k.drag * dt);
        for (let i = 0; i < N; i++) {
          if (p.life[i] <= 0) continue;
          const o = i * 3;
          p.vel[o] *= damp; p.vel[o + 2] *= damp;
          p.vel[o + 1] = p.vel[o + 1] * damp - p.k.g * dt;
          for (let a = 0; a < 3; a++) p.pos[o + a] += p.vel[o + a] * dt;
          if ((p.life[i] -= dt) <= 0) p.pos[o + 1] = -1000;
        }
        p.points.geometry.attributes.position.needsUpdate = true;
        if ((p.live -= dt) <= 0) p.points.visible = false;
      }
    },
  };
}

// тонкое кольцо постоянного экранного размера поверх цели
function makeMark(scene) {
  const map = dot((g) => {
    g.strokeStyle = '#fff'; g.lineWidth = 3; g.shadowColor = '#000'; g.shadowBlur = 4;
    for (let i = 0; i < 4; i++) { g.beginPath(); g.arc(32, 32, 24, i * Math.PI / 2 + 0.3, i * Math.PI / 2 + 1.25); g.stroke(); }
  });
  const mark = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false, sizeAttenuation: false, fog: false, toneMapped: false }));
  mark.scale.setScalar(0.06);
  mark.visible = false;
  mark.renderOrder = 10;
  scene.add(mark);
  return mark;
}

const FLOWERS = 8, RING = 12, REFILL = 20;

// свои цветы с нектаром: немного, рядом с игроком
function makeFlowers(scene, world) {
  const group = new THREE.Group();
  const mk = (geo, color, emissive = 0) => {
    const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color, emissive, roughness: 0.7 }), FLOWERS);
    m.frustumCulled = false;
    group.add(m);
    return m;
  };
  const petals = new THREE.SphereGeometry(0.09, 12, 6).scale(1, 0.25, 1);
  const pp = petals.attributes.position;
  for (let i = 0; i < pp.count; i++) {
    const k = 0.75 + 0.25 * Math.cos(6 * Math.atan2(pp.getZ(i), pp.getX(i)));
    pp.setX(i, pp.getX(i) * k); pp.setZ(i, pp.getZ(i) * k);
  }
  petals.computeVertexNormals();
  const stems = mk(new THREE.CylinderGeometry(0.007, 0.01, 1, 5).translate(0, 0.5, 0), 0x3f7a2a);
  const heads = mk(petals, 0xd83a9a, 0x30081f);
  const hearts = mk(new THREE.SphereGeometry(0.028, 8, 6), 0xffc41f, 0x4a3000);
  const list = Array.from({ length: FLOWERS }, () => ({ pos: new THREE.Vector3(1e9, 0, 1e9), h: 0.5, empty: 0 }));
  const m = new THREE.Matrix4(), v = new THREE.Vector3(), s = new THREE.Vector3(), q = new THREE.Quaternion();
  const put = (mesh, i, x, y, z, sx, sy) => mesh.setMatrixAt(i, m.compose(v.set(x, y, z), q, s.set(sx, sy, sx)));
  function draw(i) {
    const f = list[i], { x, y, z } = f.pos, full = f.empty > 0 ? 0 : 1;
    put(stems, i, x, y - f.h, z, 1, f.h);
    put(heads, i, x, y, z, full ? 1 : 0.55, 1);
    put(hearts, i, x, y + 0.015, z, full, full); // выпитый цветок без серединки
    for (const mesh of [stems, heads, hearts]) mesh.instanceMatrix.needsUpdate = true;
  }
  function place(i, at, near) {
    const f = list[i];
    for (let k = 0; k < 10; k++) {
      const a = Math.random() * Math.PI * 2, d = near + Math.random() * (RING - near);
      const x = at.x + Math.cos(a) * d, z = at.z + Math.sin(a) * d, g = world.heightAt(x, z);
      if (g < world.waterLevel + 0.1) continue;
      f.h = 0.45 + Math.random() * 0.25; f.empty = 0;
      f.pos.set(x, g + f.h, z);
      draw(i);
      return;
    }
  }
  scene.add(group);
  return {
    group, list,
    frame(dt, at) {
      list.forEach((f, i) => {
        if (Math.hypot(f.pos.x - at.x, f.pos.z - at.z) > RING * 1.3) place(i, at, f.pos.x > 1e8 ? 1.2 : RING * 0.6);
        else if (f.empty > 0 && (f.empty -= dt) <= 0) place(i, at, 4);
      });
    },
    drink(f) { f.empty = REFILL; draw(list.indexOf(f)); },
  };
}

function makeHud() {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;left:12px;top:12px;z-index:5;pointer-events:none;display:none;font:13px/1.5 system-ui,sans-serif;color:#fff;text-shadow:0 0 4px #000';
  el.innerHTML = '<div style="width:120px;height:6px;border-radius:3px;background:#0006;overflow:hidden"><i style="display:block;height:100%;background:#ffc95a"></i></div><div></div>';
  document.body.appendChild(el);
  const bar = el.querySelector('i'), text = el.lastChild;
  let last = '';
  return {
    set(show, satiety = 0, count = 0, streak = 0, verb = 'Поймано') {
      const key = show ? `${Math.round(satiety * 100)}|${count}|${streak}|${verb}` : '';
      if (key === last) return;
      last = key;
      el.style.display = show ? 'block' : 'none';
      bar.style.width = `${Math.round(satiety * 100)}%`;
      text.textContent = `${verb}: ${count}${streak > 1 ? ` · серия ${streak}` : ''}`;
    },
  };
}

export function createHuntFx(scene, world) {
  return { puffs: makePuffs(scene), mark: makeMark(scene), flowers: makeFlowers(scene, world), hud: makeHud() };
}
