// GLSL для plugins/skin.js. Узоры считаются по position (до морфов и скелета), поэтому не плывут.
export const VERTEX_PARS = 'varying vec3 vSkinPos;\n';
export const VERTEX = 'vSkinPos = position;';

const COMMON = /* glsl */`
varying vec3 vSkinPos;
float skinHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 skinHue(float t) { return 0.5 + 0.5 * cos(6.2832 * (t + vec3(0.0, 0.33, 0.67))); }

// нормаль из поля высот h (в метрах) через производные по экрану
vec3 skinBump(vec3 n, float h) {
  vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1);
  vec3 g = abs(det) * n - sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return dot(g, g) > 0.0 ? normalize(g) : n;
}

// черепица: t растёт к хвосту, a — поперёк (период n). Ближний к голове ряд лежит сверху.
// out: xy = место внутри чешуи (-1..1), z = случайное число, w = тень под соседним рядом
vec4 skinTiles(float t, float a, float n) {
  float col = floor(t);
  for (float k = -1.0; k <= 1.0; k++) {
    float i = col + k;
    float off = 0.5 * mod(i, 2.0);
    float j = floor(a - off + 0.5);
    vec2 d = vec2(t - i - 0.5, a - off - j) / vec2(1.0, 0.62);
    float r = length(d * vec2(0.95, 0.85));
    if (r < 1.0 || k == 1.0) {
      float above = length((d + vec2(1.0, 0.8 * (d.y < 0.0 ? 1.0 : -1.0))) * vec2(0.95, 0.85));
      return vec4(d, skinHash(vec2(i, mod(j, n))), smoothstep(1.0, 1.35, above));
    }
  }
  return vec4(0.0);
}

vec3 skinSunDir() {
  #if NUM_DIR_LIGHTS > 0
    return directionalLights[0].direction;
  #else
    return vec3(0.0, 1.0, 0.0);
  #endif
}
vec3 skinSunColor() {
  #if NUM_DIR_LIGHTS > 0
    return directionalLights[0].color;
  #else
    return vec3(0.0);
  #endif
}
// просвет тонкой перепонки: солнце с обратной стороны
float skinThrough(vec3 n) {
  vec3 L = skinSunDir(), V = normalize(vViewPosition);
  return max(dot(-n, L), 0.0) * (0.5 + 1.5 * pow(max(dot(-V, L), 0.0), 4.0));
}
`;

