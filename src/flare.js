import * as THREE from 'three';

// Текстуры рисуются на canvas: без файлов и сети
function makeTexture(draw) {
  const size = 128, c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const TEX = {
  // Мягкий ореол вокруг солнца
  halo: (g, s) => {
    const r = s / 2, gr = g.createRadialGradient(r, r, 0, r, r, r);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.3, 'rgba(255,255,255,0.45)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  },
  // Тонкие лучи-звёздочка
  star: (g, s) => {
    const r = s / 2;
    g.translate(r, r);
    for (let i = 0; i < 6; i++) {
      g.save(); g.rotate(i * Math.PI / 6 + 0.2);
      const gr = g.createLinearGradient(-r, 0, r, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0)');
      gr.addColorStop(0.5, 'rgba(255,255,255,1)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(-r, -s * 0.012, s, s * 0.024);
      g.restore();
    }
  },
  // Круглый блик с ярким ободком
  disc: (g, s) => {
    const r = s / 2, gr = g.createRadialGradient(r, r, r * 0.55, r, r, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.05)');
    gr.addColorStop(0.85, 'rgba(255,255,255,0.8)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(r, r, r, 0, Math.PI * 2); g.fill();
  },
  // Шестиугольная диафрагма с мягким краем
  hex: (g, s) => {
    const r = s / 2;
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      g.lineTo(r + r * 0.8 * Math.cos(a), r + r * 0.8 * Math.sin(a));
    }
    g.closePath();
    g.shadowColor = '#fff'; g.shadowBlur = s * 0.06;
    g.fillStyle = 'rgba(255,255,255,0.3)'; g.fill();
    g.lineWidth = s * 0.04; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.stroke();
  },
};

// Ореол, звезда, затем кружки и шестиугольники на линии солнце → центр → противоположная сторона.
// t: 0 — солнце, 1 — центр кадра; size: диаметр в половинах высоты кадра; op: непрозрачность; color.
const ITEMS = [
  ['halo', 0, 0.3, 0.3, 0xffe6c0],
  ['star', 0, 0.3, 0.4, 0xfff4e0],
  ['disc', 0.45, 0.08, 0.34, 0xffd08a],
  ['hex', 0.7, 0.13, 0.24, 0x9fd8ff],
  ['disc', 1.3, 0.18, 0.22, 0xb0ffd0],
  ['hex', 1.55, 0.09, 0.28, 0xffb0a0],
  ['disc', 1.85, 0.24, 0.18, 0x9fb8ff],
];

const DIST = 10; // глубина плоскости бликов перед камерой
const LAMBDA = 20; // скорость затухания: около 0.15 с до полной темноты

// Блики объектива: группа живёт в мире, каждый кадр выравнивается по камере
export function createFlare(scene, camera, world) {
  const maps = { halo: makeTexture(TEX.halo), star: makeTexture(TEX.star), disc: makeTexture(TEX.disc), hex: makeTexture(TEX.hex) };
  const group = new THREE.Group();
  group.frustumCulled = false;
  scene.add(group);
  const items = ITEMS.map(([kind, t, size, op, color]) => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: maps[kind], color, opacity: op, blending: THREE.AdditiveBlending,
      transparent: true, depthTest: false, depthWrite: false, fog: false,
    }));
    sprite.frustumCulled = false;
    sprite.renderOrder = 10;
    group.add(sprite);
    return { sprite, t, size, op };
  });

  const far = new THREE.Vector3(), ndc = new THREE.Vector3(), probe = new THREE.Vector3(), fwd = new THREE.Vector3();
  let level = 0, k = 1;

  // Холм (heightAt вдоль луча) или дерево/скала (freeFraction) перекрывают солнце
  function occluded(sunDir) {
    const p = camera.position;
    for (let i = 1; i <= 12; i++) {
      const s = i * 40;
      probe.set(p.x + sunDir.x * s, p.y + sunDir.y * s, p.z + sunDir.z * s);
      if (world.heightAt(probe.x, probe.z) > probe.y) return true;
    }
    probe.copy(p).addScaledVector(sunDir, 480);
    return world.freeFraction(p, probe, 0.3) < 1;
  }

  return {
    update(dt) {
      const { sunDir } = scene.userData;
      if (!sunDir) return;
      camera.updateMatrixWorld();
      camera.getWorldDirection(fwd);
      far.copy(camera.position).addScaledVector(sunDir, 2000);
      ndc.copy(far).project(camera);

      // Под водой, позади камеры и за краем кадра блики гаснут
      let target = 0;
      if (camera.position.y > world.waterLevel && fwd.dot(sunDir) > 0) {
        const edge = Math.max(Math.abs(ndc.x), Math.abs(ndc.y));
        const onScreen = 1 - THREE.MathUtils.smoothstep(edge, 0.9, 1.25);
        target = onScreen * (occluded(sunDir) ? 0 : 1);
      }
      level = THREE.MathUtils.damp(level, target, LAMBDA, dt);
      const a = level * k;
      group.visible = a > 0.002;
      if (!group.visible) return;

      // Группа следует за камерой, элементы лежат в её локальной плоскости
      group.position.copy(camera.position);
      group.quaternion.copy(camera.quaternion);
      const halfH = DIST * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      const halfW = halfH * camera.aspect;
      for (const it of items) {
        const x = ndc.x * (1 - it.t), y = ndc.y * (1 - it.t);
        it.sprite.position.set(x * halfW, y * halfH, -DIST);
        it.sprite.scale.setScalar(it.size * 2 * halfH);
        it.sprite.material.opacity = it.op * a;
      }
    },
    setStrength(v) { k = v; },
  };
}
