// Дальние деревья: картинки настоящих моделей с 8 сторон (атлас цвета и нормалей) на билборде вокруг вертикали
import * as THREE from 'three';

const VIEWS = 8, TILE = 256, PAD = 1.04;

// Мелкие детали коры и листвы по координатам модели — общие для ближних деревьев и запекания, чтобы цвета совпадали
export const DETAIL_GLSL = `
float dHash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float dNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(dHash(i), dHash(i + vec3(1,0,0)), f.x), mix(dHash(i + vec3(0,1,0)), dHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(dHash(i + vec3(0,0,1)), dHash(i + vec3(1,0,1)), f.x), mix(dHash(i + vec3(0,1,1)), dHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
// h — высота рельефа: 0 на дне трещины
vec3 barkDetail(vec3 col, vec3 p, float fine, out float h) {
  float a = dNoise(p * vec3(13.0, 2.4, 13.0)), b = dNoise(p * vec3(34.0, 9.0, 34.0));
  float crack = smoothstep(0.02, 0.16, abs(a - 0.5) + (b - 0.5) * 0.12);
  h = mix(1.0, crack * 0.8 + b * 0.2, fine);
  col *= mix(1.0, (0.45 + 0.7 * crack) * (0.8 + 0.4 * b), fine);
  float n = dNoise(p * 3.1), moss = smoothstep(2.6, 0.3, p.y + (n - 0.5) * 2.4) * smoothstep(0.35, 0.65, n * 0.7 + b * 0.3);
  return mix(col, vec3(0.055, 0.105, 0.012) * (0.5 + b), moss * 0.85);
}
// второй, отражённый слой той же ветки заполняет пустоты карточки: хвоя и листья мельче и гуще
vec4 leafDetail(vec4 c, sampler2D tex, vec2 uv, vec3 tint, vec3 p, float fine) {
  vec4 t = texture2D(tex, vec2(1.0 - uv.x, uv.y * 1.22 - 0.04));
  if (c.a < 0.5 && t.a > c.a) c = vec4(t.rgb * tint * 0.72, t.a);
  float n = dNoise(p * 1.6), m = dNoise(p * 6.0);
  c.rgb *= mix(vec3(0.66, 0.8, 0.8), vec3(1.34, 1.16, 0.62), smoothstep(0.2, 0.8, n)) * (0.78 + 0.44 * m);
  float g = dNoise(vec3(uv * 110.0, 0.0));
  c.rgb *= mix(1.0, 0.72 + 0.56 * g, fine);
  c.a *= mix(1.0, 0.55 + 0.9 * g, fine); // рваный край вместо ровного
  return c;
}
`;

// Цвет или нормали одной части дерева без освещения
function bakeMaterial(map, color, leaf, normals) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { map: { value: map }, color: { value: color } },
    vertexShader: `varying vec2 vUv; varying vec3 vN, vObj;
      void main() { vUv = uv; vN = normal; vObj = position; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 color; varying vec2 vUv; varying vec3 vN, vObj;
      ${DETAIL_GLSL}
      void main() {
        vec4 t = texture2D(map, vUv);
        t.rgb *= color;
        float fine = 1.0 - smoothstep(0.012, 0.05, length(fwidth(vObj))), h;
        ${leaf ? 't = leafDetail(t, map, vUv, color, vObj, fine);' : 't.rgb = barkDetail(t.rgb, vObj, fine, h);'}
        ${leaf ? 'if (t.a < 0.35) discard;' : ''}
        ${normals
    ? `gl_FragColor = vec4(normalize(vN) * (gl_FrontFacing ? 0.5 : -0.5) + 0.5, ${leaf ? '1.0' : '0.75'});`
    : 'gl_FragColor = vec4(t.rgb, 1.0);'}
      }`,
  });
}