// перья: модель попугая, +Z вперёд, крылья вдоль X
const BIRD = /* glsl */`{
  vec3 p = vSkinPos;
  vec3 V = normalize(vViewPosition);
  if (dot(vEye, vEye) > 0.25) {
    // глаз: радужка и зрачок смотрят вбок-вперёд, веко опускается сверху, влажный блик от солнца
    vec3 e = normalize(vEye);
    float d = distance(e, normalize(vec3(1.0, 0.05, 0.22))), ew = max(fwidth(d), 0.02);
    vec3 col = mix(vec3(0.9, 0.62, 0.12), vec3(0.35, 0.2, 0.05), smoothstep(0.4, 0.72, d));
    col = mix(col, vec3(0.025, 0.015, 0.012), smoothstep(0.72 - ew, 0.72 + ew, d));
    col = mix(vec3(0.003), col, smoothstep(0.34 - ew, 0.34 + ew, d));
    float lid = smoothstep(-0.05, 0.05, e.y - (1.05 - 2.2 * uBlink));
    diffuseColor.rgb = mix(col, vec3(0.55, 0.4, 0.34) * (1.0 - 0.3 * smoothstep(0.25, 0.0, e.y - (1.05 - 2.2 * uBlink))), lid);
    roughnessFactor = mix(0.04, 0.65, lid);
    float glint = 1.0 - smoothstep(0.09, 0.15, distance(e, normalize(vec3(1.0, 0.42, 0.42))));
    totalEmissiveRadiance += vec3(0.9) * glint * (1.0 - lid);
  } else if (diffuseColor.r < 0.05 && diffuseColor.g < 0.02 && p.z > 16.0) {
    // клюв: роговые полоски вдоль изгиба и поры
    float fade = 1.0 - smoothstep(0.08, 0.3, length(fwidth(p)));
    float ridge = sin(length(p.yz - vec2(-1.0, 16.0)) * 9.0);
    float pore = skinHash(floor(p.yz * 5.0 + p.x * 3.0)) - 0.5;
    normal = skinBump(normal, (ridge * 0.004 + pore * 0.003) * fade);
    diffuseColor.rgb = vec3(0.035, 0.03, 0.028) * (1.0 + (ridge * 0.25 + pore * 0.5) * fade);
    roughnessFactor = 0.28;
  } else if (p.y < -6.0 && p.z > -15.5 && p.z < -10.0 && abs(p.x) > 3.0 && diffuseColor.b > diffuseColor.g) {
    // лапы: мелкие щитки
    float fade = 1.0 - smoothstep(0.1, 0.35, length(fwidth(p)));
    vec2 q = vec2(p.z * 2.4, (p.x + p.y) * 2.4);
    q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 c = fract(q) - 0.5;
    float scute = 1.0 - smoothstep(0.25, 0.55, length(c));
    normal = skinBump(normal, scute * 0.008 * fade);
    diffuseColor.rgb = vec3(0.2, 0.17, 0.16) * (0.55 + 0.6 * mix(0.6, scute, fade));
    roughnessFactor = 0.55;
  } else if (vFeather.y >= 0.0) {
    // маховое перо: стержень, бородки, тёмная кромка опахала
    float px = max(fwidth(vFeather.x), 0.02);
    float fade = 1.0 - smoothstep(0.1, 0.45, px);
    float shaft = 1.0 - smoothstep(0.04, 0.1 + px, abs(vFeather.x));
    float phase = (vFeather.y * 9.0 - abs(vFeather.x) * 1.6) * 7.0;
    float barb = sin(phase) * fade * (1.0 - smoothstep(0.6, 1.8, fwidth(phase)));
    float rim = smoothstep(0.6, 1.0, abs(vFeather.x));
    // расщеплённые бородки у края, светлая оторочка и темнеющий кончик
    float cut = vFeather.y * 14.0 - abs(vFeather.x) * 3.0;
    float split = step(0.72, skinHash(vec2(floor(cut), step(0.0, vFeather.x)))) * (1.0 - smoothstep(0.12, 0.3, abs(fract(cut) - 0.5)))
      * smoothstep(0.45, 0.8, abs(vFeather.x)) * fade;
    float lace = smoothstep(0.78, 0.92, abs(vFeather.x)) * fade;
    float mottle = skinHash(floor(vec2(vFeather.x * 6.0, vFeather.y * 30.0))) - 0.5;
    diffuseColor.rgb *= 1.0 + barb * 0.22 - rim * 0.35 + shaft * 0.9 - step(0.0, vFeather.x) * 0.14
      + lace * 0.3 - split * 0.55 + mottle * 0.14 * fade - smoothstep(0.7, 1.0, vFeather.y) * 0.28;
    normal = skinBump(normal, (barb * 0.006 + shaft * 0.018 - split * 0.01) * fade);
    float fres = pow(max(0.0, 1.0 - abs(dot(normal, V))), 2.0);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.4 + 1.5 * skinHue(fres * 0.9 + 0.35)), fres * 0.65);
    roughnessFactor = 0.45;
    totalEmissiveRadiance += (diffuseColor.rgb + 0.03) * skinSunColor() * skinThrough(normal) * 0.3;
  } else {
  float wing = smoothstep(7.0, 10.0, abs(p.x));
  bool flat_ = abs(p.x) > 8.5 || p.z < -11.0; // крыло и хвост: без полюса на спине
  float n = 28.0;
  // неровный край: кончики перьев зубчатые
  float t = -p.z / (flat_ ? 4.2 : 2.9) + sin((p.x + p.y * 0.7) * 7.0) * 0.05 * (1.0 - smoothstep(0.1, 0.3, length(fwidth(p))));
  float a = flat_ ? p.x / 2.0 : atan(p.x, p.y - 2.0) / 6.2832 * n;
  float px = length(fwidth(p)) / 2.4;
  float fade = (1.0 - smoothstep(0.2, 0.65, px)) * (1.0 - smoothstep(15.0, 19.0, p.z)); // клюв гладкий
  vec4 s = skinTiles(t, a, flat_ ? 512.0 : n);
  float shaft = 1.0 - smoothstep(0.03, 0.14, abs(s.y));
  float barb = sin((s.x * 1.4 - abs(s.y)) * 22.0) * (1.0 - smoothstep(0.06, 0.2, px));
  float edge = 1.0 - smoothstep(0.55, 1.0, length(s.xy * vec2(0.95, 0.85)));
  float h = ((s.x + 1.0) * 0.5 * edge + shaft * 0.25 + barb * 0.06) * s.w;
  normal = skinBump(normal, h * 0.028 * fade);
  float tip = smoothstep(0.62, 0.9, length(s.xy * vec2(0.95, 0.85))) * step(0.0, s.x);
  float tone = (s.z - 0.5) * 0.55 + shaft * 0.3 + barb * 0.13 - (1.0 - s.w) * 0.45 - (1.0 - edge) * 0.18 + tip * 0.22;
  diffuseColor.rgb *= 1.0 + (skinHash(vec2(s.z, 3.0)) - 0.5) * vec3(0.3, 0.0, -0.3) * fade;
  diffuseColor.rgb *= 1.0 + tone * fade;
  float fres = pow(max(0.0, 1.0 - abs(dot(normal, normalize(vViewPosition)))), 2.0);
  vec3 irid = skinHue(fres * 0.9 + s.z * 0.15 * fade + 0.35);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.4 + 1.5 * irid) + irid * 0.04, fres * 0.65);
  roughnessFactor = mix(0.62, 0.42 + 0.2 * s.z, fade);
  totalEmissiveRadiance += (diffuseColor.rgb + 0.03) * skinSunColor() * skinThrough(normal) * wing * 0.3
    * (1.0 - 0.35 * shaft * fade);
  }
}`;

