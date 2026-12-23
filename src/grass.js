// Трава пучками изогнутых травинок: вблизи гладкие (4 сегмента), дальше по одному треугольнику.
// Пучки живут в ячейках вокруг зверя, ветер, расступание и исчезание считает вершинный шейдер.
import * as THREE from 'three';
import { heightAt, slopeAt, forestness, tintAt } from './terrain.js';
import { tropicality } from './regions.js';

const CELL = 8, PER_M2 = 8, NEAR = 20, FAR = 90, MARGIN = 4, FAR_SHARE = 0.2;

function rng(seed) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0) / 4294967296;
}

// Пучок: blades плоских сужающихся травинок; uv.y — доля высоты, aBlade — случайное число травинки.
// stems — сухие стебли с колоском (aBlade > 1): шейдер оставляет их лишь у части пучков
function tuft(blades, segments, width, seed, stems = 0) {
  const r = rng(seed), pos = [], uv = [], idx = [], ids = [];
  for (let b = 0; b < blades; b++) {
    const a = r() * 6.283, spread = Math.sqrt(r()) * 0.16, height = 0.17 + r() * r() * 0.3, lean = 0.15 + r() * 0.55;
    const ox = Math.cos(a) * spread, oz = Math.sin(a) * spread, dir = a + (r() - 0.5) * 1.6;
    const dx = Math.cos(dir), dz = Math.sin(dir), start = pos.length / 3;
    for (let s = 0; s <= segments; s++) {
      const t = s / segments, out = lean * height * t * t, y = height * (t - 0.25 * lean * t * t);
      const w = width * (1 - t ** 1.6) * 0.5;
      for (const side of s === segments ? [0] : [-1, 1]) {
        pos.push(ox + dx * out - dz * w * side, y, oz + dz * out + dx * w * side);
        uv.push(side * 0.5 + 0.5, t);
        ids.push((b * 0.618) % 1);
      }
    }
    for (let s = 0; s < segments; s++) {
      const p = start + s * 2;
      if (s === segments - 1) idx.push(p, p + 1, p + 2);
      else idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2);
    }
  }
  for (let k = 0; k < stems; k++) {
    const a = r() * 6.283, h = 0.42 + r() * 0.2, dx = Math.cos(a), dz = Math.sin(a), lean = 0.08 + r() * 0.12;
    const start = pos.length / 3;
    // [доля высоты, полуширина]: ножка, затем колосок
    for (const [t, w] of [[0, 0.004], [0.74, 0.0025], [0.86, 0.012], [1, 0.001]]) {
      for (const side of [-1, 1]) {
        pos.push(dx * lean * t * t - dz * w * side, h * t, dz * lean * t * t + dx * w * side);
        uv.push(side * 0.5 + 0.5, t);
        ids.push(1.01 + k * 0.3);
      }
    }
    for (let s = 0; s < 3; s++) { const p = start + s * 2; idx.push(p, p + 1, p + 2, p + 1, p + 3, p + 2); }
  }
  const geo = new THREE.BufferGeometry().setIndex(idx);
  geo.setAttribute('aBlade', new THREE.Float32BufferAttribute(ids, 1));
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return geo;
}

