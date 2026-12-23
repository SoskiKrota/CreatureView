// Материал земли: трава/почва, песок и скалы смешиваются по склону и высоте, оттенок биома — в цвете вершин.
// Скалы кладутся тремя проекциями (не тянутся на обрывах), повторы прячут второй масштаб и крупные пятна.
import * as THREE from 'three';
import { ANTI } from './rock-material.js';

const flat = (r, g, b) => {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
};

// Картинки грузятся в фоне: до загрузки стоят заглушки среднего цвета
function textures() {
  const loader = new THREE.TextureLoader(), uniforms = {};
  const add = (name, file, color, stub) => {
    const u = (uniforms[name] = { value: stub });
    if (color) stub.colorSpace = THREE.SRGBColorSpace;
    loader.load(`textures/${file}.webp`, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (color) t.colorSpace = THREE.SRGBColorSpace;
      u.value = t;
    });
  };
  add('uGround', 'ground_color', true, flat(124, 122, 82));
  add('uGroundN', 'ground_normal', false, flat(128, 128, 255));
  add('uSand', 'sand_color', true, flat(128, 112, 86));
  add('uSandN', 'sand_normal', false, flat(128, 128, 255));
  add('uRock', 'rock_color', true, flat(92, 62, 44));
  add('uRockN', 'rock_normal', false, flat(128, 128, 255));
  return uniforms;
}

const PARS = `
uniform sampler2D uGround, uGroundN, uSand, uSandN, uRock, uRockN;
varying vec3 vGroundPos, vGroundNormal;
varying vec2 vGorge;
float ghash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
${ANTI}
float gnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f *= f * (3.0 - 2.0 * f);
  return mix(mix(ghash(i), ghash(i + vec2(1, 0)), f.x), mix(ghash(i + vec2(0, 1)), ghash(i + 1.0), f.x), f.y);
}
`;

