// Живые чудеса мира: Древо-мать, роща гигантских грибов, скелет кита на берегу.
import * as THREE from 'three';
import { place } from '../places.js';
import { rng, motherTree, leafClump, vine, mushroomStem, mushroomCap, mushroomGills, whaleSkeleton } from '../living-shapes.js';

const uTime = { value: 0 };
const groups = []; // { group, x, z, far }
let spores, gillMat, capMat, sporeMat;
let glow = 0;

function texture(name, color = true) {
  const t = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/${name}.webp`);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Ветер в вершинном шейдере; amp — код смещения в метрах мира по instanceMatrix
function sway(material, key, code) {
  material.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vec3 org = instanceMatrix[3].xyz;
float scl = length(instanceMatrix[0].xyz);
${code}`);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

function instanced(geo, mat, list, place_, shadow = true) {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  const d = new THREE.Object3D(), c = new THREE.Color();
  list.forEach((item, i) => {
    d.position.set(0, 0, 0); d.rotation.set(0, 0, 0); d.scale.setScalar(1);
    const color = place_(d, item, c);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
    if (color) mesh.setColorAt(i, c);
  });
  mesh.castShadow = shadow;
  mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function addPlace(ctx, id, far) {
  const p = place(id);
  const group = new THREE.Group();
  group.name = 'living:' + id;
  const y = ctx.world.heightAt(p.x, p.z);
  group.position.set(p.x, y, p.z);
  ctx.scene.add(group);
  groups.push({ group, x: p.x, z: p.z, far });
  const ground = (x, z) => ctx.world.heightAt(p.x + x, p.z + z) - y;
  const collide = (list) => ctx.world.addObstacles?.(list.map((o) => ({ x: o.x + p.x, z: o.z + p.z, r: o.r, y0: o.y0 + y, y1: o.y1 + y })));
  return { group, ground, collide, p, y };
}

function buildTree(ctx) {
  const { group, ground, collide } = addPlace(ctx, 'tree', 900);
  const t = motherTree(ground);
  const bark = new THREE.MeshStandardMaterial({
    map: texture('bark_oak_color'), normalMap: texture('bark_oak_normal', false), color: 0xc9b49a, roughness: 0.95, side: THREE.DoubleSide,
  });
  const trunk = new THREE.Mesh(t.bark, bark);
  trunk.castShadow = trunk.receiveShadow = true;
  const inner = new THREE.Mesh(t.hollow, new THREE.MeshStandardMaterial({ color: 0x1c120a, roughness: 1, side: THREE.BackSide }));
  // дупло открыто: вырезаем тот же вход и во внутренней сфере
  const p = t.hollow.attributes.position, idx = t.hollow.index.array, keep = [];
  for (let i = 0; i < idx.length; i += 3) {
    let x = 0, z = 0;
    for (let k = 0; k < 3; k++) { x += p.getX(idx[i + k]) / 3; z += p.getZ(idx[i + k]) / 3; }
    const a = Math.atan2(z, x) - 0.9;
    if (Math.hypot(x, z) > 1.6 && Math.cos(a) > 0.84) continue;
    keep.push(idx[i], idx[i + 1], idx[i + 2]);
  }
  t.hollow.setIndex(keep);

  const leafMat = sway(new THREE.MeshStandardMaterial({
    map: texture('leaves_oak'), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.8,
    emissive: 0x141c06,
  }), 'mother-leaf', `float ph = uTime * 1.3 + org.x * 0.3 + org.z * 0.27 + position.x * 3.0;
transformed += vec3(sin(ph), sin(ph * 1.7 + position.z * 4.0) * 0.6, cos(ph * 0.8)) * 0.28 / scl;`);
  const leaves = instanced(leafClump(), leafMat, t.leaves, (d, l, c) => {
    d.position.copy(l.p); d.rotation.y = l.ry; d.scale.setScalar(l.s);
    c.setRGB(0.75 + l.c * 0.45, 0.9 + l.c * 0.2, 0.7);
    return true;
  });
  const vineMat = sway(new THREE.MeshStandardMaterial({ color: 0x4c6a2a, side: THREE.DoubleSide, roughness: 0.9 }), 'mother-vine',
    `float hang = -position.y;
float ph = uTime * 0.9 + org.x * 0.5 + org.z * 0.4;
transformed.x += sin(ph + hang * 2.0) * hang * 0.9;
transformed.z += cos(ph * 0.8) * hang * 0.6;`);
  const vines = instanced(vine(), vineMat, t.vines, (d, v) => { d.position.copy(v.p); d.rotation.y = v.ry; d.scale.set(1, v.len, 1); }, false);
  group.add(trunk, inner, leaves, vines);
  collide(t.obstacles);
}

function buildMushrooms(ctx) {
  const { group, ground, collide, p } = addPlace(ctx, 'mushrooms', 550);
  const rand = rng(21), list = [], obstacles = [];
  for (let tries = 0; list.length < 52 && tries < 1500; tries++) {
    const a = rand() * 6.283, r = Math.sqrt(rand()) * p.r;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const h = list.length < 8 ? 10 + rand() * 5 : 3 + rand() ** 2 * 8;
    if (ctx.world.heightAt(p.x + x, p.z + z) < -0.6) continue;
    if (list.some((m) => Math.hypot(m.x - x, m.z - z) < (m.h + h) * 0.3)) continue;
    list.push({ x, z, y: ground(x, z) - h * 0.03, h, ry: rand() * 6.3, tx: (rand() - 0.5) * 0.14, tz: (rand() - 0.5) * 0.14, hue: rand() });
    obstacles.push({ x, z, r: h * 0.06, y0: ground(x, z) - 1, y1: ground(x, z) + h * 0.75 });
    obstacles.push({ x, z, r: h * 0.34, y0: ground(x, z) + h * 0.84, y1: ground(x, z) + h * 0.98 });
  }
  const put = (d, m, c) => {
    d.position.set(m.x, m.y, m.z); d.rotation.set(m.tx, m.ry, m.tz); d.scale.setScalar(m.h);
    c.setHSL(m.hue < 0.6 ? 0.02 + m.hue * 0.12 : 0.68 + (m.hue - 0.6) * 0.45, 0.5, 0.42);
  };
  const stemMat = new THREE.MeshStandardMaterial({ color: 0xd9cdb4, roughness: 0.85, emissive: 0x3a8a80, emissiveIntensity: 0 });
  capMat = new THREE.MeshStandardMaterial({ roughness: 0.55, side: THREE.DoubleSide });
  // светлые бородавки и свечение цветом шляпки
  capMat.onBeforeCompile = (s) => {
    s.uniforms.uGlow = capMat.userData.glow = { value: glow };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObj = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vObj;\nuniform float uGlow;')
      .replace('#include <color_fragment>', `#include <color_fragment>
float spot = smoothstep(0.55, 0.8, sin(vObj.x * 47.0 + sin(vObj.z * 31.0)) * sin(vObj.z * 41.0 + sin(vObj.x * 23.0)));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82, 0.76, 0.6), spot * 0.85);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += (diffuseColor.rgb * 0.35 + spot * vec3(0.25, 0.7, 0.6)) * uGlow;`);
  };
  gillMat = new THREE.MeshStandardMaterial({ color: 0xe8d3b0, vertexColors: true, side: THREE.DoubleSide, roughness: 0.9, emissive: 0x35d6c0, emissiveIntensity: 0 });
  gillMat.userData.stem = stemMat;
  group.add(
    instanced(mushroomStem(), stemMat, list, (d, m, c) => { put(d, m, c); }),
    instanced(mushroomCap(), capMat, list, (d, m, c) => { put(d, m, c); return true; }),
    instanced(mushroomGills(), gillMat, list, (d, m, c) => { put(d, m, c); }, false),
  );

  const n = 900, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const m = list[i % list.length], a = rand() * 6.283, r = Math.sqrt(rand()) * m.h * 0.7;
    pos.set([m.x + Math.cos(a) * r, m.y + rand() * m.h * 1.1, m.z + Math.sin(a) * r], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  sporeMat = new THREE.PointsMaterial({ color: 0x9ffbe6, size: 0.14, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  sporeMat.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float ph = position.x * 1.7 + position.z * 2.3;
transformed += vec3(sin(uTime * 0.4 + ph), 0.0, cos(uTime * 0.33 + ph)) * 0.8;
transformed.y += mod(uTime * 0.25 + ph, 3.0) - 1.5;`);
  };
  spores = new THREE.Points(g, sporeMat);
  group.add(spores);
  collide(obstacles);
}

function buildWhale(ctx) {
  const { group, ground, collide } = addPlace(ctx, 'whale', 500);
  const w = whaleSkeleton(ground);
  const bone = new THREE.MeshStandardMaterial({ color: 0xd8cfb6, roughness: 0.82, side: THREE.DoubleSide });
  // мох сверху и у песка, трещины и пятна
  bone.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vW; varying vec3 vN;
float bh(vec3 p){ return fract(sin(dot(p, vec3(12.99, 78.23, 37.7))) * 43758.5453); }
float bn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(bh(i), bh(i+vec3(1,0,0)), f.x), mix(bh(i+vec3(0,1,0)), bh(i+vec3(1,1,0)), f.x), f.y),
             mix(mix(bh(i+vec3(0,0,1)), bh(i+vec3(1,0,1)), f.x), mix(bh(i+vec3(0,1,1)), bh(i+vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float a = bn(vW * 1.3), b = bn(vW * 7.0);
diffuseColor.rgb *= 0.72 + 0.28 * a + 0.18 * b;
float moss = smoothstep(0.5, 0.72, bn(vW * 0.6) * 0.65 + b * 0.35 + max(vN.y, 0.0) * 0.18);
diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.04, 0.09, 0.015), vec3(0.17, 0.24, 0.05), b), moss);`);
  };
  const mesh = new THREE.Mesh(w.geometry, bone);
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  collide(w.obstacles);
}

export default {
  init(ctx) {
    buildTree(ctx);
    buildMushrooms(ctx);
    buildWhale(ctx);
  },
  update(dt, active, ctx) {
    if (!ctx.paused) uTime.value += dt;
    const night = THREE.MathUtils.clamp(((ctx.daytime?.night ?? 0) - 0.4) / 0.4, 0, 1);
    glow = night * (0.85 + 0.15 * Math.sin(uTime.value * 1.4));
    if (capMat?.userData.glow) capMat.userData.glow.value = glow * 0.9;
    if (gillMat) {
      gillMat.emissiveIntensity = glow * 1.4;
      gillMat.userData.stem.emissiveIntensity = glow * 0.35;
      sporeMat.opacity = night * 0.9;
      spores.visible = night > 0.01;
    }
  },
  view(dt, active, ctx) {
    const c = ctx.camera.position;
    for (const g of groups) g.group.visible = Math.hypot(c.x - g.x, c.z - g.z) < g.far;
  },
};
