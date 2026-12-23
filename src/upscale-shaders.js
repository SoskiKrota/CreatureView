// Шейдеры для upscale.js
export const VERT = `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 1.0, 1.0); }`;

const SRGB = `
vec3 toSRGB(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}`;

export const TAA = `
uniform sampler2D inputBuffer, historyBuffer;
uniform highp sampler2D depthBuffer;
uniform mat4 invViewProj, prevViewProj, subjectDelta;
uniform vec4 subject;
uniform float reset;
varying vec2 vUv;
${SRGB}
void main() {
  ivec2 size = textureSize(inputBuffer, 0), p = ivec2(gl_FragCoord.xy);
  vec3 cur = vec3(0.0), m1 = vec3(0.0), m2 = vec3(0.0);
  float depth = 1.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = clamp(p + ivec2(x, y), ivec2(0), size - 1);
    vec3 c = toSRGB(texelFetch(inputBuffer, q, 0).rgb);
    if (x == 0 && y == 0) cur = c;
    m1 += c; m2 += c * c;
    depth = min(depth, texture2D(depthBuffer, (vec2(q) + 0.5) / vec2(size)).r); // ближняя глубина: края силуэтов
  }
  m1 /= 9.0;
  vec3 sigma = sqrt(max(m2 / 9.0 - m1 * m1, 0.0));
  vec4 world = invViewProj * vec4(vec3(vUv, depth) * 2.0 - 1.0, 1.0);
  world /= world.w;
  bool near = subject.w > 0.0 && distance(world.xyz, subject.xyz) < subject.w;
  if (near) world = subjectDelta * world;
  vec4 prev = prevViewProj * world;
  vec2 uv = prev.xy / prev.w * 0.5 + 0.5;
  float speed = length((uv - vUv) * vec2(size));
  float weight = mix(0.1, 0.3, clamp(speed / 8.0, 0.0, 1.0));
  if (near) weight = 0.45;
  if (reset > 0.5 || prev.w <= 0.0 || any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) weight = 1.0;
  vec3 gamma = sigma * (near ? 0.75 : 1.25);
  vec3 history = clamp(texture2D(historyBuffer, uv).rgb, m1 - gamma, m1 + gamma);
  gl_FragColor = vec4(mix(history, cur, weight), 1.0);
}`;

export const EASU = `
uniform sampler2D inputBuffer;
uniform vec2 outSize;
varying vec2 vUv;
float luma(vec3 c) { return c.g + 0.5 * (c.r + c.b); }
void edge(inout vec2 dir, inout float len, float w, float a, float b, float c, float d, float e) {
  float lx = clamp(abs(d - b) / max(max(abs(d - c), abs(c - b)), 1e-5), 0.0, 1.0);
  float ly = clamp(abs(e - a) / max(max(abs(e - c), abs(c - a)), 1e-5), 0.0, 1.0);
  dir += vec2(d - b, e - a) * w;
  len += (lx * lx + ly * ly) * w;
}
void main() {
  ivec2 size = textureSize(inputBuffer, 0);
  vec2 pos = gl_FragCoord.xy / outSize * vec2(size) - 0.5;
  ivec2 base = ivec2(floor(pos));
  vec2 pp = fract(pos);
  const ivec2 off[12] = ivec2[12](ivec2(0,-1), ivec2(1,-1), ivec2(-1,0), ivec2(0,0), ivec2(1,0), ivec2(2,0),
    ivec2(-1,1), ivec2(0,1), ivec2(1,1), ivec2(2,1), ivec2(0,2), ivec2(1,2));
  vec3 c[12];
  float l[12];
  for (int i = 0; i < 12; i++) {
    c[i] = texelFetch(inputBuffer, clamp(base + off[i], ivec2(0), size - 1), 0).rgb;
    l[i] = luma(c[i]);
  }
  vec2 dir = vec2(0.0);
  float len = 0.0;
  edge(dir, len, (1.0 - pp.x) * (1.0 - pp.y), l[0], l[2], l[3], l[4], l[7]);
  edge(dir, len, pp.x * (1.0 - pp.y), l[1], l[3], l[4], l[5], l[8]);
  edge(dir, len, (1.0 - pp.x) * pp.y, l[3], l[6], l[7], l[8], l[10]);
  edge(dir, len, pp.x * pp.y, l[4], l[7], l[8], l[9], l[11]);
  float r = dot(dir, dir);
  dir = r < 1.0 / 32768.0 ? vec2(1.0, 0.0) : dir * inversesqrt(r);
  len *= 0.5;
  len *= len;
  float stretch = 1.0 / max(abs(dir.x), abs(dir.y));
  vec2 len2 = vec2(1.0 + (stretch - 1.0) * len, 1.0 - 0.5 * len);
  float lobe = 0.5 - 0.29 * len, clp = 1.0 / lobe;
  vec3 sum = vec3(0.0);
  float total = 0.0;
  for (int i = 0; i < 12; i++) {
    vec2 o = vec2(off[i]) - pp;
    vec2 v = vec2(dot(o, dir), o.y * dir.x - o.x * dir.y) * len2;
    float d2 = min(dot(v, v), clp);
    float wb = 0.4 * d2 - 1.0, wa = lobe * d2 - 1.0;
    float w = (1.5625 * wb * wb - 0.5625) * wa * wa;
    sum += c[i] * w;
    total += w;
  }
  vec3 lo = min(min(c[3], c[4]), min(c[7], c[8])), hi = max(max(c[3], c[4]), max(c[7], c[8]));
  gl_FragColor = vec4(clamp(sum / total, lo, hi), 1.0);
}`;

export const RCAS = `
uniform sampler2D inputBuffer;
uniform float sharpness, encode;
varying vec2 vUv;
${SRGB}
void main() {
  ivec2 size = textureSize(inputBuffer, 0), p = ivec2(gl_FragCoord.xy);
  vec3 e = texelFetch(inputBuffer, p, 0).rgb;
  if (sharpness > 0.0) {
    vec3 b = texelFetch(inputBuffer, max(p - ivec2(0, 1), ivec2(0)), 0).rgb;
    vec3 d = texelFetch(inputBuffer, max(p - ivec2(1, 0), ivec2(0)), 0).rgb;
    vec3 f = texelFetch(inputBuffer, min(p + ivec2(1, 0), size - 1), 0).rgb;
    vec3 h = texelFetch(inputBuffer, min(p + ivec2(0, 1), size - 1), 0).rgb;
    vec3 mn = min(min(b, d), min(f, h)), mx = max(max(b, d), max(f, h));
    vec3 hitMin = min(mn, e) / max(4.0 * mx, 1e-4);
    vec3 hitMax = (1.0 - max(mx, e)) / min(4.0 * mn - 4.0, -1e-4);
    vec3 l = max(-hitMin, hitMax);
    float lobe = max(-0.1875, min(max(l.r, max(l.g, l.b)), 0.0)) * sharpness;
    e = (lobe * (b + d + f + h) + e) / (4.0 * lobe + 1.0);
  }
  gl_FragColor = vec4(encode > 0.5 ? toSRGB(e) : e, 1.0);
}`;
