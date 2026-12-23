import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Процедурный осьминог: мантия, глаза, 8 щупалец с присосками. Морда смотрит по +Z, низ щупалец при ползании на y = 0.
// Всё гнётся и красится в шейдере; creature только крутит uniforms.
const ARMS = 8, SEG = 24, SIDES = 7, LEN = 1.9;

function skinMaterial(u) {
  const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.44, clearcoat: 0.5, clearcoatRoughness: 0.2, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 aArm; // t вдоль щупальца, угол корня, кольцевой угол, тип: 0 мантия, 1 щупальце, 2 присоска
        attribute vec3 aLocal; // точка сечения щупальца; position у щупалец — поза покоя (по ней вид из глаз решает, что видно)
        uniform float uPhase, uSwim, uCrawl, uPulse, uBreath, uBump, uCamo;
        varying vec3 vSkin; varying float vSucker, vDist, vCup;
        float hsh(vec3 p){ return fract(sin(dot(p, vec3(17.1, 31.7, 11.9))) * 4375.5); }
        float noise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hsh(i), hsh(i + vec3(1,0,0)), f.x), mix(hsh(i + vec3(0,1,0)), hsh(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(hsh(i + vec3(0,0,1)), hsh(i + vec3(1,0,1)), f.x), mix(hsh(i + vec3(0,1,1)), hsh(i + vec3(1,1,1)), f.x), f.y), f.z); }
        // ось щупальца: ползание — веером по дну, плавание — пучком к морде (тело при этом развёрнуто мантией вперёд)
        vec3 spine(float t, float a){
          vec2 d = vec2(sin(a), cos(a));
          float wave = sin(uPhase - t * 6.0 + a * 3.0 + sin(a * 5.0) * 1.5); // у каждого своя фаза
          float r = 0.22 + t * ${LEN.toFixed(1)} * 0.9 * (1.0 - 0.12 * t);
          r *= 1.0 + uCrawl * t * (0.08 * max(d.y, 0.0) + 0.1 * sin(uPhase + a * 2.5)); // по очереди вытягиваются
          float curl = sin(a * 5.0 + 1.0) * t * t * 1.5 + wave * t * 0.22 * (0.4 + uCrawl) + uCrawl * 0.35 * t * d.x; // при ползании тянутся вперёд
          float c = cos(curl), sn = sin(curl);
          vec2 q = mat2(c, sn, -sn, c) * d;
          vec3 crawl = vec3(q.x * r, mix(0.42, 0.11 * (1.0 - t) + 0.02, smoothstep(0.0, 0.4, t)) + max(0.0, wave) * uCrawl * 0.16 * sin(t * 3.14), q.y * r);
          float open = 0.2 + (1.0 - 1.35 * uPulse) * 0.34 * sin(t * 2.6) + 0.07 * wave * t;
          vec3 swim = vec3(d.x * open, 0.45 + d.y * open * 0.8 - 0.1 * t, t * ${LEN.toFixed(1)} + 0.1);
          return mix(crawl, swim, uSwim);
        }`)
      .replace('#include <beginnormal_vertex>', `
        vec3 objectNormal = normal; vec3 bent = position;
        vSucker = step(1.5, aArm.w);
        vCup = step(2.5, aArm.w);
        if (aArm.w > 0.5) {
          float t = aArm.x;
          vec3 c = spine(t, aArm.y), tg = normalize(spine(t + 0.03, aArm.y) - c);
          vec3 side = normalize(cross(vec3(0.0, 1.0, 0.0), tg) + vec3(1e-4, 0.0, 0.0));
          vec3 up = cross(tg, side);
          // присоски всегда смотрят вниз
          bent = c + side * aLocal.x + up * aLocal.y + tg * aLocal.z;
          objectNormal = side * normal.x + up * normal.y + tg * normal.z;
          vSkin = vec3(t * 2.0, aArm.y * 2.0, aArm.z * 0.15);
          vDist = 0.35 + t * 1.8;
        } else {
          float br = 1.0 + uBreath * 0.07 - uPulse * 0.12;
          if (position.z < 0.15) { bent.x *= br; bent.y = 0.6 + (bent.y - 0.6) * br; bent.z -= uPulse * 0.1; }
          bent = mix(bent, vec3(bent.x * 0.9, bent.y - 0.04, bent.z), uSwim);
          vSkin = position;
          vDist = length(position - vec3(0.0, 0.62, 0.1));
        }
        float warts = pow(noise(vSkin * 9.0), 3.0) + 0.5 * noise(vSkin * 21.0) + 0.35 * pow(noise(vSkin * 38.0), 2.0);
        bent += objectNormal * uBump * (warts - 0.3) * (aArm.w > 1.5 ? 0.0 : (aArm.w > 0.5 ? 0.06 * (1.0 - aArm.x) : 0.13));`)
      .replace('#include <begin_vertex>', 'vec3 transformed = bent;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uCamo, uTime, uLand, uDry; uniform vec3 uColorA, uColorB, uColorC;
        varying vec3 vSkin; varying float vSucker, vDist, vCup;
        float hsh(vec3 p){ return fract(sin(dot(p, vec3(17.1, 31.7, 11.9))) * 4375.5); }
        float noise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(hsh(i), hsh(i + vec3(1,0,0)), f.x), mix(hsh(i + vec3(0,1,0)), hsh(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(hsh(i + vec3(0,0,1)), hsh(i + vec3(1,0,1)), f.x), mix(hsh(i + vec3(0,1,1)), hsh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `
        float n1 = noise(vSkin * 5.0), n2 = noise(vSkin * 15.0);
        vec3 own = mix(vec3(0.42, 0.075, 0.035), vec3(0.75, 0.28, 0.13), smoothstep(0.3, 0.75, n1));
        own = mix(own, vec3(0.9, 0.62, 0.45), smoothstep(0.72, 0.85, n2) * 0.6);
        vec3 bed = mix(uColorA, uColorB, smoothstep(0.35, 0.65, n1));
        bed = mix(bed, uColorC, smoothstep(0.62, 0.72, n2));
        // волна цвета бежит от головы к кончикам
        float front = uCamo * 4.2 - 0.6, d = vDist + n1 * 0.4;
        float k = smoothstep(d - 0.15, d + 0.15, front);
        vec3 skin = mix(own, bed, k);
        skin *= 1.0 + 0.5 * exp(-pow((d - front) * 5.0, 2.0)) * step(0.02, uCamo) * step(uCamo, 0.98);
        skin = mix(skin, mix(vec3(0.85, 0.66, 0.55), bed * 1.25, k * 0.85), vSucker);
        skin *= 1.0 - 0.55 * smoothstep(0.55, 0.95, vCup);
        // хроматофоры: пятнышки-клетки расширяются и сжимаются волнами
        vec3 cp = vSkin * 34.0, cell = floor(cp);
        float open = 0.5 + 0.5 * sin(uTime * 1.7 + hsh(cell) * 6.3 + noise(vSkin * 2.5 + uTime * 0.25) * 9.0);
        float r = 0.14 + 0.34 * open * noise(vSkin * 3.0 - uTime * 0.15);
        float aa = length(fwidth(cp));
        float spot = (1.0 - smoothstep(r - aa, r + aa, length(fract(cp) - 0.5))) * (1.0 - smoothstep(0.5, 1.1, aa));
        skin = mix(skin, skin * vec3(0.45, 0.3, 0.28), spot * 0.85 * (1.0 - vSucker));
        // крупные тёмные пятна со светлой каймой и светлая крапинка
        float blot = noise(vSkin * 3.3 + 7.0), bare = (1.0 - vSucker) * (1.0 - k);
        skin *= 1.0 - 0.45 * smoothstep(0.66, 0.74, blot) * bare;
        skin = mix(skin, vec3(0.93, 0.72, 0.52), (smoothstep(0.6, 0.66, blot) - smoothstep(0.66, 0.72, blot)) * 0.45 * bare);
        skin = mix(skin, vec3(0.97, 0.85, 0.7), smoothstep(0.76, 0.84, noise(vSkin * 26.0)) * 0.6 * bare);
        // подсыхая, бледнеет
        float grey = dot(skin, vec3(0.3, 0.55, 0.15));
        skin = mix(skin, mix(vec3(grey), vec3(0.72, 0.6, 0.53), 0.55), uDry * 0.7);
        diffuseColor.rgb = skin;`)
      // на воздухе мокрая кожа блестит, сухая — матовая
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, mix(0.2, 0.85, uDry), uLand);`)
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        material.clearcoat = mix(material.clearcoat, 1.0 - uDry, uLand);
        material.clearcoatRoughness = mix(material.clearcoatRoughness, mix(0.06, 0.6, uDry), uLand);`)
      // просвет по краям и мягкое самосвечение, чтобы в толще воды не был чёрным
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.5);
        totalEmissiveRadiance += diffuseColor.rgb * (0.07 + rim * mix(0.75, 0.15, uCamo)) * vec3(1.15, 0.9, 0.85);`);
  };
  return mat;
}

