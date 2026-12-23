// Эхолокация и ночное зрение летучей мыши: один экранный проход по глубине.
// Пока проход не добавлен в composer (другие режимы), он ничего не стоит.
import * as THREE from 'three';
import { Effect, EffectAttribute, EffectPass } from 'postprocessing';

const SPEED = 45; // м/с, скорость фронта волны
const SLOTS = 4;
const OFF = 100;  // возраст «волны нет»

const shader = `
uniform mat4 projInv;
uniform mat4 camWorld;
uniform vec3 self;
uniform vec4 waves[${SLOTS}]; // xyz — точка крика, w — возраст
uniform vec2 power[${SLOTS}]; // сила, дальность

float invZ(const in vec2 uv) { return -1.0 / getViewZ(readDepth(uv)); }

void mainImage(const in vec4 inputColor, const in vec2 uv, const in float depth, out vec4 outputColor) {
  float sky = step(0.99999, depth);
  vec4 v = projInv * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec3 p = (camWorld * vec4(v.xyz / v.w, 1.0)).xyz;

  // почти чёрная лунная ночь; сам зверь виден чуть лучше
  float lum = dot(inputColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  float near = (1.0 - smoothstep(0.6, 1.6, distance(p, self))) * (1.0 - sky);
  vec3 col = vec3(0.30, 0.48, 0.85) * (lum * mix(0.035, 0.22, near) + 0.0006);

  float glow = 0.0, front = 0.0;
  if (sky < 0.5) {
    for (int i = 0; i < ${SLOTS}; i++) {
      float d = distance(p, waves[i].xyz);
      float since = waves[i].w - d / ${SPEED.toFixed(1)}; // секунд после прохода фронта
      if (since < 0.0 || since > 3.0) continue;
      float a = power[i].x * (1.0 - smoothstep(power[i].y * 0.4, power[i].y, d));
      glow = max(glow, a * exp(-since * 0.7) * (1.0 - smoothstep(2.0, 3.0, since)));
      front = max(front, a * exp(-since * 14.0));
    }
  }
  if (glow + front > 0.002) {
    // контур: вторая разность 1/z равна нулю на плоскости и растёт на краях и изломах
    vec2 t = texelSize * 1.2;
    float c = invZ(uv);
    float e = abs(invZ(uv - vec2(t.x, 0.0)) + invZ(uv + vec2(t.x, 0.0)) - 2.0 * c)
            + abs(invZ(uv - vec2(0.0, t.y)) + invZ(uv + vec2(0.0, t.y)) - 2.0 * c);
    float edge = smoothstep(0.004, 0.06, e / c);
    // горизонтали рельефа и рябь на воде (уровень 0)
    float water = 1.0 - smoothstep(0.15, 0.4, abs(p.y));
    float h = p.y / 2.0;
    float iso = 1.0 - smoothstep(0.0, 1.5, abs(fract(h - 0.5) - 0.5) / max(fwidth(h), 1e-4));
    float ripple = 1.0 - smoothstep(0.0, 1.5, abs(fract(length(p.xz - self.xz) / 3.0) - 0.5) / max(fwidth(length(p.xz) / 3.0), 1e-4));
    edge *= mix(0.35, 1.0, smoothstep(6.0, 45.0, 1.0 / c)); // ближняя трава не забивает рельеф
    float lines = edge +mix(iso * 0.22, ripple * 0.18 + 0.04, water);
    col += vec3(0.25, 0.85, 1.0) * (glow * (lines + 0.012) + front * 0.12);
  }
  outputColor = vec4(col, inputColor.a);
}`;

export function createEcho({ camera, fx }) {
  const waves = Array.from({ length: SLOTS }, () => new THREE.Vector4(0, 0, 0, OFF));
  const power = Array.from({ length: SLOTS }, () => new THREE.Vector2());
  const self = new THREE.Vector3();
  const effect = new Effect('EchoEffect', shader, {
    attributes: EffectAttribute.DEPTH | EffectAttribute.CONVOLUTION,
    uniforms: new Map([
      ['projInv', new THREE.Uniform(camera.projectionMatrixInverse)],
      ['camWorld', new THREE.Uniform(camera.matrixWorld)],
      ['self', new THREE.Uniform(self)],
      ['waves', new THREE.Uniform(waves)],
      ['power', new THREE.Uniform(power)],
    ]),
  });
  const pass = new EffectPass(camera, effect);
  // перед последним проходом (SMAA): после тонмаппинга, контуры сглаживаются
  fx.composer.addPass(pass, fx.composer.passes.length - 1);

  return {
    ping(pos, strength, range) {
      let slot = 0;
      for (let i = 1; i < SLOTS; i++) if (waves[i].w > waves[slot].w) slot = i;
      waves[slot].set(pos.x, pos.y, pos.z, 0);
      power[slot].set(strength, range);
    },
    update(dt, pos) {
      self.copy(pos);
      for (const w of waves) w.w = Math.min(OFF, w.w + dt);
    },
    dispose() {
      fx.composer.removePass(pass);
      pass.dispose();
    },
  };
}