const SURFACE = `
vec3 gp = vGroundPos;
vec3 gn = normalize(vGroundNormal);
float dist = distance(gp, cameraPosition);
float macro = gnoise(gp.xz * 0.045) * 0.65 + gnoise(gp.xz * 0.21) * 0.35;
vec2 uvA = gp.xz / 3.2;
vec2 uvB = mat2(0.8, -0.6, 0.6, 0.8) * gp.xz / 17.0;
float mixB = smoothstep(0.35, 0.65, gnoise(gp.xz * 0.11 + 7.0));

// трава и почва: фактура из картинки, цвет — из биома; пятнами проступает голая земля
vec3 tint = vColor.rgb;
vec3 soilA = anti(uGround, uvA), soilB = texture2D(uGround, uvB).rgb;
vec3 soil = mix(soilA, soilB, 0.25 + 0.4 * mixB);
float luma = dot(soil, vec3(0.3, 0.6, 0.1));
vec3 albedo = tint * mix(vec3(luma / 0.18), soil / vec3(0.2, 0.19, 0.09), 0.45);
albedo = mix(albedo, soil * vec3(0.85, 0.75, 0.65), smoothstep(0.55, 0.78, gnoise(gp.xz * 0.085 + 31.0)) * 0.75);
albedo *= 0.75 + 0.5 * macro;
vec3 bump = antiN(uGroundN, uvA);
float rough = 0.95;

// песок у воды, мокрый темнее и блестит
float sandW = 1.0 - smoothstep(0.9, 2.3, gp.y + (macro - 0.5) * 1.6);
vec3 sand = mix(texture2D(uSand, gp.xz / 2.6).rgb, texture2D(uSand, uvB * 1.7).rgb, 0.3 + 0.3 * mixB) * 1.45;
sand = mix(sand, tint * 1.1, 0.25) * (0.85 + 0.3 * macro);
albedo = mix(albedo, sand, sandW);
bump = mix(bump, texture2D(uSandN, gp.xz / 2.6).xyz * 2.0 - 1.0, sandW);
float wet = (1.0 - smoothstep(0.15, 0.75, gp.y + (macro - 0.5) * 0.35)) * step(-1.5, gp.y);
albedo *= 1.0 - 0.45 * wet;
rough = mix(rough, 0.35, wet);
// дно: темнее и зеленее с глубиной
albedo = mix(albedo, tint * (0.6 + luma * 2.0), 1.0 - smoothstep(-9.0, -1.0, gp.y));

// скалы
vec3 tw = pow(abs(gn), vec3(4.0));
tw /= tw.x + tw.y + tw.z;
vec2 rx = gp.zy / 7.0, ry = gp.xz / 7.0, rz = gp.xy / 7.0;
vec3 rock = anti(uRock, rx) * tw.x + anti(uRock, ry) * tw.y + anti(uRock, rz) * tw.z;
vec3 wide = texture2D(uRock, AR * rx * 0.23).rgb * tw.x + texture2D(uRock, AR * ry * 0.19).rgb * tw.y + texture2D(uRock, AR * rz * 0.27).rgb * tw.z;
// вдали мелкий узор уступает крупному
rock = mix(rock, wide, smoothstep(50.0, 260.0, dist) * 0.7);
float rl = dot(mix(rock, wide, 0.45), vec3(0.3, 0.6, 0.1));
// слои породы на отвесных стенках
float strata = gnoise(vec2(gp.y * 0.45 + gnoise(gp.xz * 0.05) * 3.0, 0.5));
float pa = anoise(vec2(gp.x + gp.z, gp.y * 1.7) * 0.055), pb = anoise(vec2(gp.x - gp.z, gp.y) * 0.017 + 9.0);
rock *= mix(vec3(0.76, 0.79, 0.85), vec3(1.22, 1.13, 1.0), pa) * (0.72 + 0.56 * pb);
rock = mix(vec3(rl), rock, 0.4) * vec3(2.1, 2.05, 2.0) * (0.7 + 0.6 * strata) * (0.8 + 0.4 * macro);
rock = mix(rock, vec3(rl * 3.4 + 0.08), smoothstep(80.0, 112.0, gp.y + macro * 20.0) * 0.6);
float steep = 1.0 - gn.y + (macro - 0.5) * 0.14 + (rl - 0.08) * 0.5;
float rockW = max(smoothstep(0.17, 0.32, steep), smoothstep(36.0, 62.0, gp.y + (macro - 0.5) * 30.0));
rockW *= smoothstep(-2.0, 0.6, gp.y);
float moss = smoothstep(0.62, 0.9, gn.y) * smoothstep(0.42, 0.68, gnoise(gp.xz * 0.19 + 3.0)) * (1.0 - smoothstep(55.0, 90.0, gp.y));
rock = mix(rock, vec3(0.05, 0.095, 0.018) * (0.5 + rl * 8.0), moss * 0.85);
albedo = mix(albedo, rock, rockW);
// каньон виден сверху: тёмные рыжие стенки и светлое сухое русло на дне
albedo *= mix(vec3(1.0), vec3(0.62, 0.4, 0.28), vGorge.y);
albedo = mix(albedo, vec3(0.5, 0.36, 0.2) * (0.75 + 0.5 * macro) * (0.6 + luma * 2.0), vGorge.x * 0.85);

// рельеф из карт нормалей (в мировых осях), вдали гаснет
vec3 nx = antiN(uRockN, rx), ny = antiN(uRockN, ry), nz = antiN(uRockN, rz);
vec3 rockBump = vec3(0.0, nx.y, nx.x) * tw.x + vec3(ny.x, 0.0, -ny.y) * tw.y + vec3(nz.x, nz.y, 0.0) * tw.z;
float fade = 1.0 - 0.7 * smoothstep(40.0, 220.0, dist);
vec3 groundNormal = normalize(gn + mix(vec3(bump.x, 0.0, -bump.y) * 0.8, rockBump * 1.3, rockW) * fade);
diffuseColor.rgb = albedo;
`;

export function makeGroundMaterial() {
  const uniforms = textures();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundPos, vGroundNormal;\nattribute vec2 gorge;\nvarying vec2 vGorge;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vGroundPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vGroundNormal = mat3(modelMatrix) * objectNormal;
vGorge = gorge;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + PARS)
      .replace('#include <color_fragment>', SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(mat3(viewMatrix) * groundNormal);');
  };
  material.customProgramCacheKey = () => 'ground';
  return material;
}
