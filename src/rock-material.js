// Материалы каменных чудес: трипланарный камень, растения, частицы, вода, лучи
import * as THREE from 'three';

export const time = { value: 0 }, light = { value: 1 };
export const BOB = 1.6, bobAt = (phase) => (phase ? Math.sin(time.value * 0.35 + phase) * BOB : 0);
const BOB_GLSL = `transformed.y += step(0.001, aBob) * sin(uTime * 0.35 + aBob) * ${BOB.toFixed(2)};`;

function texture(name, color) {
  const t = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/${name}.webp`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let maps;

// Против повтора: вторая выборка того же камня под другим углом и масштабом, пятнами по шуму
export const ANTI = `
const mat2 AR = mat2(0.8, 0.6, -0.6, 0.8);
float ahash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float anoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f *= f * (3.0 - 2.0 * f);
  return mix(mix(ahash(i), ahash(i + vec2(1, 0)), f.x), mix(ahash(i + vec2(0, 1)), ahash(i + 1.0), f.x), f.y);
}
float akey(vec2 uv) { return smoothstep(0.35, 0.65, anoise(uv * 1.7)); }
vec2 auv(vec2 uv) { return AR * uv * 0.73 + vec2(0.37, 0.61); }
vec3 anti(sampler2D t, vec2 uv) { return mix(texture2D(t, uv).rgb, texture2D(t, auv(uv)).rgb, akey(uv)); }
vec3 antiN(sampler2D t, vec2 uv) {
  vec3 a = texture2D(t, uv).xyz * 2.0 - 1.0, b = texture2D(t, auv(uv)).xyz * 2.0 - 1.0;
  b.xy = b.xy * AR; // наклон из повёрнутой выборки возвращаем в свои оси
  return mix(a, b, akey(uv));
}
`;

// local: текстура едет вместе с качающейся скалой; moss: мох на пологих гранях
// boulder: гладкие нормали и грязь снизу; fade: { focus, range } — исчезновение инстансов вдали
export function rockMaterial({ local = false, moss = 0.5, glow = false, boulder = false, fade = null } = {}) {
  maps ??= { map: texture('rock_color', true), nm: texture('rock_normal') };
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, side: boulder ? THREE.FrontSide : THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: time, uRock: { value: maps.map }, uRockN: { value: maps.nm } });
    if (fade) s.uniforms.uFocus = fade.focus;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute float aBob; attribute vec3 aGlow; uniform float uTime; varying vec3 vRP, vGlow; varying float vBase;
      ${fade ? 'uniform vec3 uFocus;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vGlow = aGlow;
      vBase = position.y;
      vec4 rp = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        rp = instanceMatrix * rp;
      #endif
      vRP = ${local ? 'position' : '(modelMatrix * rp).xyz'};
      ${local ? BOB_GLSL : ''}
      ${fade ? `transformed *= 1.0 - smoothstep(${(fade.range * 0.75).toFixed(1)}, ${fade.range.toFixed(1)}, distance(instanceMatrix[3].xz, uFocus.xz));` : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uRock, uRockN; varying vec3 vRP, vGlow; varying float vBase;
      ${ANTI}
      vec3 tri(sampler2D t, vec3 p, vec3 w) { return anti(t, p.zy) * w.x + anti(t, p.xz) * w.y + anti(t, p.xy) * w.z; }`)
      .replace('#include <map_fragment>', `
      vec3 rn = ${boulder ? 'normalize(inverseTransformDirection(vNormal, viewMatrix))' : 'normalize(cross(dFdx(vRP), dFdy(vRP)))'};
      vec3 rw = pow(abs(rn), vec3(4.0)); rw /= rw.x + rw.y + rw.z;
      vec3 fine = tri(uRock, vRP / ${boulder ? '2.6' : '6.0'}, rw), big = tri(uRock, vRP / 29.0, rw);
      diffuseColor.rgb *= (0.25 + fine * 2.2) * (0.55 + big * 1.5);
      // крупные пятна цвета: тёплые и холодные, светлые и тёмные
      float pa = anoise(vRP.xz * 0.09 + vRP.y * 0.07), pb = anoise(vRP.zy * 0.31 + vRP.x * 0.23);
      diffuseColor.rgb *= mix(vec3(0.78, 0.8, 0.84), vec3(1.2, 1.12, 1.0), pa) * (0.82 + 0.36 * pb);
      diffuseColor.rgb *= 0.86 + 0.28 * smoothstep(-0.3, 0.3, sin(vRP.y * 2.1 + big.r * 14.0));
      float mo = ${moss.toFixed(2)} * smoothstep(0.55, 0.9, rn.y) * smoothstep(0.08, 0.2, big.g + fine.g * 0.3);
      ${glow ? 'mo *= step(dot(vGlow, vec3(1.0)), 0.0005); // в гроте мох не растёт' : ''}
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.14, 0.025) * (0.6 + fine * 2.0), mo);
      ${boulder ? 'diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1))), diffuseColor.rgb, 0.35) * vec3(1.0, 1.0, 0.95); float grain = anoise(vRP.xz * 9.0 + vRP.y * 5.0) * anoise(vRP.zy * 23.0 + vRP.x * 17.0); float crack = 1.0 - smoothstep(0.0, 0.07, abs(anoise(vRP.xz * 1.6 + vRP.y * 1.9) - 0.5)); diffuseColor.rgb *= (0.72 + 1.1 * grain) * (1.0 - 0.45 * crack * pb); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.065, 0.11, 0.022) * (0.5 + 2.0 * grain), smoothstep(0.45, 0.85, rn.y) * smoothstep(0.45, 0.62, anoise(vRP.xz * 1.1 + 3.0))); float dirt = 1.0 - smoothstep(0.15, 0.85, vBase + (pb - 0.5) * 0.7); diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.085, 0.06, 0.032), vec3(0.04, 0.075, 0.016), smoothstep(0.4, 0.65, pa)) * (0.6 + fine * 2.5), dirt * 0.9);' : ''}`)
      .replace('#include <normal_fragment_maps>', `
      vec3 tx = antiN(uRockN, vRP.zy / ${boulder ? '2.6' : '6.0'}), ty = antiN(uRockN, vRP.xz / ${boulder ? '2.6' : '6.0'}),
        tz = antiN(uRockN, vRP.xy / ${boulder ? '2.6' : '6.0'});
      vec3 wn = normalize(rn + (vec3(0.0, tx.y, tx.x) * rw.x + vec3(ty.x, 0.0, ty.y) * rw.y + vec3(tz.xy, 0.0) * rw.z) * ${boulder ? '2.4' : '1.3'});
      normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${glow ? 'totalEmissiveRadiance += vGlow * (0.45 + 0.55 * fine);' : ''}`);
  };
  m.customProgramCacheKey = () => `rock${local}${moss}${glow}${boulder}${!!fade}`;
  return m;
}