// чешуя; uFin: 0 — тело, 1 — плавники
const FISH = /* glsl */`{
  vec3 p = vSkinPos;
  float back = smoothstep(-0.15, 0.65, p.y);
  float belly = 1.0 - smoothstep(-0.55, 0.05, p.y);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.22, 0.3, 0.42), back * (1.0 - uFin * 0.5));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.82, 0.76), belly * 0.35 * (1.0 - uFin));
  diffuseColor.rgb *= mix(0.72, 1.0, uFin);
  // жаберная крышка и глаз
  float gill = length(vec2(p.z - 2.45, p.y * 0.8)) - 0.95;
  diffuseColor.rgb *= 1.0 - (1.0 - smoothstep(0.0, 0.09, abs(gill))) * step(p.z, 2.0) * 0.45 * (1.0 - uFin);
  float eye = length(vec2(p.z - 2.15, p.y - 0.12)) + (1.0 - step(0.08, abs(p.x))) * 9.0 + uFin * 9.0;
  float ew = max(fwidth(eye), 0.008);
  float iris = 1.0 - smoothstep(0.2 - ew, 0.2 + ew, eye);
  float pupil = 1.0 - smoothstep(0.12 - ew, 0.12 + ew, eye);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.55, 0.18), iris);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.004), pupil);
  float fres = pow(max(0.0, 1.0 - abs(dot(normal, normalize(vViewPosition)))), 2.0);
  if (uFin < 0.5) {
    float n = 26.0;
    float px = length(fwidth(p)) * 5.0;
    float fade = (1.0 - smoothstep(0.25, 0.7, px)) * (1.0 - smoothstep(1.7, 2.2, p.z)); // морда гладкая
    vec4 s = skinTiles(-p.z * 4.6, atan(p.x, p.y + 0.1) / 6.2832 * n, n);
    float r = length(s.xy * vec2(0.95, 0.85));
    float h = (s.x + 1.0) * 0.5 * (1.0 - r * r * r * r * 0.6) * s.w;
    normal = skinBump(normal, h * 0.022 * fade);
    diffuseColor.rgb *= 1.0 + ((s.z - 0.5) * 0.35 - (1.0 - s.w) * 0.4 + smoothstep(0.6, 0.95, r) * 0.25) * fade;
    float lip = smoothstep(0.72, 0.86, r) * (1.0 - smoothstep(0.9, 1.0, r)); // светлый край чешуи
    float ridges = sin(r * 34.0) * (1.0 - smoothstep(0.05, 0.16, px));
    float speck = step(0.82, skinHash(floor(vec2(p.z * 40.0, atan(p.x, p.y) * 40.0)))) * (1.0 - smoothstep(0.1, 0.3, px));
    diffuseColor.rgb *= 1.0 + lip * 0.45 * fade + ridges * 0.08 - speck * 0.45;
    vec3 tilt = vec3(s.z, skinHash(vec2(s.z, 1.0)), skinHash(vec2(s.z, 2.0))) - 0.5;
    float spark = pow(max(dot(normalize(normal + tilt * 0.5), normalize(skinSunDir() + normalize(vViewPosition))), 0.0), 40.0);
    totalEmissiveRadiance += (diffuseColor.rgb + 0.15) * skinSunColor() * spark * fade * (1.0 - r * r) * 0.45;
    vec3 irid = skinHue(fres * 1.2 + p.z * 0.09 + s.z * 0.25 * fade);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * (0.3 + 1.7 * irid) + irid * 0.05, 0.12 + fres * 0.55);
    roughnessFactor = mix(0.45, 0.22 + 0.22 * s.z, fade);
  } else {
    float px = length(fwidth(p)) * 9.0;
    float ray = sin(atan(p.y - 0.1, p.z + 1.0) * 70.0) * (1.0 - smoothstep(0.3, 0.9, px));
    float tip = max(smoothstep(0.45, 1.2, abs(p.y - 0.1)), smoothstep(3.0, 4.8, -p.z));
    float bone = smoothstep(0.55, 0.95, ray);
    float joint = step(0.82, fract(length(vec2(p.y - 0.1, p.z + 1.0)) * 9.0)) * (1.0 - smoothstep(0.1, 0.3, px / 9.0));
    normal = skinBump(normal, (ray * 0.006 + bone * 0.008) * (1.0 - joint * 0.5));
    diffuseColor.rgb *= 1.0 + ray * 0.22 + bone * 0.18 - bone * joint * 0.35;
    diffuseColor.a *= mix(0.95, 0.55, tip) + max(ray, 0.0) * 0.2;
    diffuseColor.rgb += skinHue(fres + p.z * 0.1) * fres * 0.15;
    totalEmissiveRadiance += diffuseColor.rgb * skinSunColor() * skinThrough(normal) * 0.3;
    roughnessFactor = 0.3;
  }
}`;

