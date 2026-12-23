import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, DepthOfFieldEffect, BloomEffect,
  VignetteEffect, SMAAEffect, ToneMappingEffect, ToneMappingMode, Effect, EffectAttribute,
  GodRaysEffect,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { createEnvironment, createSunRays } from './light.js';
import { createUpscaler } from './upscale.js';

const LOOK_TIME = 0.4, FADE_TIME = 0.5, FOCUS_RATE = 5;

// amount — размытие к краям (рывок), veil — размытие и затемнение всего кадра (смена режима)
const motionShader = `
uniform float amount;
uniform float veil;
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec2 dir = uv - 0.5;
  float edge = smoothstep(0.15, 0.7, length(dir));
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 12; i++) {
    float f = float(i) / 11.0;
    float a = float(i) * 2.39996;
    vec2 p = uv - dir * f * edge * amount * 0.09 + vec2(cos(a), sin(a)) * sqrt(f) * veil * 0.025;
    sum += texture2D(inputBuffer, p);
  }
  outputColor = vec4(sum.rgb / 12.0 * (1.0 - veil * 0.85), inputColor.a);
}`;

class MotionEffect extends Effect {
  constructor() {
    super('MotionEffect', motionShader, {
      attributes: EffectAttribute.CONVOLUTION,
      uniforms: new Map([['amount', new THREE.Uniform(0)], ['veil', new THREE.Uniform(0)]]),
    });
  }
}

export function createFx(renderer, scene, camera) {
  const composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
  const dof = new DepthOfFieldEffect(camera, { worldFocusDistance: 12, worldFocusRange: 40, bokehScale: 2 });
  dof.target = new THREE.Vector3();
  const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.9, intensity: 0.6 });
  const vignette = new VignetteEffect({ offset: 0.25, darkness: 0.5 });
  const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  const motion = new MotionEffect();
  const motionPass = new EffectPass(camera, motion);
  motionPass.enabled = false;
  // Мёртвая зона: всё рядом с фокусом остаётся резким, размытие начинается дальше
  const coc = dof.cocMaterial;
  coc.fragmentShader = coc.fragmentShader.replace('smoothstep(0.0,focusRange,', 'smoothstep(focusRange*0.7,focusRange*2.0,');
  coc.needsUpdate = true;
  composer.addPass(new RenderPass(scene, camera));
  const ao = new N8AOPostPass(scene, camera);
  Object.assign(ao.configuration, {
    halfRes: true, screenSpaceRadius: true, aoRadius: 40, distanceFalloff: 0.2,
    intensity: 2.5, gammaCorrection: false, transparencyAware: false,
  });
  composer.addPass(ao);
  const rays = createSunRays(composer, scene, camera, GodRaysEffect, EffectPass);
  composer.addPass(new EffectPass(camera, dof));
  composer.addPass(new EffectPass(camera, bloom, tone, vignette));
  composer.addPass(motionPass);
  const smaaPass = new EffectPass(camera, new SMAAEffect());
  composer.addPass(smaaPass);
  const upscaler = createUpscaler(composer, renderer, camera, smaaPass);

  // Базовые значения look; ползунки умножают их сверху
  const base = { focusRange: 40, bokeh: 2, bloom: 0.6, exposure: 1 };
  const mult = { blur: 1, bloom: 1, exposure: 1 };
  const from = {}, to = {};
  const fogFrom = new THREE.Color(), fogTo = new THREE.Color();
  let lookT = 1, fade = null, boost = 0, focusDist = 0;
  const focus = new THREE.Vector3();

  function commit() {
    dof.cocMaterial.worldFocusRange = base.focusRange;
    dof.bokehScale = base.bokeh * mult.blur;
    bloom.intensity = base.bloom * mult.bloom;
    renderer.toneMappingExposure = base.exposure * mult.exposure;
  }

  // Туман пишется только пока идёт переход: режим может менять его сам каждый кадр
  function stepLook(dt) {
    if (lookT >= 1) return;
    lookT = Math.min(1, lookT + dt / LOOK_TIME);
    const k = lookT * lookT * (3 - 2 * lookT);
    for (const key in to) {
      const v = THREE.MathUtils.lerp(from[key], to[key], k);
      if (key === 'fogNear') scene.fog.near = v;
      else if (key === 'fogFar') scene.fog.far = v;
      else base[key] = v;
    }
    if (to.fog) scene.fog.color.lerpColors(fogFrom, fogTo, k);
    commit();
  }

  return {
    composer, dof, bloom, vignette, upscaler,
    applyLook(look = {}, instant = false) {
      for (const key in to) delete to[key];
      // Крошечный фокус — режим бабочки: тени в меньшей области
      if (look.focusRange !== undefined) scene.userData.shadowHalf = look.focusRange < 5 ? 5 : 35;
      for (const key of ['focusRange', 'bokeh', 'bloom', 'exposure', 'fogNear', 'fogFar']) {
        if (look[key] === undefined) continue;
        to[key] = look[key];
        from[key] = key === 'fogNear' ? scene.fog.near : key === 'fogFar' ? scene.fog.far : base[key];
      }
      if (look.fogColor !== undefined) {
        fogFrom.copy(scene.fog.color);
        fogTo.set(look.fogColor);
        to.fog = true;
      }
      lookT = 0;
      if (instant) stepLook(LOOK_TIME);
    },
    setSettings({ blur, bloom: glow, exposure, ao: useAo = true, rays: useRays = true }) {
      ao.enabled = useAo;
      rays.allowed = useRays;
      Object.assign(mult, { blur, bloom: glow, exposure });
      commit();
    },
    // Затемняет кадр, в середине вызывает swap, затем проявляет
    transition(swap) { fade = { t: 0, swap }; },
    setBoost(k) { boost = k; },
    setFocus(point) { focus.copy(point); },
    snapFocus() { focusDist = 0; },
    // Вызывать до update режима, чтобы прямые записи режима в туман имели приоритет
    update(dt) {
      if (fade) {
        fade.t += dt / FADE_TIME;
        if (fade.t >= 0.5 && fade.swap) {
          const { swap } = fade;
          fade.swap = null;
          fade.t = 0.5;
          swap();
        }
        if (fade.t >= 1) fade = null;
      }
      stepLook(dt);
    },
    resize(w, h) { composer.setSize(w, h); upscaler.reset(); },
    render(dt) {
      // Плавный автофокус: сглаживается дистанция, направление всегда на зверя
      const dist = camera.position.distanceTo(focus);
      focusDist = focusDist ? THREE.MathUtils.damp(focusDist, dist, FOCUS_RATE, dt) : dist;
      dof.target.copy(focus).sub(camera.position).setLength(focusDist).add(camera.position);
      const veil = fade ? Math.sin(Math.PI * Math.min(fade.t, 1)) : 0;
      const amount = boost * mult.blur;
      motion.uniforms.get('amount').value = amount;
      motion.uniforms.get('veil').value = veil;
      motionPass.enabled = amount > 0.01 || veil > 0.01;
      createEnvironment(renderer, scene);
      rays.update();
      upscaler.render(dt);
    },
  };
}
