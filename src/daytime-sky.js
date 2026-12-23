import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

// Свой шейдер неба вместо атмосферной модели Sky: градиент, облака, заря. Горизонт равен цвету тумана.
// Подменяется общий Sky.SkyShader, поэтому та же картинка попадает в карту окружения (light.js).
const skyFragment = /* glsl */`
uniform vec3 sunPosition, uHorizon;
uniform float cloudCoverage, cloudTime, showSunDisc;
varying vec3 vWorldPosition;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}
float fbm(vec2 p, int octaves) {
  float sum = 0.0, a = 0.5;
  for (int i = 0; i < octaves; i++) {
    sum += a * noise(p);
    p = mat2(1.6, 1.2, -1.2, 1.6) * p;
    a *= 0.5;
  }
  return sum;
}

void main() {
  vec3 d = normalize(vWorldPosition - cameraPosition);
  vec3 sun = normalize(sunPosition);
  float up = max(d.y, 0.0), mu = max(dot(d, sun), 0.0);
  float day = smoothstep(-0.12, 0.22, sun.y);
  float dusk = smoothstep(-0.16, 0.02, sun.y) * (1.0 - smoothstep(0.08, 0.42, sun.y));
  float overcast = smoothstep(0.45, 0.85, cloudCoverage);

  // Градиент: от цвета тумана у горизонта к насыщенной синеве в зените
  vec3 zenith = mix(vec3(0.004, 0.008, 0.028), vec3(0.035, 0.16, 0.58), day);
  zenith = mix(zenith, vec3(0.05, 0.07, 0.24), dusk * 0.7);
  vec3 middle = mix(vec3(0.012, 0.025, 0.075), vec3(0.2, 0.45, 0.85), day);
  middle = mix(middle, vec3(0.42, 0.22, 0.34), dusk);
  vec3 col = mix(uHorizon, middle, smoothstep(0.0, 0.22, up));
  col = mix(col, zenith, smoothstep(0.12, 0.85, up));

  // Заря: тёплая полоса со стороны солнца
  float toward = max(dot(normalize(d.xz + 1e-5), normalize(sun.xz + 1e-5)), 0.0);
  float band = exp(-up * 6.0) * (0.25 + 0.75 * toward * toward * toward);
  col = mix(col, vec3(1.25, 0.42, 0.12), clamp(band * dusk, 0.0, 0.9));
  col += vec3(1.0, 0.5, 0.2) * pow(mu, 12.0) * dusk * 0.5;

  // Солнце: мягкий ореол и диск
  vec3 sunTint = mix(vec3(1.0, 0.42, 0.14), vec3(1.0, 0.9, 0.74), smoothstep(0.02, 0.4, sun.y));
  float lit = smoothstep(-0.06, 0.04, sun.y) * (1.0 - overcast);
  col += sunTint * (pow(mu, 900.0) * 0.6 + pow(mu, 60.0) * 0.12) * lit;
  col += sunTint * smoothstep(0.99982, 0.99990, mu) * 25.0 * lit * showSunDisc;

  // Пасмурность: небо сереет
  float luma = dot(col, vec3(0.21, 0.72, 0.07));
  col = mix(col, vec3(luma) * 0.85, overcast * 0.75);

  // Облака: слой на высоте, свет берётся из разницы плотности в сторону солнца
  if (d.y > 0.0) {
    vec2 uv = d.xz / (d.y + 0.12) * 1.25 + cloudTime * vec2(0.012, 0.005);
    float base = fbm(uv * 0.45 + 7.0, 3);
    float n = fbm(uv + base * 1.3, 5) * 0.7 + base * 0.3;
    float edge = 0.74 - cloudCoverage * 0.55;
    float density = smoothstep(edge, edge + 0.22, n);
    if (density > 0.0) {
      vec2 toSun = normalize(sun.xz - d.xz + 1e-5) * 0.16;
      float n2 = fbm(uv + toSun + base * 1.3, 4) * 0.7 + base * 0.3 + 0.02;
      float light = clamp(0.55 + (n - n2) * 4.5, 0.0, 1.0);
      vec3 bright = mix(vec3(0.05, 0.07, 0.13), vec3(1.05, 1.03, 1.0), day);
      vec3 shade = mix(vec3(0.014, 0.022, 0.05), vec3(0.34, 0.43, 0.6), day);
      bright = mix(bright, vec3(1.5, 0.6, 0.25), dusk);
      shade = mix(shade, vec3(0.24, 0.13, 0.25), dusk);
      vec3 cloud = mix(shade, bright, light * (1.0 - 0.55 * smoothstep(0.55, 1.0, density)));
      // Светящаяся кайма у солнца
      cloud += sunTint * pow(mu, 10.0) * (1.0 - density) * 1.4 * lit;
      cloud = mix(cloud, vec3(dot(cloud, vec3(0.21, 0.72, 0.07))) * 0.62, overcast);
      col = mix(col, cloud, density * smoothstep(0.015, 0.2, d.y) * 0.95);
    }
  }
  // Ниже горизонта — цвет тумана, чтобы не было шва
  col = mix(col, uHorizon, smoothstep(0.0, -0.04, d.y));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Вызывать до new Sky()
export function patchSky() {
  Sky.SkyShader.fragmentShader = skyFragment;
  Object.assign(Sky.SkyShader.uniforms, { uHorizon: { value: new THREE.Color(0xaecbe0) }, cloudTime: { value: 0 } });
}

// Купол поверх неба (туман, луна) и звёзды. Без картинок.
const STARS = 1400;
// Как у Sky: на дальней плоскости, всегда вокруг камеры (и в отражении воды)
const FAR = 'gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition + position * 100.0, 1.0);\n  gl_Position.z = gl_Position.w;';

function makeDome() {
  return new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.ShaderMaterial({
    uniforms: {
      uFog: { value: new THREE.Color() }, uMoon: { value: new THREE.Vector3(0, 1, 0) },
      uNight: { value: 0 }, uCloud: { value: 0 }, uMist: { value: 0 },
    },
    vertexShader: `varying vec3 vDir;
