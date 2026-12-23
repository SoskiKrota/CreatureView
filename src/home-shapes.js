// Процедурные дома, находки, свечение и тихие надписи для плагинов home / secrets / social
import * as THREE from 'three';

let seed = 11;
export const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const between = (a, b) => a + rnd() * (b - a);

export function store(key, fallback) {
  let data = fallback;
  try { data = { ...fallback, ...JSON.parse(localStorage.getItem(key)) }; } catch { /* без хранилища */ }
  return { data, save() { try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* */ } } };
}

// Надписи: сверху по центру, не задевают HUD слева и клавиши снизу
let column = null;
export function label(style = '') {
  if (!column) {
    column = document.createElement('div');
    column.style.cssText = 'position:fixed;left:50%;top:58px;transform:translateX(-50%);width:min(460px,46vw);z-index:6;'
      + 'display:flex;flex-direction:column;gap:4px;align-items:center;text-align:center;pointer-events:none;color:#fff;'
      + 'font:14px/1.4 system-ui,sans-serif;text-shadow:0 0 5px #000,0 0 2px #000';
    document.body.appendChild(column);
  }
  const el = document.createElement('div');
  el.style.cssText = `transition:opacity .8s;opacity:0;${style}`;
  column.appendChild(el);
  let left = 0;
  return {
    say(text, sec = 4) {
      if (el.textContent !== text) el.textContent = text;
      el.style.opacity = 1; left = sec;
    },
    tick(dt) { if (left > 0 && (left -= dt) <= 0) el.style.opacity = 0; },
  };
}

let glowMap = null;
export function glow(color, size, opacity = 0.8) {
  if (!glowMap) {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    glowMap = new THREE.CanvasTexture(c);
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowMap, color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  s.scale.setScalar(size);
  return s;
}

export const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, ...extra });

export function mesh(group, geo, material, x = 0, y = 0, z = 0, s) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  if (s) m.scale.set(...s);
  group.add(m);
  return m;
}

const rockGeo = new THREE.IcosahedronGeometry(1, 0);
const stick = new THREE.CylinderGeometry(1, 1, 1, 5);
export const crystalGeo = new THREE.OctahedronGeometry(1, 0);

function rock(g, x, y, z, r, color = 0x6f6a66) {
  const m = mesh(g, rockGeo, mat(color), x, y, z, [r, r * between(0.7, 1.1), r]);
  m.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
}

function beam(g, a, b, r, material) {
  const d = new THREE.Vector3().subVectors(b, a);
  const m = mesh(g, stick, material, 0, 0, 0, [r, d.length(), r]);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
}
const v = (x, y, z) => new THREE.Vector3(x, y, z);

