// Фрагментный шейдер воды: рябь, цвет, пена; вид сверху и из-под воды
export const fragment = (head) => /* glsl */`
uniform sampler2D mirrorSampler;
uniform sampler2D normalSampler;
uniform float distortionScale;
uniform vec3 sunColor;
uniform vec3 sunDirection;
varying vec4 mirrorCoord;
varying vec4 worldPosition;
varying float vWave;
#include <common>
#include <packing>
#include <bsdfs>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${head}
vec2 wave(vec2 uv) { return texture2D(normalSampler, uv).rg * 2.0 - 1.0; }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}
// Рябь считается шумом, а не текстурой: повторяться нечему
vec2 hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
// Наклон шумового поля (аналитическая производная)
vec2 noiseSlope(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = hash2(i).x, b = hash2(i + vec2(1, 0)).x, c = hash2(i + vec2(0, 1)).x, d = hash2(i + 1.0).x;
  return du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx);
}
// Слой ряби: поворот, масштаб (м), скорость (м/с); гаснет, когда мельче пары пикселей (px — метров в пикселе)
vec2 layer(vec2 p, float angle, float scale, float speed, float px) {
  float fade = 1.0 - smoothstep(0.18, 0.6, px / scale);
  if (fade <= 0.0) return vec2(0.0);
  mat2 r = mat2(cos(angle), sin(angle), -sin(angle), cos(angle));
  return r * noiseSlope((p * r - vec2(speed * time * 2.0, 0.0)) / scale * vec2(1.0, 0.75)) * fade;
}
// Искры: точки в клетках размера size, каждая плавно разгорается и гаснет в своё время
float dots(vec2 p, float size, float t) {
  vec2 g = p / size, h = hash2(floor(g));
  float r = length(fract(g) - 0.3 - 0.4 * h);
  float tw = max(sin(t * (2.0 + 3.0 * h.y) + h.x * 40.0), 0.0);
  return (1.0 - smoothstep(0.1, 0.28, r)) * tw * tw * step(0.45, fract(h.x * 7.31));
}
const vec2 RIVER[7] = vec2[7](vec2(75, 65), vec2(130, 95), vec2(165, 170), vec2(255, 225), vec2(300, 320), vec2(380, 380), vec2(450, 450)); // копия из terrain.js
// xy — направление течения, z — доля реки
vec3 river(vec2 p) {
  float best = 1e9; vec2 dir = vec2(0.0);
  for (int i = 1; i < 7; i++) {
    vec2 a = RIVER[i - 1], d = RIVER[i] - a;
    float l = distance(p, a + d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0));
    best = min(best, l);
    dir += normalize(d) / (l * l * l + 1.0);
  }
  return vec3(normalize(dir), (1.0 - smoothstep(16.0, 34.0, best)) * smoothstep(60.0, 85.0, distance(p, vec2(55, 40))));
}

// Камни в русле, торчащие из воды (x, z, радиус): копия из world.obstacles
const vec3 ROCKS[2] = vec3[2](vec3(146, 107, 1.1), vec3(175, 140, 1.6));
// Пена вокруг камня и шлейф за ним по течению
float rockFoam(vec2 p, vec2 dir) {
  float foam = 0.0;
  for (int i = 0; i < 2; i++) {
    vec2 d = p - ROCKS[i].xy;
    float r = ROCKS[i].z, along = dot(d, dir), across = abs(dot(d, vec2(-dir.y, dir.x)));
    float ring = 1.0 - smoothstep(r, r + 0.9, length(d));
    float tail = step(0.0, along) * exp(-along / (r * 3.0)) * (1.0 - smoothstep(r * 0.4, r * 1.2 + along * 0.15, across));
    foam = max(foam, max(ring, tail));
  }
  return foam;
}

void main() {
  #include <logdepthbuf_fragment>
  vec2 p = worldPosition.xz;
  vec3 b = bottomAt(p);
  float depth = b.x, shore = b.y, sea = b.z, t = time * 2.0;
  vec3 toEye = cameraPosition - worldPosition.xyz;
  float dist = length(toEye);
  vec3 V = toEye / dist;

  // Искажение координат и пятна убирают повторы
  vec2 warp = vec2(noise(p / 23.0), noise(p / 23.0 + 37.0)) - 0.5;
  vec2 q = p + warp * 7.0;
  float patches = noise(p / 41.0 + vec2(t * 0.02, 0.0));
  float gust = smoothstep(0.55, 0.8, noise(p / 70.0 - vec2(t * 0.09, t * 0.04)) * 0.7 + noise(p / 19.0 - t * 0.12) * 0.3);
  float near = 1.0 - smoothstep(25.0, 130.0, dist), mid = 1.0 - smoothstep(120.0, 500.0, dist);
  // px растёт с расстоянием и под скользящим углом: мелкие слои пропадают без муара
  float px = max(length(fwidth(p)) * 0.5, dist * 0.0012);
  float wind = 0.35 + 1.3 * smoothstep(0.3, 0.7, noise(p / 110.0 - vec2(t * 0.05, t * 0.02)));
  vec2 slope = layer(q, 0.35, 19.0, 1.1, px) * mix(0.02, 0.09, sea)
    + (layer(q, 1.9, 7.3, 0.8, px) * (0.025 + 0.04 * patches + 0.03 * sea)
    + layer(q + warp * 3.0, -0.8, 2.9, 0.6, px) * (0.05 - 0.02 * patches + gust * 0.03)
    + layer(q, 2.9, 1.1, 0.4, px) * (0.035 + gust * 0.03)
    + layer(q, -2.1, 0.43, 0.25, px) * 0.02) * wind;
  vec3 rv = river(p), sw = swellWarp(p);
  if (rv.z > 0.0) {
    // Две фазы, сменяющие друг друга: рябь плывёт по течению без разрывов
    float f0 = fract(t * 0.25), f1 = fract(t * 0.25 + 0.5);
    vec2 flow = mix(wave((q - rv.xy * f0 * 6.0) / 4.3), wave((q - rv.xy * f1 * 6.0) / 4.3 + 0.37), abs(1.0 - 2.0 * f0));
    slope = mix(slope, slope * 0.4 + flow * 0.16 * (0.3 + 0.7 * mid), rv.z);
  }
  slope += swellSlope(sw.xy, mix(0.045, 1.0, sea) * smoothstep(0.0, 3.0, depth) * sw.z, dist) * (1.0 - rv.z);
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

  // Строки body и foam подменяет plugins/daytime.js (ночью темнее): не менять
  float shadow = getShadowMask();
  vec3 body = vec3(1.0);
  body *= 0.65 + 0.35 * shadow;
  float lit = body.r;

  if (!gl_FrontFacing) {
    // Из-под воды: окно Снеллиуса с небом, вокруг — полное внутреннее отражение
    vec3 ray = -V;
    vec3 n = normalize(vec3(N.x * 1.6, 1.0, N.z * 1.6));
    float up = dot(ray, n);
    float window = smoothstep(0.62, 0.74, up);
    vec3 out3 = refract(ray, -n, 1.33);
    float sun = pow(max(dot(out3, sunDirection), 0.0), 180.0);
    vec3 skyCol = mix(vec3(0.6, 0.85, 0.92), vec3(0.5, 0.78, 0.95), clamp(out3.y, 0.0, 1.0))
      + vec3(0.45) * smoothstep(0.75, 1.0, up) + sunColor * sun * 3.0;
    vec3 deep = mix(vec3(0.008, 0.075, 0.1), vec3(0.04, 0.24, 0.25), clamp(0.5 + slope.x * 2.0 + slope.y * 1.5, 0.0, 1.0));
    gl_FragColor = vec4((mix(deep, skyCol, window) + vec3(0.25, 0.45, 0.45) * window * (1.0 - window) * 2.0) * lit, 1.0);
  } else {
    vec2 distortion = N.xz * (0.02 + 1.0 / dist) * distortionScale;
    vec3 reflection = texture2D(mirrorSampler, mirrorCoord.xy / mirrorCoord.w + distortion).rgb;
    float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(V, N), 0.0), 5.0);
    body = mix(vec3(0.05, 0.36, 0.33), vec3(0.004, 0.035, 0.085), smoothstep(0.3, 11.0, depth));
    body *= lit * (0.88 + 0.24 * patches) * (1.0 + clamp(vWave, -0.6, 0.8) * 0.25 * sea);
    // Просвет гребней против солнца
    float back = pow(max(dot(normalize(-V.xz), normalize(sunDirection.xz)), 0.0), 3.0);
    body += vec3(0.02, 0.24, 0.18) * smoothstep(0.1, 0.85, vWave) * (0.35 + back) * sea * lit * smoothstep(0.35, 0.75, noise(q / 17.0 - t * 0.1));
    vec3 color = mix(body, reflection * (1.0 - 0.3 * gust), fresnel) * (1.0 - 0.22 * gust);

    // Солнечная дорожка: вытянутый к солнцу блик, рассыпанный на мелкие искры
    vec3 R = reflect(-V, N);
    float az = max(dot(normalize(-V.xz), normalize(sunDirection.xz)), 0.0);
    float lobe = pow(max(dot(R, sunDirection), 0.0), 40.0) * 0.6 + pow(az, 120.0) * 0.4;
    // Размер клетки растёт с расстоянием; две ступени плавно сменяют друг друга
    float lv = max(log2(px * 7.0 / 0.16), 0.0), sz = 0.16 * exp2(floor(lv));
    vec2 flowP = p + t * vec2(0.12, 0.07);
    float sparks = mix(dots(flowP, sz, t), dots(flowP, sz * 2.0, t), fract(lv));
    float far = 1.0 - smoothstep(120.0, 600.0, dist);
    vec3 glint = sunColor * min(lobe * (sparks * 2.2 * far + 0.1), 1.3) * shadow;
    // Пена у кромки и редкие барашки в море
    float breakup = wave(p / 3.1 + t * vec2(0.025, -0.02)).x + wave(p.yx / 1.3 - t * vec2(0.035, 0.03)).y;
    float foam = (1.0 - smoothstep(0.5, 1.9, shore + breakup * 0.9)) * (1.0 - smoothstep(0.1, 0.5, depth));
    foam *= 0.45 + 0.35 * smoothstep(-0.5, 0.5, breakup);
    float ragged = smoothstep(-0.3, 0.6, breakup);
    float cap = sea * smoothstep(0.35, 0.75, vWave) * smoothstep(0.45, 0.75, noise(q / 7.0 - t * 0.3)) * smoothstep(0.4, 0.7, noise(q / 31.0))
      * (0.35 + 0.65 * ragged) * (1.0 - smoothstep(300.0, 700.0, dist));
    float surf = sea * smoothstep(0.55, 0.95, surfPhase(p, shore)) * (1.0 - smoothstep(4.0, 10.0, shore))
      * (0.3 + 0.7 * ragged);
    float stones = rv.z > 0.0 ? rockFoam(p, rv.xy) * (0.35 + 0.65 * smoothstep(-0.4, 0.5,
      wave((p - rv.xy * t * 1.5) / 1.6).x * 2.0)) : 0.0;
    foam = max(max(foam, stones * 0.85), max(cap, surf * 0.8));
    color = mix(color + glint, vec3(0.75, 0.8, 0.82) * (0.6 + 0.4 * shadow), foam);

    // У берега вода прозрачна, под скользящим углом — отражает
    float alpha = mix(smoothstep(0.0, 4.5, depth) * 0.8 + 0.2, 1.0, fresnel);
    alpha = max(alpha * smoothstep(0.0, 0.12, depth), foam * 0.9);
    gl_FragColor = vec4(color, alpha);
  }
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
