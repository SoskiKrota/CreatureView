import * as THREE from 'three';
import { makeNightSky } from '../daytime-sky.js';

// Смена дня и ночи. Один владелец света, тумана и экспозиции: сюда же приходит погода (ctx.weather).
// В START всё совпадает с исходным видом. Значения тумана и экспозиции, записанные режимом или fx,
// считаются базой: множители ложатся поверх и не накапливаются.
const KEY = 'creatureview.daytime';
const START = 16.5, HOUR_SECONDS = 30; // сутки 12 минут
const MAX_ELEVATION = 28 / Math.sin(Math.PI * (START - 6) / 14);
const { lerp, smoothstep, degToRad } = THREE.MathUtils;
const color = (hex) => new THREE.Color(hex);

const SUN = color(0xffdfb0), SUNSET = color(0xff7428), MOON = color(0x9db6ff);
const SKY = color(0x8fbaff), SKY_NIGHT = color(0x6c86c8);
const EARTH = color(0x4a5236), EARTH_NIGHT = color(0x2c3450);
const GLINT = color(0xffe2b8), RAYS = color(0xffd9a0);
const SEA = color(0x55c9cf), SEA_DEEP = color(0x2079a8), SEA_NIGHT = color(0x2a6a9c);
const SEA_SKY = color(0xc4f4f0), SEA_SAND = color(0x8a9a78);
const WHITE = color(0xffffff), DUSK_FOG = new THREE.Color(1.3, 0.78, 0.52), NIGHT_FOG = new THREE.Color(0.05, 0.085, 0.19);

const time = { hour: START, night: 0 };
const cfg = { running: true };
const sunPos = new THREE.Vector3(), moonDir = new THREE.Vector3(), tint = new THREE.Color(), grey = new THREE.Color();
let stars, hemi, waterDay, flare, saveIn = 2;
let envElevation = null, envAzimuth = 0, envCloud = 0, envWait = 0;

// То, что пишет не плагин: запоминаем базу и своё последнее значение
const seenColor = { base: color(0), mine: color(-1) };
const seen = { near: { mine: NaN }, far: { mine: NaN }, exposure: { mine: NaN }, bloom: { mine: NaN } };

function layer(slot, obj, key, make) {
  if (obj[key] !== slot.mine) slot.base = obj[key];
  obj[key] = slot.mine = make(slot.base);
}

function save() {
  try { localStorage.setItem(KEY, JSON.stringify({ hour: time.hour, running: cfg.running })); } catch {}
}

// Солнечный свет в воде не участвует: тело воды и пену гасим ночью правкой её шейдера
function patchWater(material) {
  const uniform = { value: 1 };
  material.uniforms.uDay = uniform;
  material.fragmentShader = 'uniform float uDay;\n' + material.fragmentShader
    .replace('body *= 0.65 + 0.35 * shadow;', 'body *= (0.65 + 0.35 * shadow) * uDay;')
    .replace('(0.6 + 0.4 * shadow), foam)', '(0.6 + 0.4 * shadow) * uDay, foam)');
  material.needsUpdate = true;
  return uniform;
}

// Блики не выставлены в ctx: находим их группу спрайтов и гасим цветом (его flare не переписывает)
function findFlare(scene) {
  const group = scene.children.find((o) => o.isGroup && o.children.length && o.children.every((s) => s.isSprite && s.renderOrder === 10));
  return group?.children.map((s) => ({ material: s.material, base: s.material.color.clone() }));
}