export function leafMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute float aBob, aSway; uniform float uTime;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.x += sin(uTime * 1.3 + position.y * 0.25 + position.z) * aSway * 0.6;
      transformed.z += cos(uTime * 1.1 + position.y * 0.2 + position.x) * aSway * 0.4;
      ${BOB_GLSL}`);
  };
  return m;
}

const effect = (uniforms, vertexShader, fragmentShader, extra) => new THREE.ShaderMaterial({
  uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uTime: time, uLight: light, ...uniforms },
  vertexShader: `uniform float uTime; varying vec2 vUv;\n#include <fog_pars_vertex>\n${vertexShader}`,
  fragmentShader: `uniform float uTime, uLight; varying vec2 vUv;\n#include <fog_pars_fragment>\n${fragmentShader}`,
  transparent: true, depthWrite: false, fog: true, ...extra,
});
const NOISE = `float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
  float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.0-2.0*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}`;

// Клубы (пар, туман, капли): спрайты поднимаются на rise и тают
export function puffs(spots, { color = 0xffffff, size = 3, rise = 5, speed = 0.1, opacity = 0.3, grow = 1, self = 0 }) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(spots.flatMap((p) => [p.x, p.y, p.z]), 3));
  const mat = effect({ uColor: { value: new THREE.Color(color) } },
    `varying float vA;
    void main(){ float s = fract(sin(dot(position, vec3(12.9, 78.2, 37.7))) * 43758.5);
      float k = fract(uTime * ${speed.toFixed(3)} * (0.7 + s * 0.6) + s);
      vec3 p = position + vec3(sin(k * 4.0 + s * 9.0) * ${grow.toFixed(2)}, k * ${rise.toFixed(2)}, cos(k * 3.0 + s * 7.0) * ${grow.toFixed(2)});
      vA = smoothstep(0.0, 0.15, k) * (1.0 - smoothstep(0.6, 1.0, k));
      vec4 mvPosition = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition;
      gl_PointSize = min(300.0, ${size.toFixed(2)} * (0.6 + k * ${grow > 0 ? '0.9' : '0.0'}) * 700.0 / -mvPosition.z);
      #include <fog_vertex>
    }`,
    `uniform vec3 uColor; varying float vA;
    void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard;
      gl_FragColor = vec4(uColor * max(uLight, ${self.toFixed(2)}), (1.0 - d * d) * vA * ${opacity.toFixed(2)});
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`);
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}

