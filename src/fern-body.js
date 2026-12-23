import * as THREE from 'three';

// Вайя папоротника: одна геометрия, всё развёртывание в вершинном шейдере по росту g.
// Система вайи: +Z наружу от куста, +Y вверх, X вбок. aData = (s по черешку, тип 0|1, вдоль пёрышка, поперёк).
// aFrond (на экземпляр) = (рост, случайное число, начальный угол, увядание).
export function makeFrondGeometry(lo = false) {
  const pos = [], data = [];
  const vert = (x, y, z, s, type, u, v) => { pos.push(x, y, z); data.push(s, type, u, v); };

  // Черешок и жилка: трубка; x, y здесь единичный радиус
  const seg = lo ? 12 : 24, sides = lo ? 3 : 5;
  const ring = (i, j) => {
    const s = i / seg, a = (j / sides) * Math.PI * 2;
    vert(Math.cos(a), Math.sin(a), 0, s, 0, s, 0);
  };
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < sides; j++) {
      ring(i, j); ring(i, j + 1); ring(i + 1, j + 1);
      ring(i, j); ring(i + 1, j + 1); ring(i + 1, j);
    }
  }

  // Перья с перышками второго порядка; x, z в долях длины пера
  const pairs = lo ? 10 : 14, leaflets = lo ? 3 : 6;
  for (let k = 0; k < pairs; k++) {
    for (const side of [-1, 1]) {
      const s = 0.2 + 0.78 * ((k + (side > 0 ? 0.45 : 0)) / pairs);
      const pt = (x, z, u, v) => vert(x * side, 0, z, s, 1, u, v);
      const axis = (u) => u * 0.22 * u; // перо чуть загнуто к вершине
      for (const [a, b] of [[0, 0.5], [0.5, 1]]) {
        const w = (u) => 0.018 * (1 - u) + 0.004;
        pt(a, axis(a) - w(a), a, 0); pt(b, axis(b) - w(b), b, 0); pt(b, axis(b) + w(b), b, 0);
        pt(a, axis(a) - w(a), a, 0); pt(b, axis(b) + w(b), b, 0); pt(a, axis(a) + w(a), a, 0);
      }
      for (let i = 0; i < leaflets; i++) {
        const u = (i + 0.35) / leaflets;
        const len = (lo ? 0.3 : 0.19) * (1 - 0.75 * u), wid = (lo ? 0.75 : 0.62) / leaflets;
        for (const d of [-1, 1]) {
          const base = [u, axis(u)];
          const dx = 0.5, dz = d * 0.87; // пёрышко под углом к оси пера
          const at = (l, c) => [base[0] + dx * len * l - dz * wid * c * 0.55, base[1] + dz * len * l + dx * wid * c * 0.55];
          const p = (l, c) => { const [x, z] = at(l, c); pt(x, z, u, c); };
          p(0, -0.45); p(0.5, -0.95); p(1, 0); p(0, -0.45); p(1, 0); p(0, 0.45);
          if (!lo) { p(0, 0.45); p(1, 0); p(0.5, 0.95); }
        }
      }
      // остриё пера
      pt(0.86, axis(0.86) - 0.045, 0.9, -0.8); pt(1.12, axis(1.12), 1, 0); pt(0.86, axis(0.86) + 0.045, 0.9, 0.8);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aData', new THREE.Float32BufferAttribute(data, 4));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length), 3));
  return g;
}

const DEFORM = /* glsl */`
attribute vec4 aData;
attribute vec4 aFrond;
uniform float uTime;
varying vec4 vData;
varying vec3 vFrond;
vec3 gPos, gNor;

void frond() {
  float g = aFrond.x, seed = aFrond.y;
  float s = aData.x;
  float f = smoothstep(0.12, 1.0, g);
  float fe = 0.45 + 0.55 * f;
  float T = 12.0 * min(1.0, (1.0 - f) * 2.0);
  float L = mix(0.32, 1.0, smoothstep(0.0, 0.75, g)) * step(0.001, g);
  float th0 = aFrond.z + (1.0 - f) * (1.45 - aFrond.z);
  float arch = (1.25 + 0.5 * aFrond.w) * f;
  vec2 p = vec2(0.0); // (z, y) черешка
  float straight = min(s, fe);
  for (int i = 0; i < 6; i++) {
    float t = straight * (float(i) + 0.5) / 6.0;
    float th = th0 - arch * t * t;
    p += vec2(cos(th), sin(th)) * straight / 6.0;
  }
  float curled = max(s - fe, 0.0), span = max(1.0 - fe, 0.001);
  for (int i = 0; i < 20; i++) {
    float t = fe + curled * (float(i) + 0.5) / 20.0;
    float th = th0 - arch * t * t + T * pow(max(t - fe, 0.0) / span, 1.5);
    p += vec2(cos(th), sin(th)) * curled / 20.0;
  }
  float th = th0 - arch * s * s + T * pow(curled / span, 1.5);
  vec3 Tn = vec3(0.0, sin(th), cos(th));
  vec3 B = vec3(1.0, 0.0, 0.0);
  vec3 N = vec3(0.0, cos(th), -sin(th));
  vec3 c = vec3(0.0, p.y, p.x) * L;

  if (aData.y < 0.5) {
    float r = (0.011 * (1.0 - s) + 0.0016) * (1.0 + 0.5 * (1.0 - f));
    vec3 radial = B * position.x + N * position.y;
    gPos = c + radial * r;
    gNor = radial;
  } else {
    float open = smoothstep(-0.02, 0.2, fe - s);
    open = mix(0.11, 1.0, open) * mix(0.6, 1.0, f);
    float len = 0.27 * sin(3.14159 * (0.16 + 0.8 * s)) * (1.0 - 0.25 * s) * L * open;
    float side = sign(position.x), ax = abs(position.x);
    float a = (1.0 - open) * 1.3 + 0.08 - 0.25 * aFrond.w; // сложено / развёрнуто / увядшее
    vec3 lat = B * side * cos(a) + N * sin(a);
    float droop = (0.22 + 0.3 * aFrond.w) * ax * ax;
    gPos = c + lat * ax * len + Tn * (position.z + 0.22 * ax) * len - N * droop * len;
    gPos += N * 0.035 * len * sin(aData.w * 2.0 + position.z * 30.0);
    gNor = normalize(N * cos(a) - B * side * sin(a) + B * side * droop * 1.6 + Tn * 0.12 * aData.w);
  }
  // ветер: сильнее к вершине, перья дрожат отдельно
  float w = s * s * L;
  gPos.y += (sin(uTime * 1.1 + seed * 7.0) + 0.4 * sin(uTime * 2.7 + seed * 3.0 + s * 4.0)) * 0.025 * w;
  gPos.x += sin(uTime * 0.8 + seed * 11.0) * 0.035 * w;
  if (aData.y > 0.5) gPos.y += sin(uTime * 3.1 + s * 40.0 + position.x * 3.0) * 0.004 * abs(position.x);
  vData = aData;
  vFrond = vec3(g, f, aFrond.w);
}
`;

const PAINT = /* glsl */`
varying vec4 vData;
varying vec3 vFrond;
varying vec3 vTop;
varying vec3 vSunV;
uniform vec3 uSun;
uniform float uGlow;
`;

export function makeFrondMaterial() {
  const uniforms = { uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSun: { value: new THREE.Color() }, uGlow: { value: 1 } };
  const material = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide });
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = DEFORM + 'uniform vec3 uSunDir;\nvarying vec3 vTop;\nvarying vec3 vSunV;\n' + sh.vertexShader
      .replace('#include <beginnormal_vertex>', 'frond();\nvec3 objectNormal = gNor;')
      .replace('#include <begin_vertex>', `vec3 transformed = gPos;
        vTop = normalize((modelViewMatrix * instanceMatrix * vec4(gNor, 0.0)).xyz);
        vSunV = normalize((viewMatrix * vec4(uSunDir, 0.0)).xyz);`);
    sh.fragmentShader = PAINT + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        float leaf = step(0.5, vData.y);
        float under = step(dot(vTop, vViewPosition), 0.0);
        vec3 young = vec3(0.19, 0.36, 0.035), mature = vec3(0.038, 0.14, 0.018);
        vec3 col = mix(young, mature, smoothstep(0.35, 1.0, vFrond.x));
        col *= 0.85 + 0.3 * fract(sin(vData.x * 91.7) * 437.5);
        col = mix(col, col * 1.5 + vec3(0.025, 0.035, 0.0), under * 0.5);
        col = mix(col, vec3(0.22, 0.13, 0.02), vFrond.z * smoothstep(0.1, 0.9, vData.z + vData.x * 0.4));
        float vein = leaf * (1.0 - smoothstep(0.03, 0.22, abs(vData.w)));
        col = mix(col, col * 1.9 + 0.015, vein * 0.6);
        // спорангии снизу на зрелых вайях
        vec2 cell = vec2(fract(vData.z * 21.0) - 0.5, abs(vData.w) - 0.42);
        float sorus = leaf * under * smoothstep(0.85, 1.0, vFrond.x) * (1.0 - smoothstep(0.2, 0.34, length(cell * vec2(1.0, 1.3))));
        col = mix(col, vec3(0.2, 0.07, 0.006), sorus);
        // черешок и бурые чешуйки на завитке
        vec3 stem = mix(vec3(0.13, 0.19, 0.025), vec3(0.1, 0.045, 0.012), (1.0 - smoothstep(0.0, 0.35, vData.x)));
        float scales = step(0.55, fract(sin(floor(vData.x * 160.0) * 12.9898 + gl_FragCoord.x * 0.37) * 43758.5)) * (1.0 - vFrond.y);
        stem = mix(stem, vec3(0.24, 0.12, 0.025), scales);
        diffuseColor.rgb = mix(stem, col, leaf);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        // просвет: солнце за листом
        float back = pow(max(dot(normalize(-vViewPosition), vSunV), 0.0), 3.0);
        float thin = leaf * (1.0 - 0.8 * sorus) * (1.0 - 0.6 * vein);
        float side = abs(dot(normalize(vTop), vSunV));
        totalEmissiveRadiance += diffuseColor.rgb * vec3(1.5, 1.8, 0.5) * uSun * uGlow * thin * (0.08 + 0.9 * back) * (0.3 + 0.7 * side);`);
  };
  material.customProgramCacheKey = () => 'fern-frond';

  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = DEFORM + sh.vertexShader.replace('#include <begin_vertex>', 'frond();\nvec3 transformed = gPos;');
  };
  depth.customProgramCacheKey = () => 'fern-depth';
  return { material, depth, uniforms };
}

// InstancedMesh из вай: своя копия геометрии с атрибутом aFrond
export function makeFronds(count, lo, mats) {
  const geo = makeFrondGeometry(lo);
  const frond = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aFrond', frond);
  const mesh = new THREE.InstancedMesh(geo, mats.material, count);
  mesh.customDepthMaterial = mats.depth;
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.count = 0;
  return { mesh, frond };
}