function material(shared, fadeIn, fadeOut) {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, { uIn: { value: new THREE.Vector2(...fadeIn) }, uOut: { value: new THREE.Vector2(...fadeOut) } });
    shader.vertexShader = `uniform float uTime; uniform vec3 uFocus; uniform vec2 uIn, uOut;
attribute float aBlade;
varying float vTall, vAcross, vDry, vFar; varying vec3 vBlade;
` + shader.vertexShader.replace('#include <project_vertex>', `
vec4 world = instanceMatrix * vec4(transformed, 1.0);
vec3 root = instanceMatrix[3].xyz;
float tip = uv.y * uv.y;
// исчезание: пучок уходит в землю и сужается
float d = distance(root.xz, uFocus.xz) + fract(root.x * 7.31 + root.z * 3.17) * 4.0;
float keep = smoothstep(uIn.x, uIn.y, d) * (1.0 - smoothstep(uOut.x, uOut.y, d));
float pick = fract(aBlade + dot(root.xz, vec2(3.71, 9.13)));
// стебель с колоском есть лишь у части пучков; соседние травинки разной высоты
if (aBlade > 1.0 && pick > 0.22) keep = 0.0;
world.y = root.y + (world.y - root.y) * (0.7 + 0.65 * fract(pick * 7.7));
world.xyz = root + (world.xyz - root) * keep;
vDry = aBlade > 1.0 ? 1.0 : smoothstep(0.78, 0.9, pick);
vAcross = uv.x;
vFar = smoothstep(14.0, 60.0, d);
// порывы бегут волнами по ветру
float wave = dot(root.xz, vec2(0.8, 0.6));
float gust = smoothstep(0.1, 1.0, sin(wave * 0.16 - uTime * 1.7 + sin(root.x * 0.07) * 2.0));
float flutter = sin(uTime * 4.3 + wave * 2.1 + position.x * 23.0) * 0.012;
world.xz += vec2(0.8, 0.6) * (0.02 + gust * 0.11 + flutter) * tip * keep;
world.y -= gust * 0.04 * tip * keep;
// у зверя травинки расступаются
vec2 away = world.xz - uFocus.xz;
float gap = length(away);
float push = (1.0 - smoothstep(0.15, 0.75, gap)) * (1.0 - smoothstep(0.4, 1.3, abs(uFocus.y - root.y)));
world.xz += away / max(gap, 0.05) * push * uv.y * 0.3;
world.y -= push * tip * 0.14;
vTall = uv.y;
vBlade = world.xyz;
vec4 mvPosition = viewMatrix * world;
gl_Position = projectionMatrix * mvPosition;`)
      .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(vBlade, 1.0);');
    shader.fragmentShader = `uniform vec3 uSun, uSunColor;
varying float vTall, vAcross, vDry, vFar; varying vec3 vBlade;
` + shader.fragmentShader
      // нормаль смотрит вверх с обеих сторон: травинка освещена как земля под ней
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
      .replace('#include <color_fragment>', `#include <color_fragment>
vec3 ground = diffuseColor.rgb;
diffuseColor.rgb = mix(ground, vec3(dot(ground, vec3(0.6, 0.9, 0.3))) * vec3(1.35, 1.05, 0.55), vDry);
diffuseColor.rgb *= mix(0.45, 1.55, vTall);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.25, 1.15, 0.75), vTall * vTall);
// светлая средняя жилка и тёмные края; у стеблей зёрна колоска
float side = abs(vAcross - 0.5) * 2.0;
diffuseColor.rgb *= 1.0 + (0.3 * (1.0 - smoothstep(0.05, 0.3, side)) - 0.18 * side) * (1.0 - vFar);
diffuseColor.rgb *= 1.0 - 0.35 * step(0.99, vDry) * step(0.75, vTall) * step(0.5, fract(vTall * 38.0 + side));
// вдали трава сходит в цвет земли под ней
diffuseColor.rgb = mix(diffuseColor.rgb, ground * 1.05, vFar);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float through = pow(max(dot(normalize(vBlade - cameraPosition), uSun), 0.0), 4.0);
totalEmissiveRadiance += diffuseColor.rgb * uSunColor * through * vTall * (1.0 - vFar) * 0.6;`);
  };
  mat.customProgramCacheKey = () => 'grass';
  return mat;
}

// Мелочь под ногами: камешки, опавшие листья, веточки. Видны только в нескольких метрах от зверя.
const LITTER_CELL = 2, LITTER_R = 8;

function litterKinds() {
  const pebble = new THREE.IcosahedronGeometry(1, 0), p = pebble.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.3 * Math.sin(x * 9 + y * 5 + z * 7);
    p.setXYZ(i, x * k, y * k * 0.6, z * k);
  }
  pebble.computeVertexNormals();
  // лист: заострённый, с приподнятыми краями и черешком вдоль оси X
  const rim = [[-0.5, 0.05, 0], [-0.25, 0.14, 0.24], [0.1, 0.11, 0.3], [0.5, 0.17, 0], [0.12, 0.12, -0.27], [-0.24, 0.07, -0.22]];
  const leafPos = [];
  for (let i = 0; i < 6; i++) leafPos.push(0, 0.04, 0, ...rim[(i + 1) % 6], ...rim[i]);
  const leaf = new THREE.BufferGeometry();
  leaf.setAttribute('position', new THREE.Float32BufferAttribute(leafPos, 3));
  leaf.computeVertexNormals();
  // веточка: трёхгранная палочка длиной 1 с изломом
  const twig = new THREE.CylinderGeometry(0.6, 1, 1, 3, 2, true).rotateZ(Math.PI / 2), t = twig.attributes.position;
  for (let i = 0; i < t.count; i++) if (Math.abs(t.getX(i)) < 0.1) t.setZ(i, t.getZ(i) + 4);
  return [
    // geo, шт. на м², предел инстансов, цвета
    { geo: pebble, per: 5, cap: 1000, colors: [0xb3a48a, 0x978871, 0xc4b59a, 0x86715a] },
    { geo: leaf, per: 6, cap: 1200, colors: [0xd29a3c, 0xa8702f, 0xd8b648, 0xb5622c, 0x948c3e] },
    { geo: twig, per: 1.5, cap: 300, colors: [0x9a7750, 0xb09470, 0x7d5f40] },
  ];
}

