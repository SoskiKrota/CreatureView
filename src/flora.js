// Растения и грибы: createFlora(scene, world, seed) -> { update(dt, focus), setDensity(k), dispose() }
import * as THREE from 'three';
import { SPECIES, makeVariant, rng } from './flora-shapes.js';
import { tropicality } from './regions.js';

const VARIANTS = 1; // один вариант на вид: каждый лишний — ещё по мешу на вид и уровень
const MARGIN = 2.5; // запас за границей дальности: пересборка раньше, чем он кончится

const NOISE = `
float fh(vec3 p){ p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float fn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(fh(i), fh(i+vec3(1,0,0)), f.x), mix(fh(i+vec3(0,1,0)), fh(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(fh(i+vec3(0,0,1)), fh(i+vec3(1,0,1)), f.x), mix(fh(i+vec3(0,1,1)), fh(i+vec3(1,1,1)), f.x), f.y), f.z); }`;

function makeMaterial(shared, range) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.82, metalness: 0 });
  const uRange = { value: range };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, { uRange });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aData; uniform float uTime, uRange; uniform vec3 uFocus;
varying vec4 vData; varying vec3 vObj; varying vec2 vLeaf; varying float vRnd;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vData = aData; vObj = position; vLeaf = uv;
#ifdef USE_INSTANCING
  vec3 org = instanceMatrix[3].xyz;
  vRnd = fract(sin(dot(org.xz, vec2(12.9898, 78.233))) * 43758.5453);
  float fade = 1.0 - smoothstep(uRange * 0.7, uRange, distance(org.xz, uFocus.xz));
  float gust = 0.55 + 0.45 * sin(uTime * 0.7 - org.x * 0.13 - org.z * 0.09);
  float ph = uTime * 2.3 + org.x * 1.7 + org.z * 2.1 + position.x * 6.0;
  vec3 wind = vec3(sin(ph) * 0.6 + 0.5, 0.0, sin(ph * 1.31 + 1.7) * 0.45) * gust * aData.y;
  mat3 floraRot = mat3(instanceMatrix);
  transformed += (wind * floraRot) / max(dot(floraRot[0], floraRot[0]), 0.001);
  transformed *= fade;
#else
  vRnd = 0.5;
#endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uSunDir, uSunColor;
varying vec4 vData; varying vec3 vObj; varying vec2 vLeaf; varying float vRnd;
${NOISE}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
int kind = int(vData.x + 0.5);
float n1 = fn(vObj * 38.0 + vRnd * 20.0), n2 = fn(vObj * 170.0);
vec3 c = diffuseColor.rgb;
c *= 0.78 + 0.3 * n1 + 0.14 * n2;
if (kind == 0) {
  float x = abs(vLeaf.x - 0.5);
  float mid = 1.0 - smoothstep(0.015, 0.07, x);
  float side = 1.0 - smoothstep(0.0, 0.22, abs(fract((vLeaf.y - x * 0.9) * 6.0) - 0.5));
  c = mix(c, c * 1.55 + vec3(0.02, 0.025, 0.0), max(mid, side * 0.45));
  c = mix(c, vec3(0.16, 0.09, 0.015), smoothstep(0.7, 0.88, fn(vObj * 60.0 + vRnd * 9.0)) * 0.6);
} else if (kind == 1) {
  c *= 0.8 + 0.5 * fn(vObj * 75.0);
  c = mix(c, c * 0.5, smoothstep(0.62, 0.8, fn(vObj * 260.0)));
  c = mix(c, c * 1.4 + vec3(0.06, 0.035, 0.0), (1.0 - smoothstep(0.0, 0.5, vLeaf.y)) * 0.6);
} else if (kind == 2) {
  c *= 0.5 + 0.65 * smoothstep(-0.6, 0.6, sin(vLeaf.x * 402.124 + n1 * 2.0));
} else if (kind == 3) {
  c *= 0.82 + 0.3 * fn(vec3(vObj.x * 500.0, vObj.y * 45.0, vObj.z * 500.0));
} else if (kind == 4) {
  c *= 0.9 + 0.1 * sin(vLeaf.x * 25.0);
} else if (kind == 6) {
  c *= 0.6 + 0.8 * fn(vObj * 320.0);
}
// разброс оттенка по экземплярам, потемнение к земле
if (kind == 0 || kind == 3 || kind == 6) c *= mix(vec3(0.8, 0.95, 0.9), vec3(1.3, 1.08, 0.72), vRnd);
else c *= 0.88 + 0.24 * vRnd;
float ground = smoothstep(0.0, kind == 6 ? 0.025 : 0.13, vObj.y + (n1 - 0.5) * 0.04);
c *= mix(0.38, 1.0, ground);
if (kind == 3) c = mix(vec3(0.045, 0.03, 0.015), c, smoothstep(0.0, 0.05, vObj.y + (n2 - 0.5) * 0.05));
diffuseColor.rgb = c;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.2 + 0.35 * fn(vObj * 90.0), vData.w);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
vec3 sunV = normalize(mat3(viewMatrix) * uSunDir);
vec3 eye = normalize(vViewPosition);
float through = max(dot(-normal, sunV), 0.0) * 0.55 + pow(max(dot(-eye, sunV), 0.0), 3.0) * 0.8;
totalEmissiveRadiance += diffuseColor.rgb * vec3(1.15, 1.2, 0.6) * uSunColor * through * vData.z;`);
  };
  m.customProgramCacheKey = () => 'flora';
  return m;
}

export function createFlora(scene, world, seed = 1) {
  const sun = world.sun;
  const sunDir = sun?.isVector3 ? sun.clone() : sun?.position
    ? sun.position.clone().sub(sun.target?.position ?? new THREE.Vector3()) : new THREE.Vector3(0.5, 0.7, 0.3);
  const shared = {
    uTime: { value: 0 }, uFocus: { value: new THREE.Vector3() }, uSunDir: { value: sunDir.normalize() },
    uSunColor: { value: (sun?.color?.clone() ?? new THREE.Color(0xfff0d8)).multiplyScalar(Math.min(sun?.intensity ?? 3, 4) * 0.22) },
  };
  const group = new THREE.Group();
  group.name = 'flora';
  scene.add(group);
  const materials = new Map();
  const water = world.waterLevel ?? 0, lake = world.lake, half = (world.size ?? 600) / 2;

  const hash = (x, z, k) => {
    let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263) ^ Math.imul(k + seed * 101, 1274126177);
    h = Math.imul(h ^ (h >>> 13), 1103515245);
    return ((h ^ (h >>> 16)) >>> 0);
  };
  const smooth = (x, z, scale, k) => {
    const px = x / scale, pz = z / scale, ix = Math.floor(px), iz = Math.floor(pz);
    let fx = px - ix, fz = pz - iz;
    fx *= fx * (3 - 2 * fx); fz *= fz * (3 - 2 * fz);
    const v = (a, b) => hash(a, b, k) / 4294967296;
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(v(ix, iz), v(ix + 1, iz), fx),
      THREE.MathUtils.lerp(v(ix, iz + 1), v(ix + 1, iz + 1), fx), fz);
  };
  const step = THREE.MathUtils.smoothstep;

  // вероятность вида в точке
  function suit(sp, id, x, z, y, slope, nx, nz) {
    if (Math.abs(x) > half || Math.abs(z) > half) return 0;
    const biome = world.biomeAt?.(x, z);
    if (sp.biome === 'shore') {
      const d = lake ? Math.hypot(x - lake.x, z - lake.z) - lake.radius : 0;
      const wet = d <= 20 || biome === 'river' || biome === 'swamp';
      if (!wet || y < water - 0.45 || y > water + 0.45) return 0;
      return step(smooth(x, z, 5, 7), 0.35, 0.6);
    }
    if (y < water + 0.35 || slope > 0.75) return 0;
    // цветы — на лугу, папоротники, грибы и мох — в лесу
    if (biome && biome !== 'forest' && biome !== 'meadow' && biome !== 'swamp') return 0;
    if (biome && sp.biome === 'meadow' && biome !== 'meadow') return 0;
    if (biome && sp.biome === 'shade' && biome === 'meadow') return 0;
    if (sp.biome === 'tropic') return tropicality(x, z) * (0.35 + 0.65 * step(smooth(x, z, 3, 20 + id), 0.35, 0.65)) * (1 - step(slope, 0.35, 0.75));
    const away = -(nx * sunDir.x + nz * sunDir.z); // склон от солнца
    const shade = step(smooth(x, z, 17, 1) + away * 0.5, 0.46, 0.6);
    const patch = step(smooth(x, z, sp.cell * 0.8, 20 + id), 0.4, 0.68);
    const flat = 1 - step(slope, 0.35, 0.75);
    // общие для всех видов куртины: растения растут вместе, между ними проплешины
    const clump = sp.biome === 'edge' ? 1 : 0.06 + 0.94 * step(smooth(x, z, 2.2, 99), 0.5, 0.68);
    if (sp.biome === 'shade') return (0.35 + 0.65 * shade) * patch * flat * clump;
    if (sp.biome === 'meadow') return (1 - shade * 0.9) * patch * flat * clump;
    if (sp.biome === 'edge') return (1 - Math.abs(shade - 0.5) * 1.2) * patch;
    return 0.6 * flat * clump;
  }

  const layers = SPECIES.map((sp, id) => {
    if (!materials.has(sp.range)) materials.set(sp.range, makeMaterial(shared, sp.range));
    const cap = Math.ceil(Math.PI * (sp.range + MARGIN) ** 2 * sp.per * 0.6) + 8;
    const meshes = [];
    for (let v = 0; v < VARIANTS; v++)
      for (let l = 0; l < (sp.lod ? 2 : 1); l++) {
        const mesh = new THREE.InstancedMesh(makeVariant(sp, v, l === 1, seed), materials.get(sp.range), cap);
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        mesh.name = `flora-${sp.key}-${v}-${l}`;
        meshes.push(mesh);
        group.add(mesh);
      }
    // ячейки от ближних к дальним, чтобы при переполнении пропадали только дальние
    const n = Math.ceil((sp.range + MARGIN) / sp.cell) + 1, offsets = [];
    for (let i = -n; i <= n; i++)
      for (let j = -n; j <= n; j++) offsets.push([i, j, Math.hypot(i, j)]);
    offsets.sort((a, b) => a[2] - b[2]);
    return { sp, id, cap, meshes, offsets, cells: new Map() };
  });

  const q = new THREE.Quaternion(), qy = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const normal = new THREE.Vector3(), pos = new THREE.Vector3(), scl = new THREE.Vector3();

  function makeCell(layer, cx, cz) {
    const { sp, id } = layer, r = rng(hash(cx, cz, id + 40)), list = [];
    const want = sp.cell * sp.cell * sp.per * 2; // двойной запас под setDensity(2)
    const count = Math.floor(want + r());
    for (let i = 0; i < count; i++) {
      const x = (cx + r()) * sp.cell, z = (cz + r()) * sp.cell;
      const rank = r(), pick = r(), yaw = r() * 6.283, size = 0.75 + r() * 0.5, v = Math.floor(r() * VARIANTS);
      const y = world.heightAt(x, z), e = 0.4;
      const dx = (world.heightAt(x + e, z) - y) / e, dz = (world.heightAt(x, z + e) - y) / e;
      normal.set(-dx, 1, -dz).normalize();
      if (pick >= suit(sp, id, x, z, y, Math.hypot(dx, dz), normal.x, normal.z)) continue;
      normal.lerp(up, sp.sway ? 0.65 : 0.15).normalize();
      q.setFromUnitVectors(up, normal).multiply(qy.setFromAxisAngle(up, yaw));
      pos.set(x, y - 0.006, z);
      list.push({ x, z, v, rank: rank * 2, m: new THREE.Matrix4().compose(pos, q, scl.setScalar(size)) });
    }
    return list;
  }

  let density = 1, dirty = true;
  const last = new THREE.Vector3(Infinity, 0, Infinity);

  function rebuild(focus) {
    for (const layer of layers) {
      const { sp, meshes, cells, offsets } = layer;
      const fx = Math.floor(focus.x / sp.cell), fz = Math.floor(focus.z / sp.cell);
      const reach = sp.range + MARGIN, used = new Set(), levels = sp.lod ? 2 : 1;
      for (const mesh of meshes) mesh.count = 0;
      for (const [i, j, d] of offsets) {
        if ((d - 1.5) * sp.cell > reach) break;
        const key = (fx + i) + ',' + (fz + j);
        let list = cells.get(key);
        if (!list) cells.set(key, (list = makeCell(layer, fx + i, fz + j)));
        used.add(key);
        for (const it of list) {
          const dist = Math.hypot(it.x - focus.x, it.z - focus.z);
          if (it.rank >= density || dist > reach) continue;
          const mesh = meshes[it.v * levels + (sp.lod && dist > sp.lod ? 1 : 0)];
          if (mesh.count < layer.cap) mesh.setMatrixAt(mesh.count++, it.m);
        }
      }
      for (const key of cells.keys()) if (!used.has(key)) cells.delete(key);
      for (const mesh of meshes) {
        mesh.visible = mesh.count > 0;
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16);
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  return {
    update(dt, focus) {
      // с высоты растения не видны: не рисуем и не пересобираем
      group.visible = focus.y - world.heightAt(focus.x, focus.z) < 30;
      if (!group.visible) return;
      shared.uTime.value += dt;
      shared.uFocus.value.copy(focus);
      if (dirty || Math.hypot(focus.x - last.x, focus.z - last.z) > MARGIN * 0.8) {
        rebuild(focus);
        last.copy(focus);
        dirty = false;
      }
    },
    setDensity(k) {
      density = THREE.MathUtils.clamp(k, 0, 2);
      dirty = true;
    },
    dispose() {
      scene.remove(group);
      for (const layer of layers) for (const mesh of layer.meshes) { mesh.geometry.dispose(); mesh.dispose(); }
      for (const m of materials.values()) m.dispose();
    },
  };
}

export { makeMaterial };