// Расширяет цвет в пустые пиксели (alpha почти 0), чтобы мипмапы не давали тёмную кайму
const dilate = new THREE.ShaderMaterial({
  uniforms: { map: { value: null }, step_: { value: 1 }, texel: { value: new THREE.Vector2() }, tiles: { value: new THREE.Vector2() } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `uniform sampler2D map; uniform float step_; uniform vec2 texel, tiles; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(map, vUv);
      vec2 lo = floor(vUv * tiles) / tiles + texel * 0.5, hi = lo + 1.0 / tiles - texel;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
        if (c.a > 0.0) break;
        vec4 n = texture2D(map, clamp(vUv + vec2(x, y) * texel * step_, lo, hi));
        if (n.a > 0.0) c = vec4(n.rgb, 1.0 / 255.0);
      }
      gl_FragColor = c;
    }`,
});

function atlas(renderer, scene, camera, rows, colorSpace) {
  const make = () => new THREE.WebGLRenderTarget(VIEWS * TILE, rows * TILE, {
    colorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4,
  });
  let a = make(), b = make();
  renderer.setRenderTarget(a);
  renderer.clear();
  renderer.render(scene, camera);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), dilate);
  quad.frustumCulled = false;
  dilate.uniforms.texel.value.set(1 / a.width, 1 / a.height);
  dilate.uniforms.tiles.value.set(VIEWS, rows);
  for (const step of [1, 2, 4, 8, 16]) {
    dilate.uniforms.map.value = a.texture;
    dilate.uniforms.step_.value = step;
    renderer.setRenderTarget(b);
    renderer.render(quad, camera);
    [a, b] = [b, a];
  }
  b.dispose();
  quad.geometry.dispose();
  return a.texture;
}

// models: [{trunk, leaves, bark, leafMap, leafColor}] — по строке атласа на модель
export function bakeImpostors(renderer, models) {
  const rows = models.length;
  const scenes = [new THREE.Scene(), new THREE.Scene()], dims = [], materials = [];
  const place = new THREE.Matrix4(), tmp = new THREE.Matrix4();
  models.forEach((m, row) => {
    let r = 0, y0 = Infinity, y1 = -Infinity;
    for (const geo of [m.trunk, m.leaves]) {
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) {
        r = Math.max(r, Math.hypot(p.getX(i), p.getZ(i)));
        y0 = Math.min(y0, p.getY(i));
        y1 = Math.max(y1, p.getY(i));
      }
    }
    const w = 2 * r * PAD, h = (y1 - y0) * PAD, base = y0 - (h - (y1 - y0)) / 2;
    dims.push(new THREE.Vector3(w, h, base));
    const parts = [[m.trunk, m.bark, new THREE.Color(1, 1, 1), false], [m.leaves, m.leafMap, m.leafColor, true]];
    for (const [geo, map, color, leaf] of parts) {
      scenes.forEach((scene, normals) => {
        const mat = bakeMaterial(map, color, leaf, normals);
        materials.push(mat);
        for (let k = 0; k < VIEWS; k++) {
          const mesh = new THREE.Mesh(geo, mat);
          place.makeTranslation((k + 0.5) * TILE, row * TILE, 0)
            .multiply(tmp.makeScale(TILE / w, TILE / h, 1))
            .multiply(tmp.makeRotationY((-k / VIEWS) * Math.PI * 2))
            .multiply(tmp.makeTranslation(0, -base, 0));
          mesh.matrixAutoUpdate = false;
          mesh.matrix.copy(place);
          mesh.frustumCulled = false;
          scene.add(mesh);
        }
      });
    }
  });
  const camera = new THREE.OrthographicCamera(0, VIEWS * TILE, rows * TILE, 0, -4000, 4000);
  const target = renderer.getRenderTarget(), clear = renderer.getClearColor(new THREE.Color());
  const alpha = renderer.getClearAlpha(), auto = renderer.autoClear;
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = false;
  const color = atlas(renderer, scenes[0], camera, rows, THREE.SRGBColorSpace);
  const normal = atlas(renderer, scenes[1], camera, rows, THREE.NoColorSpace);
  renderer.setRenderTarget(target);
  renderer.setClearColor(clear, alpha);
  renderer.autoClear = auto;
  materials.forEach((m) => m.dispose());
  return { color, normal, dims };
}