function createLitter(scene, blocked) {
  const uFocus = { value: new THREE.Vector3() };
  const kinds = litterKinds().map((kind, n) => {
    const mat = new THREE.MeshLambertMaterial({ side: n === 1 ? THREE.DoubleSide : THREE.FrontSide });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uFocus = uFocus;
      shader.vertexShader = 'uniform vec3 uFocus;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        `#include <begin_vertex>\ntransformed *= 1.0 - smoothstep(${LITTER_R - 2}.0, ${LITTER_R}.0, distance(instanceMatrix[3].xz, uFocus.xz));`);
    };
    mat.customProgramCacheKey = () => 'litter';
    const mesh = new THREE.InstancedMesh(kind.geo, mat, kind.cap);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(kind.cap * 3), 3);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.name = 'litter';
    scene.add(mesh);
    return { ...kind, mesh };
  });

  const d = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0), normal = new THREE.Vector3(), tilt = new THREE.Quaternion();
  const c = new THREE.Color(), last = new THREE.Vector3(Infinity, 0, Infinity);

  function put(kind, n, r, x, z) {
    const y = heightAt(x, z);
    if (y < 0.3 || y > 40 || (n === 1 && y < 2.2) || slopeAt(x, z) > 1 || blocked(x, z)) return;
    const { mesh, colors } = kind;
    if (mesh.count >= kind.cap) return;
    normal.set(heightAt(x - 0.5, z) - heightAt(x + 0.5, z), 1, heightAt(x, z - 0.5) - heightAt(x, z + 0.5)).normalize();
    tilt.setFromUnitVectors(up, normal);
    d.quaternion.setFromAxisAngle(up, r() * 6.283).premultiply(tilt);
    const k = r();
    if (n === 0) d.scale.setScalar(0.008 + k * k * k * 0.045);
    else if (n === 1) d.scale.setScalar(0.06 + k * 0.09);
    else d.scale.set(0.12 + k * 0.4, 0.004 + k * 0.008, 0.004 + k * 0.008);
    d.position.set(x, y + (n === 0 ? d.scale.y * 0.25 : n === 1 ? 0.004 + r() * 0.015 : d.scale.y), z);
    d.updateMatrix();
    mesh.setMatrixAt(mesh.count, d.matrix);
    mesh.setColorAt(mesh.count++, c.setHex(colors[(r() * colors.length) | 0]).multiplyScalar(0.8 + r() * 0.4));
  }

  return (focus) => {
    const show = focus.y - heightAt(focus.x, focus.z) < 6;
    for (const { mesh } of kinds) mesh.visible = show;
    if (!show) return;
    uFocus.value.copy(focus);
    if (Math.hypot(focus.x - last.x, focus.z - last.z) < 0.7) return;
    last.copy(focus);
    for (const { mesh } of kinds) mesh.count = 0;
    const span = Math.ceil(LITTER_R / LITTER_CELL), fx = Math.floor(focus.x / LITTER_CELL), fz = Math.floor(focus.z / LITTER_CELL);
    // ближние ячейки первыми: если предел инстансов кончится, то на краю
    const order = [];
    for (let i = fx - span; i <= fx + span; i++) for (let j = fz - span; j <= fz + span; j++) {
      const far = Math.hypot((i + 0.5) * LITTER_CELL - focus.x, (j + 0.5) * LITTER_CELL - focus.z);
      if (far < LITTER_R + 1) order.push([far, i, j]);
    }
    for (const [, i, j] of order.sort((a, b) => a[0] - b[0])) {
      const r = rng(Math.imul(i + 3000, 83492791) ^ Math.imul(j + 3000, 2971215073));
      kinds.forEach((kind, n) => {
        for (let q = 0; q < kind.per * LITTER_CELL * LITTER_CELL; q++) put(kind, n, r, (i + r()) * LITTER_CELL, (j + r()) * LITTER_CELL);
      });
    }
    for (const { mesh } of kinds) mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
  };
}

