// Форма волн (Герстнер) и общий GLSL воды. Время в шейдерах — секунды (uniform time идёт вдвое медленнее).

// [длина м, высота м, направление рад, крутизна] для открытого моря
const WAVES = [
  [73, 0.42, 0.3, 0.65], [43, 0.26, 0.95, 0.6], [27, 0.14, -0.3, 0.6], [15, 0.08, 0.75, 0.55], [8, 0.035, 1.7, 0.45],
];
const INLAND = 0.045; // доля морской высоты на озёрах и в реке
const SEA_FROM = 340, SEA_TO = 440; // радиус от центра острова, дальше — море

const smooth = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Высота поверхности для будущей качки (без горизонтального сдвига Герстнера); t — секунды
export function waveHeight(x, z, t, depth) {
  const sea = smooth(Math.hypot(x, z), SEA_FROM, SEA_TO);
  const qx = x + 11 * Math.sin(z * 0.031 + Math.sin(x * 0.017) * 2), qz = z + 11 * Math.sin(x * 0.027 + Math.sin(z * 0.012) * 2);
  const vary = 1 + 0.6 * Math.sin(x * 0.019 + z * 0.008 + Math.sin(z * 0.023) * 2) * Math.sin(z * 0.014 - x * 0.006 + 1.7);
  let h = 0;
  for (const [len, amp, dir] of WAVES) {
    const k = 6.2832 / len;
    h += amp * Math.sin(k * (Math.cos(dir) * qx + Math.sin(dir) * qz) - Math.sqrt(9.8 * k) * t);
  }
  return h * vary * (INLAND + (1 - INLAND) * sea) * smooth(depth, 0, 3);
}

const f = (v) => v.toFixed(4);

export const common = (AREA, DEEP, SHORE) => /* glsl */`
uniform sampler2D depthMap;
uniform float time;
vec3 bottomAt(vec2 p) {
  vec2 b = texture2D(depthMap, p / ${AREA.toFixed(1)} + 0.5).rg;
  return vec3(b.r * ${DEEP.toFixed(1)}, b.g * ${SHORE.toFixed(1)}, smoothstep(${SEA_FROM}.0, ${SEA_TO}.0, length(p)));
}
// Изгиб фронтов и неровная высота зыби: без них сумма синусов складывается в видимую решётку
vec3 swellWarp(vec2 p) {
  vec2 q = p + 11.0 * vec2(sin(p.y * 0.031 + sin(p.x * 0.017) * 2.0), sin(p.x * 0.027 + sin(p.y * 0.012) * 2.0));
  float a = 1.0 + 0.6 * sin(p.x * 0.019 + p.y * 0.008 + sin(p.y * 0.023) * 2.0) * sin(p.y * 0.014 - p.x * 0.006 + 1.7);
  return vec3(q, a);
}
// Накат: гребни идут по расстоянию до суши в сторону берега (-1..1)
float surfPhase(vec2 p, float shore) {
  return sin(shore * 0.9 + time * 3.2 + sin(p.x * 0.071) * 2.0 + sin(p.y * 0.093) * 2.0);
}
// Наклон зыби считается по пикселям, чтобы волны читались и вдали, где сетка редкая
vec2 swellSlope(vec2 p, float amp, float dist) {
  vec2 s = vec2(0.0);
${WAVES.map(([len, a, dir]) => {
  const k = 6.2832 / len, d = `vec2(${f(Math.cos(dir))}, ${f(Math.sin(dir))})`;
  return `  s += ${d} * ${f(k * a)} * cos(${f(k)} * dot(${d}, p) - ${f(Math.sqrt(9.8 * k))} * time * 2.0) * (1.0 - smoothstep(${f(len * 14)}, ${f(len * 34)}, dist));`;
}).join('\n')}
  return s * amp;
}
`;

export const vertex = (head) => /* glsl */`
uniform mat4 textureMatrix;
uniform vec2 center;
varying vec4 mirrorCoord;
varying vec4 worldPosition;
varying float vWave; // высота волны
#include <common>
#include <fog_pars_vertex>
#include <shadowmap_pars_vertex>
#include <logdepthbuf_pars_vertex>
${head}
vec3 pos;
void gerstner(vec2 p, float len, float amp, vec2 d, float steep, float dist) {
  float k = 6.2832 / len;
  float ph = k * dot(d, p) - sqrt(9.8 * k) * time * 2.0;
  amp *= 1.0 - smoothstep(len * 7.0, len * 18.0, dist); // сетка вдали редкая
  pos.xz += d * steep * amp * cos(ph);
  pos.y += amp * sin(ph);
}
void main() {
  // Сетка плотная у камеры и редкая вдали
  vec2 s = position.xy;
  vec2 g = s * 60.0 + s * s * s * s * s * 3600.0;
  vec2 p = center + vec2(g.x, -g.y);
  vec3 b = bottomAt(p), sw = swellWarp(p);
  float dist = length(p - cameraPosition.xz);
  float amp = mix(${f(INLAND)}, 1.0, b.z) * smoothstep(0.0, 3.0, b.x) * sw.z;
  pos = vec3(p.x, 0.0, p.y);
${WAVES.map(([len, a, dir, st]) => `  gerstner(sw.xy, ${f(len)}, amp * ${f(a)}, vec2(${f(Math.cos(dir))}, ${f(Math.sin(dir))}), ${f(st)}, dist);`).join('\n')}
  // Накат на кромку: гребни идут к берегу по расстоянию до суши
  float surf = mix(0.015, 0.28, b.z) * smoothstep(0.3, 3.0, b.y) * (1.0 - smoothstep(6.0, 11.5, b.y));
  pos.y += surf * surfPhase(p, b.y) * (1.0 - smoothstep(120.0, 300.0, dist));
  vWave = pos.y;
  // Снизу поверхность чуть опущена, чтобы закрыть плоскую заглушку режима рыбы (level - 0.05)
  if (cameraPosition.y < 0.0) pos.y -= 0.2;
  worldPosition = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0) + vec4(pos, 0.0);
  mirrorCoord = textureMatrix * vec4(p.x, 0.0, p.y, 1.0);
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  vec3 transformedNormal = normalMatrix * vec3(0.0, 0.0, 1.0);
  #include <logdepthbuf_vertex>
  #include <fog_vertex>
  #include <shadowmap_vertex>
}`;
