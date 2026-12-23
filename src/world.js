import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { patchSky } from './daytime-sky.js';
import { createWater } from './water.js';
import { size, waterLevel, lake, heightAt, waterDepth, biomeAt, makeTerrain } from './terrain.js';
import { createVegetation } from './vegetation.js';
import { makeCollider } from './collider.js';
import { createFlora } from './flora.js';

export { size, waterLevel, lake, heightAt };

// Дымка гуще у воды: общая правка чанков тумана, действует на все материалы с fog
const chunk = THREE.ShaderChunk;
chunk.fog_pars_vertex = chunk.fog_pars_vertex.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying float vFogY;');
chunk.fog_vertex = chunk.fog_vertex.replace('vFogDepth = - mvPosition.z;',
  'vFogDepth = - mvPosition.z;\n\tvFogY = cameraPosition.y + dot( viewMatrix[ 1 ].xyz, mvPosition.xyz );');
chunk.fog_pars_fragment = chunk.fog_pars_fragment.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying float vFogY;');
chunk.fog_fragment = chunk.fog_fragment.replace('gl_FragColor.rgb =',
  'if ( cameraPosition.y > 0.0 ) fogFactor = mix( fogFactor, 1.0, 0.3 * exp( - max( vFogY, 0.0 ) / 4.0 ) * smoothstep( fogNear * 0.3, fogFar * 0.4, vFogDepth ) );\n\tgl_FragColor.rgb =');

let seed = 7;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

function makeNormals(n = 256) {
  const data = new Uint8Array(n * n * 4);
  const waves = Array.from({ length: 24 }, () => ({
    kx: Math.round(random() * 16 - 8), kz: Math.round(random() * 16 - 8), p: random() * 6.283,
  }));
  const v = new THREE.Vector3();
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let dx = 0, dz = 0;
    for (const w of waves) {
      const len = Math.hypot(w.kx, w.kz) || 1;
      const c = Math.cos((w.kx * x + w.kz * y) / n * 6.283 + w.p) / len;
      dx += c * w.kx / len; dz += c * w.kz / len;
    }
    v.set(dx * 0.35, dz * 0.35, 1).normalize();
    data.set([(v.x + 1) * 127.5, (v.y + 1) * 127.5, (v.z + 1) * 127.5, 255], (y * n + x) * 4);
  }
  const t = new THREE.DataTexture(data, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export function createWorld(scene) {
  const sunDir = new THREE.Vector3().setFromSphericalCoords(1, THREE.MathUtils.degToRad(62), THREE.MathUtils.degToRad(140));
  patchSky();
  const sky = new Sky();
  sky.scale.setScalar(10000);
  sky.material.uniforms.sunPosition.value.copy(sunDir);
  scene.add(sky);
  scene.fog = new THREE.Fog(0xaecbe0, 100, 700);

  const sun = new THREE.DirectionalLight(0xffdfb0, 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { near: 1, far: 400 });
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.5;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0x8fbaff, 0x4a5236, 0.45));
  // fx.js берёт отсюда небо для карты окружения и солнце для лучей
  Object.assign(scene.userData, { sky, sunDir, shadowHalf: 35 });
  let shadowHalf = 0;

  const water = createWater(heightAt, waterLevel, sunDir, makeNormals());

  const vegetation = createVegetation(scene);
  scene.add(makeTerrain(), water);
  const flora = createFlora(scene, { heightAt, biomeAt, waterLevel, lake, size, sun: sunDir }, 3);
  flora.setDensity(0.55); // бюджет треугольников: AO рисует сцену второй раз

  return {
    heightAt, waterLevel, size, lake, sun, water, biomeAt, waterDepth,
    ...makeCollider(vegetation.obstacles),
    update(dt, focus) {
      vegetation.update(dt, focus);
      flora.update(dt, focus);
      water.material.uniforms.time.value += dt * 0.5;
      sun.target.position.copy(focus);
      sun.position.copy(focus).addScaledVector(sunDir, 150);
      // Чем меньше область тени, тем она чётче; высоко в полёте расширяется, чтобы захватить землю
      const base = scene.userData.shadowHalf;
      const half = Math.round(Math.max(base, base > 10 ? (focus.y - heightAt(focus.x, focus.z)) * 1.5 : 0) / 5) * 5;
      if (half !== shadowHalf) {
        shadowHalf = half;
        Object.assign(sun.shadow.camera, { left: -half, right: half, top: half, bottom: -half });
        sun.shadow.camera.updateProjectionMatrix();
        sun.shadow.normalBias = Math.max(0.02, half * 0.004);
      }
    },
  };
}