export function createGrass(scene, blocked) {
  const litter = createLitter(scene, blocked);
  const shared = {
    uTime: { value: 0 }, uFocus: { value: new THREE.Vector3() },
    uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() },
  };
  const layer = (geo, mat, cap) => {
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.name = 'grass';
    scene.add(mesh);
    return mesh;
  };
  // сменяют друг друга на 13–18 м; дальний реже, зато травинки шире
  const near = layer(tuft(12, 4, 0.025, 11, 2), material(shared, [-9, -8], [14, NEAR]), Math.ceil(Math.PI * (NEAR + 10) ** 2 * PER_M2));
  const far = layer(tuft(5, 1, 0.085, 23), material(shared, [14, NEAR], [55, FAR]), Math.ceil(Math.PI * (FAR + 8) ** 2 * PER_M2 * FAR_SHARE));

  const cells = new Map(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();

  function makeCell(cx, cz, tries) {
    const r = rng(Math.imul(cx + 1000, 73856093) ^ Math.imul(cz + 1000, 19349663));
    const want = tries, mats = new Float32Array(want * 16), cols = new Float32Array(want * 3);
    let count = 0;
    for (let i = 0; i < want; i++) {
      const x = (cx + r()) * CELL, z = (cz + r()) * CELL, yaw = r() * 6.283, grow = r();
      const y = heightAt(x, z);
      if (y < 1.3 || y > 34 || slopeAt(x, z) > 0.7 || blocked(x, z) || r() < forestness(x, z) * 0.6) continue;
      // куртины: пятна высокой сочной и низкой желтоватой травы
      const patch = Math.sin(x * 0.53 + Math.sin(z * 0.31) * 2) * Math.sin(z * 0.47 + Math.sin(x * 0.23) * 2);
      const size = (0.6 + grow * grow * 0.8) * (1 + patch * 0.35);
      // три вида травы пятнами: ковыль (высокий, узкий, соломенный), осока (низкая, широкая, тёмная), обычная; в тропиках сочная крупная
      const zone = Math.sin(x * 0.11 + Math.sin(z * 0.07) * 3) * Math.sin(z * 0.13 + Math.sin(x * 0.09) * 2) + (grow - 0.5) * 0.2;
      const [wide, tall, red, green, blue] = tropicality(x, z) > (grow * 7.3) % 1 ? [1.7, 1.4, 0.7, 1.15, 0.8]
        : zone > 0.25 ? [0.7, 1.45, 1.3, 1.1, 0.75] : zone < -0.25 ? [1.5, 0.7, 0.7, 0.85, 1] : [1, 1, 1, 1, 1];
      s.set(size * wide, size * tall * (y < 2.2 ? 0.55 : 1), size * wide);
      m.compose(p.set(x, y - 0.015, z), q.setFromAxisAngle(up, yaw), s).toArray(mats, count * 16);
      tintAt(x, z, y, c);
      const light = 0.85 + grow * 0.3, dry = Math.max(-patch, 0) * 0.25;
      c.setRGB(c.r * light * red * (1 + dry), c.g * light * green, c.b * light * blue * (1 - dry)).toArray(cols, count * 3);
      count++;
    }
    return { mats, cols, count, tries };
  }

  function fill(mesh, focus, reach, share) {
    const n = Math.ceil(reach / CELL) + 1, fx = Math.floor(focus.x / CELL), fz = Math.floor(focus.z / CELL);
    const cap = mesh.instanceMatrix.count;
    mesh.count = 0;
    for (let i = fx - n; i <= fx + n; i++) for (let j = fz - n; j <= fz + n; j++) {
      if (Math.hypot((i + 0.5) * CELL - focus.x, (j + 0.5) * CELL - focus.z) > reach + CELL * 0.7) continue;
      const key = i * 4096 + j;
      let cell = cells.get(key);
      // дальним ячейкам нужна только доля пучков: начало ряда совпадает с полной ячейкой
      const tries = Math.round(CELL * CELL * PER_M2 * share);
      if (!cell || cell.tries < tries) cells.set(key, (cell = makeCell(i, j, tries)));
      const take = Math.min(Math.floor((cell.count * tries) / cell.tries), cap - mesh.count);
      mesh.instanceMatrix.array.set(cell.mats.subarray(0, take * 16), mesh.count * 16);
      mesh.instanceColor.array.set(cell.cols.subarray(0, take * 3), mesh.count * 3);
      mesh.count += take;
    }
    for (const attr of [mesh.instanceMatrix, mesh.instanceColor]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, mesh.count * attr.itemSize);
      attr.needsUpdate = true;
    }
  }

  const last = new THREE.Vector3(Infinity, 0, Infinity);
  return {
    update(dt, focus) {
      litter(focus);
      // с высоты травинки не видны: не рисуем и не пересобираем
      near.visible = focus.y - heightAt(focus.x, focus.z) < 14;
      far.visible = focus.y - heightAt(focus.x, focus.z) < 45;
      if (!far.visible) return;
      shared.uTime.value += dt;
      shared.uFocus.value.copy(focus);
      const { sunDir, rayStrength = 1 } = scene.userData;
      if (sunDir) shared.uSun.value.copy(sunDir).normalize();
      shared.uSunColor.value.setRGB(1, 0.9, 0.6).multiplyScalar(rayStrength);
      if (Math.hypot(focus.x - last.x, focus.z - last.z) < MARGIN) return;
      last.copy(focus);
      fill(near, focus, NEAR + MARGIN, 1);
      fill(far, focus, FAR + MARGIN, FAR_SHARE);
      if (cells.size > 900) {
        for (const key of cells.keys()) {
          const i = Math.round(key / 4096), j = key - i * 4096;
          if (Math.hypot(i * CELL - focus.x, j * CELL - focus.z) > FAR * 2) cells.delete(key);
        }
      }
    },
  };
}