// Начало координат — пол дома; ground — высота опоры под домом (для гнезда и выступа)
const BUILD = {
  bird(g, ground) {
    const wood = mat(0x5a4330);
    beam(g, v(-3.2, -ground - 1, 0), v(-2.2, -1.2, 0), 0.55, wood);
    beam(g, v(-2.5, -2.2, 0), v(1.6, -0.45, 0), 0.22, wood);
    beam(g, v(-2.3, -1.4, 0), v(-3.6, 2.2, 0.8), 0.18, wood);
    for (let i = 0; i < 9; i++) mesh(g, rockGeo, mat(0x4e7a35), -3.6 + between(-1.2, 1.2), 2.4 + between(-0.6, 1), 0.8 + between(-1, 1), [0.9, 0.6, 0.9]);
    const twig = mat(0x8a6b42);
    for (let i = 0; i < 60; i++) {
      const a = rnd() * 6.28, b = a + between(0.6, 1.3), r = between(0.75, 1.15), y = between(-0.35, 0.15);
      beam(g, v(Math.cos(a) * r, y, Math.sin(a) * r), v(Math.cos(b) * r, y + between(-0.1, 0.15), Math.sin(b) * r), 0.035, twig);
    }
    mesh(g, new THREE.CircleGeometry(0.85, 14), mat(0xb99a62, { side: THREE.DoubleSide }), 0, -0.3, 0).rotation.x = -Math.PI / 2;
    for (const x of [-0.2, 0.15]) mesh(g, new THREE.SphereGeometry(0.15, 8, 6), mat(0xdfeee8), x, -0.14, x * 0.6, [1, 1.3, 1]);
    return { r: 0.9, y: -0.15 };
  },
  fish(g) {
    for (let i = 0; i < 16; i++) {
      const a = i / 16 * 6.28;
      if (a > 0.5 && a < 1.7) continue; // вход
      rock(g, Math.sin(a) * 2.4, 0.5, Math.cos(a) * 2.4, between(0.8, 1.3), 0x59635f);
      if (i % 2) rock(g, Math.sin(a) * 1.9, 1.8, Math.cos(a) * 1.9, between(0.7, 1), 0x4c5753);
    }
    rock(g, -0.3, 2.8, -0.5, 1.5, 0x4c5753);
    return { r: 1.3, y: 0.15 };
  },
  insect(g) {
    beam(g, v(0, 0, 0), v(0, 0.55, 0), 0.04, mat(0x3f7a2c));
    const petal = new THREE.SphereGeometry(1, 8, 6);
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * 6.28;
      const p = mesh(g, petal, mat(0xf29ac0), Math.cos(a) * 0.3, 0.62, Math.sin(a) * 0.3, [0.24, 0.035, 0.13]);
      p.rotation.set(0, -a, 0.4);
    }
    mesh(g, petal, mat(0xffd257, { emissive: 0x805500 }), 0, 0.57, 0, [0.16, 0.08, 0.16]);
    // крыша-колокольчик на изогнутом стебле
    beam(g, v(-0.35, 0, -0.2), v(-0.28, 1.25, -0.15), 0.025, mat(0x3f7a2c));
    mesh(g, new THREE.ConeGeometry(0.42, 0.3, 9, 1, true), mat(0x9a7ae0, { side: THREE.DoubleSide }), -0.05, 1.2, 0);
    return { r: 0.45, y: 0.62 };
  },
  bat(g, ground) {
    for (let y = -ground; y < 1.2; y += 1.1) rock(g, -2.4, y, 0, between(1.1, 1.5), 0x46434f);
    for (let x = -2; x < 1; x += 0.9) rock(g, x, 1.5 - x * 0.1, between(-0.3, 0.3), between(0.7, 1), 0x3e3b48);
    for (let i = 0; i < 6; i++) {
      const c = mesh(g, crystalGeo, mat(0x8fd8ff, { emissive: 0x2a6c99 }), -1.6 + between(-0.4, 0.8), -0.9 + between(-0.5, 0.5), between(-1, 1), [0.12, 0.4, 0.12]);
      c.rotation.set(rnd(), rnd(), rnd() - 0.5);
    }
    return { r: 0.8, y: 0.85 };
  },
  spider(g) {
    const wood = mat(0x4f3b2a), silk = new THREE.LineBasicMaterial({ color: 0xe8f0f5, transparent: true, opacity: 0.6 });
    const tips = [v(-0.9, 1.1, 0.1), v(0.9, 0.95, -0.2)];
    beam(g, v(-1, 0, 0), tips[0], 0.06, wood);
    beam(g, v(1, 0, -0.2), tips[1], 0.05, wood);
    const points = [];
    for (let i = 0; i < 90; i++) {
      const t = tips[i % 2], a = rnd() * 6.28, b = rnd() * 3.14;
      points.push(t, v(Math.sin(b) * Math.cos(a) * 0.32, 0.45 + Math.cos(b) * 0.25, Math.sin(b) * Math.sin(a) * 0.32));
    }
    g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), silk));
    mesh(g, new THREE.SphereGeometry(0.34, 10, 8), mat(0xf2f4f6, { transparent: true, opacity: 0.55, depthWrite: false }), 0, 0.45, 0, [1, 0.8, 1]);
    return { r: 0.6, y: 0.03 };
  },
  cat(g) {
    // лежанка: плетёный бортик и подушка
    const rim = mesh(g, new THREE.TorusGeometry(0.55, 0.16, 8, 20), mat(0x8a6038), 0, 0.15, 0);
    rim.rotation.x = Math.PI / 2;
    mesh(g, new THREE.SphereGeometry(0.52, 14, 8), mat(0xb8444a), 0, 0.08, 0, [1, 0.25, 1]);
    mesh(g, new THREE.SphereGeometry(0.14, 10, 8), mat(0xe8a23c), 0.95, 0.14, 0.4);
    return { r: 0.7, y: 0.25 };
  },
  octopus(g) {
    for (let i = 0; i < 7; i++) {
      const a = 2 + i / 7 * 4.2;
      rock(g, Math.sin(a) * 1.5, 0.35, Math.cos(a) * 1.5, between(0.55, 0.9), 0x7a5f66);
    }
    rock(g, 0, 1.45, -1, 0.9, 0x6d545c);
    const shell = new THREE.ConeGeometry(1, 1, 9);
    const colors = [0xffd6c0, 0xf6a5b8, 0xfff1d0, 0xc9b6ff];
    for (let i = 0; i < 26; i++) {
      const a = between(-1.1, 1.3), r = between(1.3, 3);
      const s = mesh(g, shell, mat(colors[i % 4]), Math.sin(a) * r, 0.08, Math.cos(a) * r, [0.14, 0.22, 0.14]);
      s.rotation.set(between(-1.4, 1.4), rnd() * 6, 0);
    }
    return { r: 1.8, y: 0.15 };
  },
  fern(g) {
    const leaf = new THREE.ConeGeometry(0.22, 1.6, 4), green = mat(0x4f8c34);
    for (let k = 0; k < 9; k++) {
      const a = k / 9 * 6.28, x = Math.sin(a) * 2.6, z = Math.cos(a) * 2.6;
      for (let i = 0; i < 6; i++) {
        const b = i / 6 * 6.28;
        const m = mesh(g, leaf, green, x + Math.sin(b) * 0.45, 0.55, z + Math.cos(b) * 0.45, [1, 1, 0.25]);
        m.rotation.set(Math.cos(b) * 0.7, 0, -Math.sin(b) * 0.7);
      }
    }
    return { r: 1.4, y: 0.1 };
  },
};

