// Деревья из GLB: вблизи near, дальше far, совсем далеко — импосторы; смена через узор отбрасывания пикселей
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { proceduralTrees } from './flora-trees.js';
import { bakeImpostors, impostorMaterial, DETAIL_GLSL } from './impostors.js';

// Размеры сняты с моделей; trunk и crown — радиусы столкновения
export const MODELS = {
  oak1: { kind: 'oak', height: 10, trunk: 0.42, crown: 3.6 },
  oak2: { kind: 'oak', height: 8.5, trunk: 0.34, crown: 3.0 },
  pine1: { kind: 'pine', height: 11, trunk: 0.28, crown: 3.0 },
  pine2: { kind: 'pine', height: 9, trunk: 0.25, crown: 2.6 },
  // процедурные (flora-trees.js); stem — высота ствола, low/high — крона (доли высоты)
  palm1: { kind: 'palm', height: 11, trunk: 0.24, crown: 3.0, stem: 0.85, low: 0.75, high: 1, own: true },
  palm2: { kind: 'palm', height: 8, trunk: 0.24, crown: 3.0, stem: 0.8, low: 0.68, high: 1, own: true },
  jungle1: { kind: 'jungle', height: 15, trunk: 0.45, crown: 4.4, low: 0.62, high: 1, own: true },
  birch1: { kind: 'birch', height: 10, trunk: 0.2, crown: 2.6, low: 0.45, high: 0.98, own: true },
};
const NEAR = 22, NEAR_BAND = 4, FAR = 75, FAR_BAND = 8, END = 650;
const SLACK = 3; // запас списков: пересборка раньше, чем он кончится

export function treeObstacles({ x, y, z, s, model }) {
  const m = MODELS[model], h = m.height * s;
  return [
    { x, z, r: m.trunk * s, y0: y - 1, y1: y + h * (m.stem ?? 0.6) },
    m.kind === 'pine'
      ? { x, z, r: m.crown * s, y0: y + h * 0.22, y1: y + h, cone: true }
      : { x, z, r: m.crown * s, y0: y + h * (m.low ?? 0.4), y1: y + h * (m.high ?? 0.9) },
  ];
}

const uTime = { value: 0 }, uFocus = { value: new THREE.Vector3() };

// fadeIn/fadeOut — полосы расстояний появления и исчезновения; соседние уровни берут взаимно дополняющие пиксели
function patch(mat, fadeIn, fadeOut, { wind = 0, flutter = 0, through = 0, detail = '' } = {}) {
  const own = { uIn: { value: new THREE.Vector2(...fadeIn) }, uOut: { value: new THREE.Vector2(...fadeOut) } };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own, { uTime, uFocus });
    s.vertexShader = 'uniform float uTime;\nuniform vec3 uFocus;\nuniform vec2 uIn, uOut;\nvarying vec2 vFade;\nvarying vec3 vObj;\n' +
      s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vObj = position;
      vec3 org = instanceMatrix[3].xyz;
      float dist = distance(org + vec3(0.0, 5.0, 0.0), uFocus);
      vFade = vec2(smoothstep(uIn.x, uIn.y, dist), smoothstep(uOut.x, uOut.y, dist));
      float ph = uTime * 1.3 + org.x * 0.17 + org.z * 0.13;
      float bend = ${wind.toFixed(3)} * position.y * position.y * 0.01;
      transformed.x += sin(ph) * bend;
      transformed.z += cos(ph * 0.8) * bend * 0.6;
      transformed += ${flutter.toFixed(3)} * sin(uTime * 4.0 + position.zxy * 3.0 + org.x);`);
    s.fragmentShader = 'varying vec2 vFade;\n' + s.fragmentShader
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      float dn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (dn >= vFade.x || dn < vFade.y) discard;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * ${through.toFixed(3)};`); // просвет листвы
    if (detail) addDetail(s, detail);  };
  mat.customProgramCacheKey = () => `tree${wind}:${flutter}:${through}:${detail}`;
  return mat;
}