function armsGeometry() {
  const pos = [], nor = [], arm = [], local = [], idx = [];
  const vert = (p, n, a) => {
    const [t, root] = a, r = 0.22 + t * LEN * 0.9 * (1 - 0.12 * t), s = Math.min(t / 0.4, 1);
    const y = 0.42 + (0.11 * (1 - t) + 0.02 - 0.42) * s * s * (3 - 2 * s);
    pos.push(Math.sin(root) * r + p[0], y + p[1], Math.cos(root) * r + p[2]);
    local.push(...p); nor.push(...n); arm.push(...a);
    return pos.length / 3 - 1;
  };
  for (let i = 0; i < ARMS; i++) {
    const root = (i + 0.5) / ARMS * Math.PI * 2, base = pos.length / 3;
    const radius = (t) => 0.135 * (1 - t) ** 0.9 + 0.008;
    for (let s = 0; s <= SEG; s++) {
      const t = s / SEG, r = radius(t);
      for (let k = 0; k < SIDES; k++) {
        const a = k / SIDES * Math.PI * 2, x = Math.cos(a), y = Math.sin(a);
        vert([x * r, y * r, 0], [x, y, 0], [t, root, a, 1]);
      }
      if (s === SEG) continue;
      for (let k = 0; k < SIDES; k++) {
        const p = base + s * SIDES + k, q = base + s * SIDES + (k + 1) % SIDES;
        idx.push(p, q, p + SIDES, q, q + SIDES, p + SIDES);
      }
    }
    // два ряда присосок снизу: невысокие шестигранные чашечки
    for (let s = 1; s < 15; s++) for (const sx of [-1, 1]) {
      const t = s / 16 + (sx > 0 ? 0.03 : 0), r = radius(t), c = [sx * r * 0.45, -r * 0.92, 0], rr = r * 0.36;
      const center = vert([c[0], c[1] - rr * 0.1, 0], [0, -1, 0], [t, root, 0, 3]); // тип 3 — ямка присоски
      for (let k = 0; k < 6; k++) {
        const a = k / 6 * Math.PI * 2;
        vert([c[0] + Math.cos(a) * rr, c[1] - rr * 0.45, Math.sin(a) * rr], [Math.cos(a) * 0.6, -0.8, Math.sin(a) * 0.6], [t, root, 0, 2]);
      }
      for (let k = 0; k < 6; k++) idx.push(center, center + 1 + k, center + 1 + (k + 1) % 6);
    }
  }
  return build(pos, nor, arm, local, idx);
}