export function makeHome(kind, ground) {
  const group = new THREE.Group();
  const { r, y } = BUILD[kind](group, ground);
  const halo = glow(0xffd99a, kind === 'insect' || kind === 'spider' ? 1.2 : 3, 0.3);
  halo.position.y = y + (kind === 'insect' ? 0.2 : 0.6);
  group.add(halo);
  return { group, slots: { r, y }, scale: kind === 'insect' || kind === 'spider' ? 0.4 : 1 };
}

export const FIND_COLOR = { feather: 0x7ee0ff, shell: 0xffc2d4, crystal: 0xc7a0ff };
export function makeFind(type) {
  const g = new THREE.Group(), color = FIND_COLOR[type];
  const m = mat(color, { emissive: color, emissiveIntensity: 0.45, side: THREE.DoubleSide });
  if (type === 'feather') {
    mesh(g, new THREE.SphereGeometry(1, 8, 6), m, 0, 0, 0, [0.09, 0.3, 0.02]).rotation.z = 0.7;
  } else if (type === 'shell') {
    mesh(g, new THREE.ConeGeometry(0.18, 0.28, 9), m).rotation.z = 1.2;
  } else mesh(g, crystalGeo, m, 0, 0, 0, [0.13, 0.28, 0.13]);
  return g;
}