void main() {
  vDir = position;
  ${FAR}
}`,
    fragmentShader: `
      uniform vec3 uFog, uMoon;
      uniform float uNight, uCloud, uMist;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float cover = uMist * (1.0 - 0.3 * smoothstep(0.0, 0.45, d.y));
        float m = dot(d, uMoon);
        float disc = smoothstep(0.99972, 0.99982, m);
        // пятна морей на диске
        float spots = 0.8 + 0.2 * sin(d.x * 410.0 + sin(d.y * 290.0) * 2.0) * sin(d.z * 370.0 + d.y * 180.0);
        float halo = pow(max(m, 0.0), 600.0) * 0.2 + pow(max(m, 0.0), 40.0) * 0.03;
        vec3 moon = (vec3(2.2, 2.4, 2.8) * disc * spots + vec3(0.3, 0.4, 0.7) * halo) * uNight * (1.0 - uCloud);
        gl_FragColor = vec4(uFog * cover + moon, cover);
      }`,
    side: THREE.BackSide, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }));
}

function makeStars() {
  const position = new Float32Array(STARS * 3), glow = new Float32Array(STARS);
  for (let i = 0; i < STARS; i++) {
    const y = 0.03 + Math.random() * 0.97, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    position.set([r * Math.cos(a), y, r * Math.sin(a)], i * 3);
    glow[i] = Math.random() ** 3;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
  return new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: 0 } },
    vertexShader: `attribute float glow;
varying float vGlow;
void main() {
  vGlow = glow * smoothstep(0.02, 0.2, position.y);
  ${FAR}
  gl_PointSize = 1.5 + glow * 2.0;
}`,
    fragmentShader: `
      uniform float uAlpha;
      varying float vGlow;
      void main() {
        gl_FragColor = vec4(vec3(0.75, 0.82, 1.0) * (0.25 + vGlow * 2.0) * uAlpha, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
}

export function makeNightSky(scene) {
  const dome = makeDome(), stars = makeStars();
  dome.frustumCulled = stars.frustumCulled = false;
  dome.renderOrder = -2;
  stars.renderOrder = -1;
  scene.add(dome, stars);
  const u = dome.material.uniforms;
  return {
    update(camera, fogColor, moonDir, night, cloud, mist) {
      // Под водой купол не нужен: там цвет задаёт туман
      const below = camera.position.y < 0;
      dome.visible = !below && (night > 0.001 || mist > 0.001);
      stars.visible = !below && night * (1 - cloud) > 0.01;
      u.uFog.value.copy(fogColor);
      u.uMoon.value.copy(moonDir);
      u.uNight.value = night;
      u.uCloud.value = cloud;
      u.uMist.value = mist;
      stars.material.uniforms.uAlpha.value = night * (1 - cloud);
    },
  };
}