function build(pos, nor, arm, local, idx) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('aLocal', new THREE.Float32BufferAttribute(local, 3));
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('aArm', new THREE.Float32BufferAttribute(arm, 4));
  geo.setIndex(idx);
  return geo;
}

// мантия-мешок позади и выше, голова спереди, «перепонка» у корней щупалец
function blob(w, h, sx, sy, sz, x, y, z, tilt = 0, taper = 0) {
  const g = new THREE.SphereGeometry(1, w, h);
  g.rotateX(Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 1 + taper * p.getZ(i); // сужение назад/вперёд
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i));
  }
  g.scale(sx, sy, sz);
  g.computeVertexNormals();
  g.rotateX(tilt).translate(x, y, z);
  g.setAttribute('aArm', new THREE.Float32BufferAttribute(new Float32Array(p.count * 4), 4));
  g.setAttribute('aLocal', new THREE.Float32BufferAttribute(new Float32Array(p.count * 3), 3));
  g.deleteAttribute('uv');
  return g;
}

// глаз сбоку головы: веко идёт в общую кожу, яблоко и зрачок — в общую сетку глаз
function eye(side) {
  const place = new THREE.Matrix4().makeRotationY(side * -0.25).setPosition(side * 0.24, 0.8, 0.14);
  const paint = (g, hex) => {
    const c = new THREE.Color(hex), col = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < col.length; i += 3) c.toArray(col, i);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    return g.applyMatrix4(place);
  };
  return {
    lid: blob(12, 8, 0.15, 0.15, 0.13, 0, 0, 0).applyMatrix4(place),
    parts: [
      paint(new THREE.SphereGeometry(0.11, 20, 16).translate(side * 0.07, 0, 0), 0xd9a441),
      paint(new THREE.SphereGeometry(1, 16, 8).scale(0.012, 0.024, 0.078).translate(side * 0.177, 0, 0), 0x050302),
    ],
  };
}

function eyeMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02 });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * 0.08;');
  };
  return m;
}

export function makeOctopus() {
  const u = {
    uTime: { value: 0 }, uPhase: { value: 0 }, uSwim: { value: 0 }, uCrawl: { value: 0 }, uPulse: { value: 0 }, uBreath: { value: 0 },
    uBump: { value: 0 }, uCamo: { value: 0 }, uLand: { value: 0 }, uDry: { value: 0 },
    uColorA: { value: new THREE.Color(0xc9b27a) }, uColorB: { value: new THREE.Color(0x8d7b55) }, uColorC: { value: new THREE.Color(0xe2d3a6) },
  };
  const root = new THREE.Group(), eyes = [eye(1), eye(-1)];
  // вся кожа — одна сетка, оба глаза — вторая
  const skin = mergeGeometries([
    armsGeometry(),
    blob(30, 22, 0.36, 0.37, 0.56, 0, 0.83, -0.43, 0.42, -0.14), // мантия
    blob(22, 16, 0.3, 0.27, 0.32, 0, 0.62, 0.04),                // голова
    blob(20, 10, 0.34, 0.2, 0.34, 0, 0.42, 0.02),                // перепонка
    blob(10, 8, 0.07, 0.07, 0.17, 0.25, 0.55, -0.14, -0.3, 0.25), // воронка сбоку под мантией
    ...eyes.map((e) => e.lid),
  ]);
  const meshes = [new THREE.Mesh(skin, skinMaterial(u)), new THREE.Mesh(mergeGeometries(eyes.flatMap((e) => e.parts)), eyeMaterial())];
  for (const m of meshes) { m.frustumCulled = false; m.castShadow = true; }
  root.add(...meshes);
  root.userData.u = u; // для замеров из консоли
  return { root, u };
}
