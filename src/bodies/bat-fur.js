// Летучая мышь: мех оболочками, просвечивающая перепонка с жилками; всё сводится к 6 вызовам отрисовки
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const SHELLS = 8, PANELS = 4, N = 5, M = 6;

function furMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0x4a3427, roughness: 0.95 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFur;\nvarying float vLayer;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vLayer = float(gl_InstanceID) / ${SHELLS - 1}.0;
        vFur = position;
        transformed += objectNormal * vLayer * 0.02;
        transformed.z -= vLayer * vLayer * 0.014; // шерсть лежит назад`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFur;\nvarying float vLayer;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 cell = vec3(vFur.x, vFur.y, vFur.z * 0.55) * 330.0;
        float h = fract(sin(dot(floor(cell), vec3(12.99, 78.23, 37.72))) * 43758.55);
        // вдали ворс усредняется, чтобы не рябил
        float near_ = 1.0 - smoothstep(0.6, 1.6, length(fwidth(cell)));
        if (vLayer > 0.0 && h < vLayer * 0.9 && (near_ > 0.5 || vLayer > 0.5)) discard;
        // пряди: крупные пятна и светлые кончики остевых волос
        vec3 tuft = floor(vec3(vFur.x, vFur.y, vFur.z * 0.4) * 80.0);
        float g = fract(sin(dot(tuft, vec3(39.3, 11.1, 83.2))) * 24634.63);
        diffuseColor.rgb *= (0.4 + 1.1 * vLayer) * (1.0 + (fract(h * 7.0) - 0.5) * 0.5 * near_) * (0.72 + 0.56 * g);
        diffuseColor.rgb += vec3(0.11, 0.08, 0.05) * step(0.8, fract(h * 13.0)) * vLayer * near_;
        // светлее брюшко
        diffuseColor.rgb *= 1.0 + smoothstep(0.0, -0.08, vFur.y) * 0.6;`);
  };
  m.customProgramCacheKey = () => 'bat-fur';
  return m;
}

function membraneMaterial() {
  const m = new THREE.MeshStandardMaterial({
    color: 0x3a211b, roughness: 0.55, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthWrite: true,
  });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aWing;\nvarying vec3 vWing;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWing = aWing;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWing;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float u = vWing.x, t = vWing.y;
        float wob = sin(u * 17.0 + vWing.z * 5.0) * 0.025 + sin(u * 41.0 + t * 9.0) * 0.01;
        float main_ = abs(fract((t + wob) * 3.0) - 0.5) / max(fwidth(t * 3.0), 0.001);
        float side_ = abs(fract(u * 5.0 - abs(fract(t * 3.0 + wob) - 0.5) * 2.0) - 0.5) / max(fwidth(u * 5.0), 0.001);
        float vein = max(1.0 - smoothstep(0.6, 1.8, main_), (1.0 - smoothstep(0.4, 1.3, side_)) * 0.6) * (1.0 - u * 0.5);
        // тонкие сосуды (сеть) и поперечные складки кожи
        vec2 q = vec2(u * 16.0, t * 11.0 + vWing.z * 3.0);
        q += vec2(sin(q.y * 1.7), sin(q.x * 1.3)) * 0.45;
        float cap = (1.0 - smoothstep(0.02, 0.14, min(abs(fract(q.x) - 0.5), abs(fract(q.y) - 0.5)))) * (1.0 - smoothstep(0.15, 0.5, length(fwidth(q))));
        float crease = sin((u * 3.0 + t * 0.6) * 120.0) * (1.0 - smoothstep(0.8, 2.0, fwidth(u * 360.0)));
        diffuseColor.rgb *= (1.0 - cap * 0.3) * (1.0 + crease * 0.1);
        diffuseColor.rgb *= 1.0 - vein * 0.55;
        diffuseColor.a = mix(diffuseColor.a, 0.98, vein);
        // свет сквозь кожу: сильнее в середине панели, жилки темнее
        float back = 0.35;
        #if NUM_DIR_LIGHTS > 0
          vec3 L = directionalLights[0].direction;
          back += pow(max(0.0, dot(normalize(-vViewPosition), L)), 2.0) * 0.9;
          totalEmissiveRadiance += vec3(0.55, 0.16, 0.08) * directionalLights[0].color * back * 0.18 * (1.0 - vein * 0.8) * (1.0 - cap * 0.5);
        #endif`);
  };
  m.customProgramCacheKey = () => 'bat-membrane';
  return m;
}