// Билборд: освещает и затуманивает обычный MeshStandardMaterial, поэтому цвет совпадает с ближними деревьями.
// fadeIn дополняет fadeOut дальней модели (тот же узор), fadeOut — край мира. Инстанс: aInfo = (строка, поворот).
export function impostorMaterial({ color, normal, dims }, fadeIn, fadeOut, { uTime, uFocus, wind, through }) {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const own = {
    uColor: { value: color }, uNormal: { value: normal }, uDims: { value: dims },
    uIn: { value: new THREE.Vector2(...fadeIn) }, uOut: { value: new THREE.Vector2(...fadeOut) }, uTime, uFocus,
  };
  const rows = dims.length;
  const vary = 'varying vec2 vFade, vQuad;\nvarying float vView;\nflat varying vec2 vInfo;\n';
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own);
    s.vertexShader = `attribute vec2 aInfo;\nuniform float uTime;\nuniform vec3 uFocus, uDims[${rows}];\nuniform vec2 uIn, uOut;\n${vary}` +
      s.vertexShader.replace('#include <begin_vertex>', `
      vec3 org = instanceMatrix[3].xyz;
      float dist = distance(org + vec3(0.0, 5.0, 0.0), uFocus);
      vFade = vec2(smoothstep(uIn.x, uIn.y, dist), smoothstep(uOut.x, uOut.y, dist));
      vec3 dims = uDims[int(aInfo.x)];
      float ang = atan(cameraPosition.x - org.x, cameraPosition.z - org.z);
      vView = mod((ang - aInfo.y) / ${(Math.PI * 2 / VIEWS).toFixed(6)}, ${VIEWS}.0);
      vQuad = uv;
      vInfo = aInfo;
      float ly = dims.z + position.y * dims.y;
      vec3 transformed = vec3(cos(ang), 0.0, -sin(ang)) * position.x * dims.x + vec3(0.0, ly, 0.0);
      float ph = uTime * 1.3 + org.x * 0.17 + org.z * 0.13;
      float bend = ${wind.toFixed(3)} * ly * ly * 0.01;
      transformed.x += sin(ph) * bend;
      transformed.z += cos(ph * 0.8) * bend * 0.6;`);
    s.fragmentShader = `uniform sampler2D uColor, uNormal;\n${vary}` + s.fragmentShader
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      float dn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (dn >= vFade.x || dn < vFade.y) discard;`)
      .replace('#include <map_fragment>', `
      // между соседними видами — растворение по шуму; производные берутся по квадрату, чтобы мип не скакал
      float pick = step(fract(dn * 7.31), smoothstep(0.25, 0.75, fract(vView)));
      vec2 at = vec2((mod(floor(vView) + pick, ${VIEWS}.0) + vQuad.x) / ${VIEWS}.0, (vInfo.x + vQuad.y) / ${rows}.0);
      vec2 gx = dFdx(vQuad) / vec2(${VIEWS}.0, ${rows}.0), gy = dFdy(vQuad) / vec2(${VIEWS}.0, ${rows}.0);
      vec4 texel = textureGrad(uColor, at, gx, gy);
      vec4 nTexel = textureGrad(uNormal, at, gx, gy);
      // в мелких мипах прозрачность усредняется — усиливаем, чтобы кроны не редели и не мерцали
      vec2 px = fwidth(vQuad) * ${TILE}.0;
      float mip = max(0.0, log2(max(px.x, px.y)));
      if (texel.a * (1.0 + mip * 0.3) < 0.45) discard;
      diffuseColor.rgb *= texel.rgb;`)
      .replace('#include <normal_fragment_maps>', `
      vec3 n = nTexel.xyz * 2.0 - 1.0;
      float c = cos(vInfo.y), sn = sin(vInfo.y);
      normal = normalize((viewMatrix * vec4(c * n.x + sn * n.z, n.y, c * n.z - sn * n.x, 0.0)).xyz);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * ${through.toFixed(3)} * smoothstep(0.75, 1.0, nTexel.a);`);
  };
  mat.customProgramCacheKey = () => `impostor${rows}`;
  return mat;
}