// Водопады: струя от кромки (верх качается) до моря, расширяется и распадается; два слоя
export function falls(list) {
  const pos = [], uv = [], bob = [], N = 24, M = 6;
  for (const f of list) for (const layer of [0, 1]) {
    const at = (i, j) => {
      const v = i / N, side = (j / M) * 2 - 1, w = (1.4 + v * v * 10) * (layer ? 1.35 : 1);
      // середина струи выгнута наружу, чтобы сбоку она не выглядела лентой
      const out = Math.sqrt(v) * (7 + layer * 1.5) + (1 - side * side) * w * 0.35;
      pos.push(f.x + f.nx * out - f.nz * side * w, f.top * (1 - v * v * 0.35 - v * 0.65), f.z + f.nz * out + f.nx * side * w);
      uv.push(j / M + layer * 2, v); bob.push(v < 0.5 ? f.phase : 0);
    };
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
      for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) at(i + a, j + b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('aBob', new THREE.Float32BufferAttribute(bob, 1));
  return new THREE.Mesh(geo, effect({},
    `attribute float aBob; void main(){ vUv = uv; vec3 transformed = position; ${BOB_GLSL}
      vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0); gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
    `${NOISE}
    void main(){ float layer = step(1.5, vUv.x), x = vUv.x - layer * 2.0, v = vUv.y;
      float n = vn(vec2(x * 11.0 + layer * 7.0, v * 8.0 - uTime * 2.4)) * 0.6 + vn(vec2(x * 29.0, v * 24.0 - uTime * 4.6)) * 0.4;
      float edge = smoothstep(0.0, 0.35, x) * smoothstep(1.0, 0.65, x);
      float body = mix(0.55 + n * 0.55, smoothstep(0.3, 0.75, n), smoothstep(0.1, 0.9, v));
      float a = edge * body * (1.0 - v * 0.55) * (1.0 - layer * 0.55);
      gl_FragColor = vec4(mix(vec3(0.5, 0.74, 0.84), vec3(1.0), smoothstep(0.3, 0.8, n)) * uLight, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`, { side: THREE.DoubleSide }));
}

export function hotWater(radius) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(radius, 56), effect({},
    `varying vec3 vW; void main(){ vUv = uv; vW = (modelMatrix * vec4(position, 1.0)).xyz;
      vec4 mvPosition = viewMatrix * vec4(vW, 1.0); gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
    `varying vec3 vW; ${NOISE}
    void main(){ float d = length(vUv - 0.5) * 2.0;
      float n = vn(vW.xz * 0.45 + uTime * 0.25) + vn(vW.xz * 1.3 - uTime * 0.4) * 0.5;
      vec3 c = mix(vec3(0.0, 0.16, 0.24), vec3(0.05, 0.75, 0.66), smoothstep(0.1, 0.85, d + (n - 0.75) * 0.25));
      float fres = pow(1.0 - abs(normalize(cameraPosition - vW).y), 3.0);
      c = mix(c, vec3(0.75, 0.88, 0.95), fres * 0.6) + smoothstep(1.05, 1.3, n) * 0.25;
      gl_FragColor = vec4(c * max(uLight, 0.15), 0.9);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`, { side: THREE.DoubleSide, depthWrite: true }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

export function shaftMaterial() {
  return effect({},
    `void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
      #include <fog_vertex>
    }`,
    `void main(){ float a = 0.5 + 0.5 * sin(vUv.x * 44.0 + sin(vUv.x * 19.0 + uTime * 0.3) * 3.0);
      gl_FragColor = vec4(vec3(1.0, 0.92, 0.72) * uLight, a * vUv.y * smoothstep(0.0, 0.25, vUv.y) * 0.16);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`, { side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
}
