import * as THREE from 'three';
import { Water } from 'three/addons/objects/Water.js';
import { common, vertex, waveHeight } from './water-waves.js';
import { fragment } from './water-surface.js';

const AREA = 1200, RES = 1024, DEEP = 24;

const SHORE = 12; // метров: дальше расстояние до берега не различается

// R: глубина по heightAt (0 — берег, 1 — DEEP м). G: расстояние до суши (0..SHORE м).
// Пена считается по расстоянию: на широком мелководье одной глубины мало.
function bakeDepth(heightAt, level) {
  const data = new Uint8Array(RES * RES * 2);
  const dist = new Float32Array(RES * RES);
  for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) {
    const x = ((i + 0.5) / RES - 0.5) * AREA, z = ((j + 0.5) / RES - 0.5) * AREA;
    const depth = THREE.MathUtils.clamp((level - heightAt(x, z)) / DEEP, 0, 1);
    data[(j * RES + i) * 2] = depth * 255;
    dist[j * RES + i] = depth > 0 ? 1e9 : 0;
  }
  // Два прохода по соседям: приближённое расстояние в клетках
  const pass = (start, step) => {
    for (let n = 0, k = start; n < RES * RES; n++, k += step) {
      for (const [o, w] of [[1, 1], [RES, 1], [RES + 1, 1.414], [RES - 1, 1.414]]) {
        const q = k - step * o;
        if (q >= 0 && q < RES * RES) dist[k] = Math.min(dist[k], dist[q] + w);
      }
    }
  };
  pass(0, 1);
  pass(RES * RES - 1, -1);
  for (let k = 0; k < dist.length; k++) data[k * 2 + 1] = Math.min(dist[k] * AREA / RES / SHORE, 1) * 255;
  const t = new THREE.DataTexture(data, RES, RES, THREE.RGFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function createWater(heightAt, level, sunDir, normals) {
  // 240×240 узлов в квадрате -1..1; вершинный шейдер растягивает их вокруг камеры
  const water = new Water(new THREE.PlaneGeometry(2, 2, 240, 240), {
    textureWidth: 1024, textureHeight: 1024, waterNormals: normals,
    sunDirection: sunDir, sunColor: 0xffe2b8, distortionScale: 1.5, fog: true,
  });
  const m = water.material;
  m.uniforms.depthMap = { value: bakeDepth(heightAt, level) };
  m.uniforms.center = { value: new THREE.Vector2() };
  const head = common(AREA, DEEP, SHORE);
  m.vertexShader = vertex(head);
  m.fragmentShader = fragment(head);
  m.transparent = true;
  m.side = THREE.DoubleSide;
  water.frustumCulled = false;
  water.rotation.x = -Math.PI / 2;
  water.position.y = level;
  const reflect = water.onBeforeRender;
  water.onBeforeRender = (renderer, scene, camera) => {
    m.uniforms.center.value.set(Math.round(camera.position.x), Math.round(camera.position.z));
    reflect.call(water, renderer, scene, camera);
  };
  // Для качки: высота волны в точке, t в секундах. Физика игры по-прежнему считает уровень 0
  water.heightAt = (x, z, t = m.uniforms.time.value * 2) => level + waveHeight(x, z, t, level - heightAt(x, z));
  return water;
}
