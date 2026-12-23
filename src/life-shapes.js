// Модели живности и вершинная анимация. Вперёд = +Z, единицы = метры.
// Атрибут aBend: вес движения вершины; aAnim (на экземпляр): x = фаза, y = активность
// (у ходоков: > 0 идёт, < 0 опускает голову).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as air from './life-shapes-air.js';
import * as land from './life-shapes-land.js';
import * as sea from './life-shapes-sea.js';

const f = (v) => v.toFixed(3);

// Движение: выполняется после begin_vertex, меняет transformed в локальных координатах экземпляра
const MOTION = {
  wing: (amp, freq) => `
    if (aBend > 0.5) {
      float a = sin(uTime * ${f(freq)} + aAnim.x) * ${f(amp)} * max(aAnim.y, 0.0) + 0.12 * (1.0 + min(aAnim.y, 0.0));
      float fold = clamp(-aAnim.y, 0.0, 1.0);
      transformed.z -= abs(transformed.x) * 0.7 * fold;
      transformed.x *= 1.0 - 0.78 * fold;
      transformed.y += abs(transformed.x) * sin(a);
      transformed.x *= cos(a);
    }`,
  fish: (amp, freq) => `
    float w = sin(transformed.z * 7.0 + uTime * ${f(freq)} * (0.6 + 0.4 * aAnim.y) + aAnim.x);
    transformed.x += w * ${f(amp)} * aBend * (0.6 + 0.4 * aAnim.y);`,
  duck: () => `
    transformed.z += sin(uTime * 2.3 + aAnim.x) * 0.035 * aBend;
    transformed.y += sin(uTime * 4.6 + aAnim.x) * 0.012 * aBend;`,
  hop: () => `
    float j = sin(3.14159 * aAnim.y);
    transformed.y *= 1.0 + sin(uTime * 3.0 + aAnim.x) * 0.02;
    if (aBend > 0.5) { transformed.z -= j * 0.13; transformed.y -= j * 0.04; }
    else if (aBend < -0.1) { transformed.z += j * 0.07; }
    transformed.z *= 1.0 + j * 0.15;`,
  // шаг ног и наклон шеи вокруг (ny, nz)
  walk: (freq, swing, hip, lift, ny, nz, down) => `
    if (aBend > 1.5) {
      float a = max(-aAnim.y, 0.0) * ${f(down)};
      vec2 p = vec2(transformed.z - ${f(nz)}, transformed.y - ${f(ny)});
      transformed.z = ${f(nz)} + p.x * cos(a) + p.y * sin(a);
      transformed.y = ${f(ny)} - p.x * sin(a) + p.y * cos(a);
    } else if (abs(aBend) > 0.5) {
      float go = clamp(aAnim.y, 0.0, 1.6), ph = uTime * ${f(freq)} + aAnim.x;
      float a = sin(ph + aBend * 1.5708) * ${f(swing)} * go, r = max(${f(hip)} - transformed.y, 0.0);
      transformed.z += sin(a) * r;
      transformed.y += (1.0 - cos(a)) * r + max(0.0, aBend * cos(ph)) * go * ${f(lift)} * clamp(r / ${f(hip)}, 0.0, 1.0);
    }`,
  // семенящие лапки краба, жука, паука
  skitter: (freq, amp) => `
    if (abs(aBend) > 0.5) {
      float s = sin(uTime * ${f(freq)} + aAnim.x + aBend * 1.5708) * clamp(aAnim.y, 0.0, 1.0);
      float k = clamp(abs(transformed.x) * 8.0 - 0.3, 0.0, 1.0);
      transformed.y += max(s, 0.0) * ${f(amp)} * k;
      transformed.z += s * ${f(amp)} * 0.7 * k;
    }`,
  ray: () => `
    float r = abs(transformed.x);
    transformed.y += sin(uTime * 2.6 - r * 2.5 + aAnim.x) * 0.3 * r * r * aBend;`,
  whale: () => `
    transformed.y += sin(transformed.z * 0.55 + uTime * 1.5 + aAnim.x) * 0.3 * aBend * aBend;`,
  jelly: () => `
    float p = sin(uTime * 2.2 + aAnim.x);
    if (aBend < 0.5) { transformed.xz *= 1.0 + 0.16 * p; transformed.y *= 1.0 - 0.14 * p; }
    else { transformed.x += sin(uTime * 2.2 + aAnim.x + transformed.y * 9.0) * 0.06 * -transformed.y * 2.0;
           transformed.xz *= 1.0 + 0.1 * p; }`,
};