// эллипсоид тела с гладкими (радиальными) нормалями
function smooth(mesh) {
  const g = mesh.geometry.clone(), p = g.attributes.position, n = g.attributes.normal;
  g.computeBoundingBox();
  const s = g.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(0.5), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).divide(s).divide(s).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  mesh.updateMatrix();
  return g.applyMatrix4(mesh.matrix);
}

function painted(mesh, parent, hex) {
  mesh.updateMatrix();
  const g = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone())
    .applyMatrix4(mesh.matrix).applyMatrix4(parent.matrix);
  const c = new THREE.Color(hex), col = [];
  for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b);
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

export function upgradeBat(root) {
  if (root.userData.furred) return;
  root.userData.furred = true;
  const [torso, head, ...rest] = root.children;
  head.updateMatrix();
  const [hair, nose, earL, eyeL, earR, eyeR] = head.children;

  // мех: тело и голова одной геометрией, оболочки — экземплярами
  const fur = new THREE.InstancedMesh(mergeGeometries([smooth(torso), smooth(head)]), furMaterial(), SHELLS);
  const id = new THREE.Matrix4();
  for (let i = 0; i < SHELLS; i++) fur.setMatrixAt(i, id);
  fur.castShadow = fur.receiveShadow = true;

  const face = new THREE.Mesh(mergeGeometries([painted(nose, head, 0x2a1a15), painted(earL, head, 0x4a2a22), painted(earR, head, 0x4a2a22)]),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide, emissive: 0x120605 }));
  const eyes = new THREE.Mesh(mergeGeometries([painted(eyeL, head, 0x050505), painted(eyeR, head, 0x050505)]),
    new THREE.MeshPhysicalMaterial({ color: 0x030303, roughness: 0.05, clearcoat: 1 }));
  face.castShadow = true;

  torso.visible = head.visible = false;
  hair.visible = false;

  // перепонки получают координаты для жилок, кости — один InstancedMesh
  const film = membraneMaterial();
  const membranes = rest.filter((o) => o.geometry.attributes.position.count === PANELS * N * M);
  const bones = rest.filter((o) => !membranes.includes(o));
  for (const w of membranes) {
    const data = [];
    for (let k = 0; k < PANELS; k++) for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) data.push(i / (N - 1), j / (M - 1), k);
    w.geometry.setAttribute('aWing', new THREE.Float32BufferAttribute(data, 3));
    w.material = film;
  }
  // вершины переставляются на процессоре, а не экземплярами: виду из глаз нужны настоящие координаты
  const base = bones[0].geometry, n = base.attributes.position.count;
  const merged = mergeGeometries(bones.map(() => base.clone()));
  const rods = new THREE.Mesh(merged, bones[0].material);
  rods.castShadow = true;
  rods.frustumCulled = false;
  const v = new THREE.Vector3(), nm = new THREE.Matrix3();
  const sync = () => {
    bones.forEach((b, i) => {
      b.updateMatrix();
      nm.getNormalMatrix(b.matrix);
      for (let k = 0; k < n; k++) {
        v.fromBufferAttribute(base.attributes.position, k).applyMatrix4(b.matrix);
        merged.attributes.position.setXYZ(i * n + k, v.x, v.y, v.z);
        v.fromBufferAttribute(base.attributes.normal, k).applyMatrix3(nm).normalize();
        merged.attributes.normal.setXYZ(i * n + k, v.x, v.y, v.z);
      }
    });
    merged.attributes.position.needsUpdate = merged.attributes.normal.needsUpdate = true;
  };
  for (const b of bones) b.visible = false;
  sync();
  root.add(fur, face, eyes, rods);
  return sync;
}
