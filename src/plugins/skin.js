// Внешность зверей: перья, чешуя, чешуйки и пушок в шейдере, без текстур
import * as THREE from 'three';
import { patch } from '../skin-shaders.js';
import { buildParrot } from '../bodies/parrot.js';
import { upgradeBat } from '../bodies/bat-fur.js';

const PHYSICAL = {
  fish: { clearcoat: 0.8, clearcoatRoughness: 0.12, metalness: 0.15 },
  bird: {},
  insect: {},
};
let owned = []; // геометрии и материалы текущей модели
const blink = { value: 0 };
let time = 0, next = 3, batSync = null;

function makeMaterial(source, kind) {
  const m = new THREE.MeshPhysicalMaterial();
  THREE.MeshStandardMaterial.prototype.copy.call(m, source); // цвета вершин, текстура, alphaTest, side
  m.defines = { STANDARD: '', PHYSICAL: '' };
  m.setValues(PHYSICAL[kind]);
  const fin = kind === 'fish' && source.name === 'Fins';
  if (fin) m.transparent = true;
  if (kind === 'bird') { m.flatShading = false; m.side = THREE.FrontSide; m.shadowSide = THREE.BackSide; }
  m.onBeforeCompile = (shader) => {
    if (kind === 'fish') shader.uniforms.uFin = { value: fin ? 1 : 0 };
    if (kind === 'bird') shader.uniforms.uBlink = blink;
    patch(shader, kind);
  };
  m.customProgramCacheKey = () => `skin-${kind}`;
  return m;
}

// Сглаженные нормали для базы и каждой морф-цели; рёбра острее ~75° остаются острыми
function smoothNormals(source) {
  const geo = source.index ? source.toNonIndexed() : source.clone();
  const base = geo.attributes.position, count = base.count;
  const morphs = geo.morphAttributes.position ?? [];
  const at = new Map(), keys = [];
  for (let i = 0; i < count; i++) {
    const key = `${base.getX(i).toFixed(2)},${base.getY(i).toFixed(2)},${base.getZ(i).toFixed(2)}`;
    keys.push(key);
    if (!at.has(key)) at.set(key, []);
    at.get(key).push(Math.floor(i / 3));
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const faceNormals = (delta) => {
    const read = (v, i) => {
      v.fromBufferAttribute(base, i);
      if (delta) {
        if (geo.morphTargetsRelative) v.add(n.fromBufferAttribute(delta, i));
        else v.fromBufferAttribute(delta, i);
      }
    };
    const out = [];
    for (let i = 0; i < count; i += 3) {
      read(a, i); read(b, i + 1); read(c, i + 2);
      out.push(new THREE.Vector3().subVectors(c, b).cross(a.sub(b))); // длина = площадь
    }
    return out;
  };
  const flat = faceNormals();
  const unit = flat.map((v) => v.clone().normalize());
  const groups = keys.map((key, i) => at.get(key).filter((f) => unit[f].dot(unit[Math.floor(i / 3)]) > 0.25));
  const average = (faces) => {
    const out = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      n.set(0, 0, 0);
      for (const f of groups[i]) n.add(faces[f]);
      n.normalize().toArray(out, i * 3);
    }
    return out;
  };
  const normals = average(flat);
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  if (morphs.length) {
    geo.morphAttributes.normal = morphs.map((delta) => {
      const data = average(faceNormals(delta));
      if (geo.morphTargetsRelative) for (let i = 0; i < data.length; i++) data[i] -= normals[i];
      return new THREE.BufferAttribute(data, 3);
    });
  }
  return geo;
}

export default {
  update(dt, active) {
    if (active?.def.name === 'bat') batSync?.();
    time += dt;
    if (time > next) next = time + 2 + Math.random() * 4;
    const left = next - time; // моргание — 0,18 с перед следующим сроком
    blink.value = left < 0.18 ? Math.sin((left / 0.18) * Math.PI) : 0;
  },
  model(object, def) {
    for (const o of owned) o.dispose();
    owned = [];
    const kind = def.name;
    batSync = null;
    // корень тела мыши уже добавлен: model() зовётся после первого update зверя
    if (kind === 'bat') batSync = upgradeBat(object.children.at(-1));
    if (!PHYSICAL[kind]) return;
    object.traverse((mesh) => {
      if (!mesh.isMesh) return;
      if (kind === 'fish') mesh.geometry = smoothNormals(mesh.geometry);
      else if (kind === 'bird' && !mesh.geometry.userData.parrot) mesh.geometry = buildParrot(mesh.geometry);
      const source = mesh.material;
      mesh.material = makeMaterial(source, kind);
      source.dispose();
      owned.push(mesh.geometry, mesh.material);
    });
  },
};