function apply(dt, active, ctx) {
  const { scene, renderer, world, camera } = ctx;
  const { sky, sunDir } = scene.userData;
  const weather = ctx.weather ?? { cloud: 0, fog: 0, rain: 0 };
  const { cloud, fog: mist, rain } = weather;
  const h = time.hour;

  const day = h >= 6 && h < 20;
  const elevation = MAX_ELEVATION * (day ? Math.sin(Math.PI * (h - 6) / 14) : -Math.sin(Math.PI * ((h + 4) % 24) / 10));
  const azimuth = 140 + (h - START) * 15;
  const night = time.night = 1 - smoothstep(elevation, -8, 4);
  const warm = 1 - smoothstep(elevation, 2, 27);
  const dusk = warm * (1 - night);
  const clear = 1 - cloud;

  sunPos.setFromSphericalCoords(1, degToRad(90 - elevation), degToRad(azimuth));
  moonDir.setFromSphericalCoords(1, degToRad(58), degToRad(azimuth + 180));
  // sunDir общий для теней, воды, лучей и бликов. Подмена на луну, пока свет погашен
  const moon = elevation < -3;
  sunDir.copy(moon ? moonDir : sunPos);
  const sunUp = moon ? 0 : smoothstep(elevation, -3, 16);
  const power = moon ? 0.85 * smoothstep(-elevation, 3, 12) : 3.2 * sunUp;

  world.sun.color.copy(moon ? MOON : tint.copy(SUN).lerp(SUNSET, warm));
  world.sun.intensity = power * (1 - 0.8 * cloud);
  sky.material.uniforms.sunPosition.value.copy(sunPos);
  if (!ctx.paused) sky.material.uniforms.cloudTime.value += dt * (1 + 1.5 * cloud);
  sky.material.uniforms.cloudCoverage.value = 0.4 + 0.45 * cloud;

  if (hemi) {
    hemi.color.copy(SKY).lerp(SKY_NIGHT, night);
    hemi.groundColor.copy(EARTH).lerp(EARTH_NIGHT, night);
    // в сумерках солнце уже гаснет, а ночи ещё нет: добавляем заполняющий свет
    hemi.intensity = (lerp(0.45, 1.7, night) + 1.3 * dusk) * (1 + 0.5 * cloud * (1 - night));
  }
  // Под водой всегда тропическая отмель: вечером и ночью не темнее половины дня
  const under = camera.position.y < world.waterLevel;
  let dayLight = lerp(1, 0.06, night) * lerp(1, 0.45, dusk) * (1 - 0.35 * cloud);
  if (under) {
    dayLight = Math.max(dayLight, 0.55);
    if (hemi) {
      hemi.color.copy(SEA_SKY).lerp(SKY_NIGHT, night * 0.6);
      hemi.groundColor.copy(SEA_SAND);
      hemi.intensity = lerp(1.8, 1.6, night);
    }
  }
  scene.userData.dayLight = dayLight;
  scene.environmentIntensity = 0.45 * (1 - 0.25 * cloud);

  // Вода: дорожка цвета солнца или луны
  const glint = world.water.material.uniforms.sunColor.value;
  if (moon) glint.copy(MOON).multiplyScalar(0.3 * smoothstep(-elevation, 3, 12) * clear);
  else glint.copy(GLINT).lerp(SUNSET, warm).multiplyScalar(sunUp * clear);
  waterDay.value = dayLight;

  const rayStrength = scene.userData.rayStrength = moon ? 0 : smoothstep(elevation, -1, 6) * clear * clear;
  (scene.userData.rayColor ??= color(0)).copy(RAYS).lerp(SUNSET, warm).multiplyScalar(rayStrength);
  flare ??= findFlare(scene);
  if (flare) for (const f of flare) f.material.color.copy(f.base).multiplyScalar(rayStrength * (1 - 0.7 * dusk));
  scene.userData.rayColor.multiplyScalar(1 - 0.6 * dusk);

  // Туман: под водой свой (бирюза, с глубиной синеет), над водой — время суток поверх базы
  const fog = scene.fog;
  if (!fog.color.equals(seenColor.mine)) seenColor.base.copy(fog.color);
  if (under) {
    const deep = smoothstep(-camera.position.y, 2, 24);
    fog.color.copy(SEA).lerp(SEA_DEEP, deep).lerp(SEA_NIGHT, night * 0.6).multiplyScalar(lerp(0.6, 1, dayLight));
  } else {
    tint.copy(WHITE).lerp(DUSK_FOG, dusk).lerp(NIGHT_FOG, night);
    fog.color.copy(seenColor.base).multiply(tint);
    const luma = 0.21 * fog.color.r + 0.72 * fog.color.g + 0.07 * fog.color.b;
    fog.color.lerp(grey.setScalar(luma * (1 - 0.25 * rain)), cloud * 0.85);
  }
  seenColor.mine.copy(fog.color);
  const near = lerp(1, 0.06, mist) * lerp(1, 0.4, rain);
  const far = lerp(1, 0.24, mist) * lerp(1, 0.6, rain);
  layer(seen.near, fog, 'near', (v) => (under ? 10 : v * near));
  // У бабочки туман и так близкий: погода не сжимает его меньше 18 м
  layer(seen.far, fog, 'far', (v) => (under ? 110 : Math.max(v * far, Math.min(v, 18))));

  // Летучая мышь видит ночь своим экранным проходом: ей ночную сцену подсвечиваем
  const boost = active?.def.name === 'bat' ? lerp(1, 2.2, night) : lerp(1, 1.35, night);
  layer(seen.exposure, renderer, 'toneMappingExposure',
    (v) => v * (under ? 1.6 + 0.3 * dusk + 0.15 * night : boost * (1 - 0.1 * cloud) * (1 + 0.15 * dusk)));
  // У низкого солнца небо очень яркое: bloom заливал бы им весь кадр
  const glare = 1 - 0.85 * smoothstep(dusk, 0, 0.7);
  layer(seen.bloom, ctx.fx.bloom, 'intensity', (v) => v * glare);

  // Карта окружения: редко, только когда небо заметно изменилось
  envWait -= dt;
  const turned = Math.abs(((azimuth - envAzimuth) % 360 + 540) % 360 - 180);
  if (envElevation === null || (envWait <= 0 && (Math.abs(elevation - envElevation) > 4
    || (turned > 30 && night < 0.9) || Math.abs(cloud - envCloud) > 0.3))) {
    envElevation = elevation; envAzimuth = azimuth; envCloud = cloud; envWait = 2;
    scene.userData.envDirty = true;
  }

  // Горизонт неба совпадает с туманом; под водой держим надводный цвет
  if (!under) sky.material.uniforms.uHorizon.value.copy(fog.color);

  stars.update(camera, fog.color, moonDir, night, cloud, under ? 0 : mist);
}

export default {
  init(ctx) {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (Number.isFinite(saved?.hour)) time.hour = ((saved.hour % 24) + 24) % 24;
      if (typeof saved?.running === 'boolean') cfg.running = saved.running;
    } catch {}
    hemi = ctx.scene.children.find((o) => o.isHemisphereLight);
    waterDay = patchWater(ctx.world.water.material);
    stars = makeNightSky(ctx.scene);
    ctx.daytime = Object.assign(time, {
      setHour(value) {
        time.hour = ((value % 24) + 24) % 24;
        envElevation = null;
        save();
      },
    });
    ctx.gui.add(time, 'hour', 0, 24, 0.1).name('Время суток').listen().onChange((v) => time.setHour(v));
    ctx.gui.add(cfg, 'running').name('Время идёт').onChange(save);
  },

  update(dt, active, ctx) {
    if (ctx.paused) return;
    if (cfg.running) time.hour = (time.hour + dt / HOUR_SECONDS) % 24;
    if ((saveIn -= dt) <= 0) { saveIn = 2; save(); }
  },

  view(dt, active, ctx) { apply(dt, active, ctx); },
};