// бабочка: тело у |x| < 0.4, дальше крылья
const INSECT = /* glsl */`{
  vec3 p = vSkinPos;
  float body = 1.0 - smoothstep(0.28, 0.45, abs(p.x));
  float pxs = length(fwidth(p));
  float fres = 1.0 - abs(dot(normal, normalize(vViewPosition)));
  // чешуйки: редкие искры, каждая смотрит чуть в свою сторону
  vec2 cell = floor(p.xz * vec2(16.0, 12.0));
  float fade = 1.0 - smoothstep(0.4, 1.1, pxs * 16.0);
  vec3 tilt = vec3(skinHash(cell), skinHash(cell + 7.3), skinHash(cell + 19.1)) - 0.5;
  vec3 H = normalize(skinSunDir() + normalize(vViewPosition));
  float spark = pow(max(dot(normalize(normal + tilt * 0.9), H), 0.0), 60.0) * fade;
  float wing = 1.0 - body;
  // жилки веером от корня крыла и черепица чешуек
  vec2 root = vec2(abs(p.x) - 0.3, p.z);
  float ang_ = atan(root.y, root.x) * 4.2 + sin(length(root) * 4.0) * 0.18;
  float aw = max(fwidth(ang_), 0.001);
  float veinW = 0.05 / (0.35 + length(root));
  float veins = (1.0 - smoothstep(veinW, veinW + aw * 1.5, abs(fract(ang_) - 0.5))) * (1.0 - smoothstep(0.2, 0.5, aw)) * wing;
  diffuseColor.rgb *= 1.0 - veins * 0.6;
  normal = skinBump(normal, veins * 0.008);
  vec2 sq = p.xz * vec2(30.0, 22.0);
  sq.x += 0.5 * mod(floor(sq.y), 2.0);
  vec2 sf = fract(sq) - vec2(0.5, 0.0);
  float sfade = (1.0 - smoothstep(0.2, 0.6, length(fwidth(sq)))) * wing;
  float scaleLip = 1.0 - smoothstep(0.3, 0.55, length(sf * vec2(1.0, 0.6)));
  diffuseColor.rgb *= 1.0 + ((scaleLip - 0.55) * 0.45 + (skinHash(floor(sq)) - 0.5) * 0.45) * sfade;
  diffuseColor.rgb *= 1.0 + (skinHash(cell + 3.7) - 0.5) * 0.22 * fade * wing;
  totalEmissiveRadiance += (diffuseColor.rgb + 0.08 * skinHue(tilt.x + fres)) * skinSunColor() * spark * wing * 0.7;
  totalEmissiveRadiance += diffuseColor.rgb * sqrt(diffuseColor.rgb) * skinSunColor() * skinThrough(normal) * wing * 0.55;
  // пушок на теле: ворсинки вдоль тела и мягкая светлая кайма
  float hairFade = 1.0 - smoothstep(0.35, 1.0, pxs * 24.0);
  float ang = atan(p.x, p.y - 0.6) * 22.0;
  float hair = skinHash(floor(vec2(ang, p.z * 9.0 + skinHash(vec2(floor(ang), 1.0)) * 3.0))) - 0.5;
  normal = skinBump(normal, hair * 0.0022 * hairFade * body);
  diffuseColor.rgb *= 1.0 + hair * 0.7 * hairFade * body;
  roughnessFactor = mix(roughnessFactor, 0.9, body);
  float rim = pow(clamp(fres + hair * 0.5 * hairFade, 0.0, 1.0), 2.0);
  totalEmissiveRadiance += vec3(0.55, 0.42, 0.28) * skinSunColor() * rim * body * 0.12;
}`;

const BODIES = { bird: BIRD, fish: FISH, insect: INSECT };

const BIRD_VERTEX_PARS = 'attribute vec2 aFeather;\nattribute vec3 aEye;\nvarying vec2 vFeather;\nvarying vec3 vEye;\n';
const BIRD_PARS = 'uniform float uBlink;\nvarying vec2 vFeather;\nvarying vec3 vEye;\n';

export function patch(shader, kind) {
  const bird = kind === 'bird';
  shader.vertexShader = VERTEX_PARS + (bird ? BIRD_VERTEX_PARS : '') + shader.vertexShader
    .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX}${bird ? '\nvFeather = aFeather; vEye = aEye;' : ''}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <lights_physical_pars_fragment>',
      `#include <lights_physical_pars_fragment>\n${COMMON}${kind === 'fish' ? 'uniform float uFin;\n' : ''}${bird ? BIRD_PARS : ''}`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${BODIES[kind]}`);
}
