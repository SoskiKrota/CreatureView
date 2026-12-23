import * as THREE from 'three';

// Погода: считает плавные множители ctx.weather (свет и туман применяет daytime.js) и рисует дождь.
const KEY = 'creatureview.weather';
const STATES = {
  clear: { cloud: 0, fog: 0, rain: 0 },
  fog: { cloud: 0.6, fog: 1, rain: 0 },
  rain: { cloud: 0.9, fog: 0.35, rain: 1 },
};
const NAMES = Object.keys(STATES);
const DROPS = 2500, BOX = 24;

const value = { cloud: 0, fog: 0, rain: 0 };
let mode = 'auto', current = 'clear', timer = 0, rain;

const pause = () => 150 + Math.random() * 150;

function makeRain() {
  const seed = new Float32Array(DROPS * 6), tail = new Float32Array(DROPS * 2);
  for (let i = 0; i < DROPS; i++) {
    const x = Math.random() * BOX, y = Math.random() * BOX, z = Math.random() * BOX;
    seed.set([x, y, z, x, y, z], i * 6);
    tail[i * 2 + 1] = 1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(seed, 3));
  geo.setAttribute('tail', new THREE.BufferAttribute(tail, 1));
  const lines = new THREE.LineSegments(geo, new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 }, uColor: { value: new THREE.Color() } },
    vertexShader: `
      attribute float tail;
      uniform float uTime;
      varying float vAlpha;
      varying float vY;
      void main() {
        vec3 vel = vec3(2.0, -18.0, 1.0);
        vec3 p = mod(position + vel * uTime - cameraPosition, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)};
        vAlpha = (1.0 - tail * 0.85) * (1.0 - smoothstep(${(BOX * 0.3).toFixed(1)}, ${(BOX / 2).toFixed(1)}, length(p)))
          * smoothstep(0.4, 1.5, length(p));
        p += cameraPosition - vel * tail * 0.035;
        vY = p.y;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: `
      uniform float uAlpha;
      uniform vec3 uColor;
      varying float vAlpha;
      varying float vY;
      void main() {
        if (vY < 0.0) discard;
        gl_FragColor = vec4(uColor, vAlpha * uAlpha);
      }`,
    transparent: true, depthWrite: false,
  }));
  lines.frustumCulled = false;
  lines.visible = false;
  lines.renderOrder = 5;
  return lines;
}

export default {
  init(ctx) {
    try { mode = localStorage.getItem(KEY) || 'auto'; } catch {}
    if (mode !== 'auto' && !STATES[mode]) mode = 'auto';
    if (mode !== 'auto') { current = mode; Object.assign(value, STATES[mode]); }
    timer = pause();
    rain = makeRain();
    ctx.scene.add(rain);
    ctx.weather = Object.assign(value, {
      set(name) {
        mode = STATES[name] ? name : 'auto';
        if (mode !== 'auto') current = mode;
        timer = pause();
        try { localStorage.setItem(KEY, mode); } catch {}
      },
    });
    const choice = { mode };
    ctx.gui.add(choice, 'mode', { 'Сама': 'auto', 'Ясно': 'clear', 'Туман': 'fog', 'Дождь': 'rain' })
      .name('Погода').onChange((v) => value.set(v));
  },

  update(dt, active, ctx) {
    if (!ctx.paused && mode === 'auto' && (timer -= dt) <= 0) {
      // Следующая погода всегда другая; ясно выпадает чаще
      const next = current !== 'clear' && Math.random() < 0.7 ? 'clear'
        : NAMES[(NAMES.indexOf(current) + 1 + Math.floor(Math.random() * 2)) % NAMES.length];
      current = next;
      timer = pause();
    }
    const to = STATES[current], rate = mode === 'auto' ? 0.25 : 0.8;
    for (const key in to) {
      value[key] = THREE.MathUtils.damp(value[key], to[key], rate, dt);
      if (Math.abs(value[key] - to[key]) < 0.003) value[key] = to[key];
    }
  },

  view(dt, active, ctx) {
    const u = rain.material.uniforms;
    rain.visible = value.rain > 0.01 && ctx.camera.position.y > 0;
    if (!rain.visible) return;
    if (!ctx.paused) u.uTime.value = (u.uTime.value + dt) % (BOX * 100);
    u.uAlpha.value = 0.55 * value.rain;
    u.uColor.value.copy(ctx.scene.fog.color).multiplyScalar(1.3).addScalar(0.02);
    rain.geometry.setDrawRange(0, Math.ceil(DROPS * value.rain) * 2);
  },
};