// кора: трещины с рельефом и мох; листва: оттенки, жилки, без видимых с ребра плоскостей
function addDetail(s, detail) {
  const body = detail === 'bark'
    ? `float dH; diffuseColor.rgb = barkDetail(diffuseColor.rgb, vObj, dFine, dH);`
    : `diffuseColor = leafDetail(diffuseColor, map, vMapUv, diffuse, vObj, dFine);
      vec3 flatN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
      diffuseColor.a *= mix(0.3, 1.0, smoothstep(0.06, 0.4, abs(dot(flatN, normalize(vViewPosition)))));`;
  s.fragmentShader = 'varying vec3 vObj;\n' + DETAIL_GLSL + s.fragmentShader
    .replace('#include <map_fragment>', `#include <map_fragment>
      float dFine = 1.0 - smoothstep(0.012, 0.05, length(fwidth(vObj)));
      ${body}`);
  if (detail !== 'bark') return;
  s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
      float det = dot(sx, r1);
      vec3 grad = sign(det) * (dFdx(dH) * r1 + dFdy(dH) * r2);
      normal = normalize(abs(det) * normal - grad * 0.03);`);
}

async function load() {
  const base = import.meta.env.BASE_URL, gltf = new GLTFLoader(), tex = new THREE.TextureLoader();
  const texture = async (name, color = true) => {
    const t = await tex.loadAsync(`${base}textures/${name}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const maps = {};
  for (const kind of ['oak', 'pine']) {
    const [bark, normal, leaves] = await Promise.all([
      texture(`bark_${kind}_color`), texture(`bark_${kind}_normal`, false), texture(`leaves_${kind}`)]);
    maps[kind] = { bark, normal, leaves };
  }
  const own = proceduralTrees(), geo = own.geo;
  Object.assign(maps, own.maps);
  await Promise.all(Object.keys(MODELS).filter((n) => !MODELS[n].own).flatMap((name) => ['near', 'far'].map(async (lod) => {
    const { scene } = await gltf.loadAsync(`${base}models/trees/${name}_${lod}.glb`);
    const parts = {};
    scene.traverse((o) => { if (o.isMesh) parts[o.name.startsWith('leaves') ? 'leaves' : 'trunk'] = o.geometry; });
    geo[`${name}_${lod}`] = parts;
  })));
  return { maps, geo };
}