function material(motion, uTime, look) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  if (look?.glow) mat.emissive.set(look.glow);
  if (look?.opacity) Object.assign(mat, { transparent: true, opacity: look.opacity, depthWrite: false });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = 'uniform float uTime;\nattribute float aBend;\nattribute vec2 aAnim;\nvarying float vPulse;\n' +
      s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vPulse = pow(0.5 + 0.5 * sin(uTime * 2.2 + aAnim.x * 3.0), 3.0);${motion}`);
    if (look?.pulse) s.fragmentShader = 'varying float vPulse;\n' + s.fragmentShader.replace(
      '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= 0.25 + 3.0 * vPulse;');
  };
  mat.customProgramCacheKey = () => `life:${motion}:${look?.pulse}`;
  return mat;
}

const SHAPES = {
  songbird: [air.songbird, MOTION.wing(1, 14)],
  gull: [air.gull, MOTION.wing(0.45, 4.5)],
  eagle: [air.eagle, MOTION.wing(0.3, 1.8)],
  bat: [air.bat, MOTION.wing(1.1, 17)],
  butterfly: [air.butterfly, MOTION.wing(1.15, 17)],
  dragonfly: [air.dragonfly, MOTION.wing(0.45, 60)],
  bee: [air.bee, MOTION.wing(0.7, 70)],
  firefly: [air.firefly, MOTION.wing(0.8, 40), { glow: 0xc8ff40, pulse: true }],
  duck: [land.duck, MOTION.duck()],
  frog: [land.frog, MOTION.hop()],
  rabbit: [land.rabbit, MOTION.hop()],
  squirrel: [land.squirrel, MOTION.hop()],
  deer: [land.deer, MOTION.walk(6.5, 0.42, 0.88, 0.08, 1.02, 0.4, 2.1)],
  fox: [land.fox, MOTION.walk(10, 0.55, 0.34, 0.05, 0.42, 0.26, 0.9)],
  heron: [land.heron, MOTION.walk(4, 0.35, 0.64, 0.12, 0.76, 0.1, 2.1)],
  crab: [land.crab, MOTION.skitter(17, 0.035)],
  beetle: [land.beetle, MOTION.skitter(20, 0.02)],
  spider: [land.spider, MOTION.skitter(15, 0.03)],
  fishSmall: [() => sea.fish(0x46809c, 0xe8eef0, 0x4a7890), MOTION.fish(0.09, 13)],
  fishMedium: [() => sea.fish(0xc05c1c, 0xf4d8a0, 0xb04820), MOTION.fish(0.08, 9)],
  fishLarge: [() => sea.fish(0x3c543c, 0xc8c8a8, 0x36442e), MOTION.fish(0.07, 5)],
  reefFish: [sea.reefFish, MOTION.fish(0.07, 11)],
  turtle: [sea.turtle, MOTION.wing(0.55, 2.2)],
  jellyfish: [sea.jellyfish, MOTION.jelly(), { glow: 0x6a2a70, opacity: 0.75 }],
  ray: [sea.ray, MOTION.ray()],
  whale: [sea.whale, MOTION.whale()],
};

export function createMesh(name, capacity, uTime) {
  const [build, motion, look] = SHAPES[name];
  const geo = mergeGeometries(build());
  const anim = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aAnim', anim);
  const mesh = new THREE.InstancedMesh(geo, material(motion, uTime, look), capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.name = `life-${name}`;
  return mesh;
}