// spots: [{x, y, z, s, yaw, model}]; onReady вызывается, когда модели и импосторы готовы
export function createTrees(scene, spots, onReady) {
  const group = new THREE.Group();
  group.name = 'trees';
  scene.add(group);
  const d = new THREE.Object3D();
  const hash = (x, z, k) => { const v = Math.sin(x * 12.9898 + z * 78.233 + k) * 43758.5453; return v - Math.floor(v); };
  const items = spots.map((t) => {
    // разброс ширины и оттенка — одинаковый на всех уровнях, иначе на переходе будет скачок
    const w = t.s * (0.92 + hash(t.x, t.z, 1) * 0.16), v = 0.86 + hash(t.x, t.z, 2) * 0.24, warm = hash(t.x, t.z, 3) - 0.5;
    d.position.set(t.x, t.y, t.z);
    d.scale.set(w, t.s, w);
    d.rotation.set(0, 0, 0);
    d.updateMatrix();
    const mi = d.matrix.clone();
    d.rotation.set(0, t.yaw, 0);
    d.updateMatrix();
    return { ...t, m: d.matrix.clone(), mi, tint: new THREE.Color(v * (1 + warm * 0.16), v, v * (1 - warm * 0.12)) };
  });
  let sets = null, camera = null, renderer = null, assets = null, dirty = true;
  const last = new THREE.Vector3(Infinity, 0, 0), lastCam = new THREE.Vector3(), lastDir = new THREE.Vector3();
  const dir = new THREE.Vector3();

  function instanced(geo, mat, cap) {
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.count = 0;
    mesh.frustumCulled = false; // отбор по камере делает rebuild
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  // все дальние деревья — один меш; он же с самого начала узнаёт камеру и renderer для запекания
  const quad = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const info = new THREE.InstancedBufferAttribute(new Float32Array((items.length || 1) * 2), 2);
  quad.setAttribute('aInfo', info);
  const impostors = instanced(quad, new THREE.MeshBasicMaterial(), items.length || 1);
  impostors.name = 'impostors';
  impostors.receiveShadow = false;
  impostors.onBeforeRender = (r, s, cam) => { renderer = r; camera = cam; };
  const tints = { oak: 0xe4f0c8, pine: 0xd8e8d0, palm: 0xffffff, jungle: 0xf0fce0, birch: 0xffffe0 };

  function build({ maps, geo }) {
    const start = performance.now();
    const baked = bakeImpostors(renderer, Object.entries(MODELS).map(([name, { kind }]) => ({
      ...geo[`${name}_far`], bark: maps[kind].bark, leafMap: maps[kind].leaves, leafColor: new THREE.Color(tints[kind]),
    })));
    impostors.material.dispose();
    impostors.material = impostorMaterial(baked, [FAR - FAR_BAND, FAR + FAR_BAND], [END - 80, END],
      { uTime, uFocus, wind: 0.12, through: 0.3 });
    group.userData.bakeMs = Math.round(performance.now() - start);
    const materials = {};
    for (const kind of Object.keys(maps)) {
      const t = maps[kind];
      const bark = () => new THREE.MeshStandardMaterial({ map: t.bark, normalMap: t.normal, roughness: 0.95 });
      const leaf = (alphaTest) => new THREE.MeshStandardMaterial({
        map: t.leaves, alphaTest, side: THREE.DoubleSide, roughness: 0.85,
        color: tints[kind],
      });
      const near = [[-2, -1], [NEAR - NEAR_BAND, NEAR + NEAR_BAND]];
      const far = [[NEAR - NEAR_BAND, NEAR + NEAR_BAND], [FAR - FAR_BAND, FAR + FAR_BAND]];
      materials[kind] = {
        near: [patch(bark(), ...near, { wind: 0.12, detail: 'bark' }), patch(leaf(0.5), ...near, { wind: 0.12, flutter: 0.035, through: 0.3, detail: 'leaf' })],
        far: [patch(bark(), ...far, { wind: 0.12, detail: 'bark' }), patch(leaf(0.35), ...far, { wind: 0.12, through: 0.3, detail: 'leaf' })],
        shadow: [new THREE.MeshBasicMaterial(), new THREE.MeshBasicMaterial({ map: t.leaves, alphaTest: 0.35, side: THREE.DoubleSide })],
      };
    }
    sets = Object.entries(MODELS).map(([name, { kind }], row) => {
      const list = items.filter((t) => t.model === name), cap = Math.min(list.length, 800) || 1;
      const mats = materials[kind];
      const pair = (lod, mat) => [instanced(geo[`${name}_${lod}`].trunk, mat[0], cap), instanced(geo[`${name}_${lod}`].leaves, mat[1], cap)];
      // тени только вблизи и по дешёвой модели: меш рисуется в проходе теней и пуст в основном
      const shadow = pair('far', mats.shadow);
      for (const mesh of shadow) {
        mesh.castShadow = true;
        mesh.onBeforeShadow = () => { mesh.count = mesh.userData.n; };
        mesh.onBeforeRender = () => { mesh.count = 0; };
      }
      return { list, cap, row, near: pair('near', mats.near), far: pair('far', mats.far), shadow };
    });
  }

  function fill(meshes, list) {
    for (const mesh of meshes) {
      list.forEach((t, i) => { mesh.setMatrixAt(i, t.m); mesh.setColorAt(i, t.tint); });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.count = mesh.userData.n = list.length;
      mesh.visible = list.length > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  function rebuild(focus) {
    let cos = -2;
    if (camera) {
      camera.getWorldDirection(dir);
      lastCam.copy(camera.position);
      lastDir.copy(dir);
      const flat = Math.hypot(dir.x, dir.z);
      const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect) + 0.4;
      if (flat > 0.65) cos = Math.cos(Math.min(half, Math.PI));
    }
    const flat = Math.hypot(dir.x, dir.z) || 1;
    let count = 0;
    for (const set of sets) {
      const near = [], far = [], shade = [];
      for (const t of set.list) {
        const dist = Math.hypot(t.x - focus.x, t.y + 5 - focus.y, t.z - focus.z);
        if (dist > END) continue;
        if (dist < NEAR + NEAR_BAND + SLACK) shade.push({ m: t.m, tint: t.tint, dist }); // тень нужна и от деревьев за кадром
        let seen = true;
        if (cos > -2) {
          const dx = t.x - camera.position.x, dz = t.z - camera.position.z, l = Math.hypot(dx, dz);
          seen = l < 9 || (dx * dir.x + dz * dir.z) / (l * flat) > cos;
        }
        if (!seen) continue;
        if (dist < NEAR + NEAR_BAND + SLACK) near.push({ m: t.m, tint: t.tint, dist });
        if (dist > NEAR - NEAR_BAND - SLACK && dist < FAR + FAR_BAND + SLACK) far.push({ m: t.m, tint: t.tint, dist });
        if (dist > FAR - FAR_BAND - SLACK) {
          impostors.setMatrixAt(count, t.mi);
          impostors.setColorAt(count, t.tint);
          info.setXY(count++, set.row, t.yaw);
        }
      }
      for (const list of [near, far]) if (list.length > set.cap) list.sort((a, b) => a.dist - b.dist).length = set.cap;
      fill(set.near, near);
      fill(set.far, far);
      fill(set.shadow, shade.slice(0, set.cap));
    }
    impostors.count = count;
    impostors.instanceMatrix.needsUpdate = info.needsUpdate = true;
    if (impostors.instanceColor) impostors.instanceColor.needsUpdate = true;
  }

  load().then((a) => { assets = a; })
    .catch((e) => console.warn('Деревья не загрузились, остаются конусы', e));

  return (dt, focus) => {
    uTime.value += dt;
    uFocus.value.copy(focus);
    if (!sets) {
      if (!assets || !renderer) return;
      build(assets);
      onReady();
    }
    let turned = false;
    if (camera) {
      camera.getWorldDirection(dir);
      turned = dir.dot(lastDir) < 0.985 || camera.position.distanceTo(lastCam) > 4;
    }
    if (dirty || turned || last.distanceTo(focus) > SLACK - 1) {
      rebuild(focus);
      last.copy(focus);
      dirty = false;
    }
  };
}
