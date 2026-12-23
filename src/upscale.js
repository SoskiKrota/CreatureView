// Временное сглаживание в пониженном разрешении и апскейл по алгоритму AMD FSR 1 (EASU + RCAS, MIT).
// Рассуждение о пространствах: на вход приходит линейный LDR (после тонмаппинга), всё считается в sRGB.
import * as THREE from 'three';
import { Pass } from 'postprocessing';
import { VERT, TAA, EASU, RCAS } from './upscale-shaders.js';

const halton = (i, b) => { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; };
const JITTER = Array.from({ length: 8 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5]);

function material(fragmentShader, uniforms) {
  const u = Object.fromEntries(Object.entries(uniforms).map(([k, v]) => [k, { value: v }]));
  return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms: u, depthTest: false, depthWrite: false, toneMapped: false });
}
const target = (type) => new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false });

class UpscalePass extends Pass {
  constructor() {
    super('UpscalePass');
    this.needsDepthTexture = true;
    this.history = [target(THREE.HalfFloatType), target(THREE.HalfFloatType)];
    this.big = target(THREE.UnsignedByteType);
    const m4 = () => new THREE.Matrix4();
    this.taa = material(TAA, {
      inputBuffer: null, historyBuffer: null, depthBuffer: null, invViewProj: m4(), prevViewProj: m4(),
      subjectDelta: m4(), subject: new THREE.Vector4(), reset: 1,
    });
    this.easu = material(EASU, { inputBuffer: null, outSize: new THREE.Vector2(1, 1) });
    this.rcas = material(RCAS, { inputBuffer: null, sharpness: 0.87, encode: 0 });
    this.temporal = false;
    this.index = 0;
  }

  setDepthTexture(texture) { this.taa.uniforms.depthBuffer.value = texture; }
  setSize() {} // свои буферы задаёт setTargets
  setTargets(w, h, fullW, fullH) {
    for (const t of this.history) t.setSize(w, h);
    this.big.setSize(fullW, fullH);
    this.easu.uniforms.outSize.value.set(fullW, fullH);
    this.scaled = w !== fullW || h !== fullH;
  }

  draw(renderer, mat, out) {
    this.fullscreenMaterial = mat;
    renderer.setRenderTarget(out);
    renderer.render(this.scene, this.camera);
  }

  render(renderer, inputBuffer) {
    const u = this.rcas.uniforms;
    let source = inputBuffer.texture;
    u.encode.value = 1;
    u.sharpness.value = 0;
    if (this.temporal) {
      const next = this.history[this.index ^= 1];
      this.taa.uniforms.inputBuffer.value = source;
      this.taa.uniforms.historyBuffer.value = this.history[this.index ^ 1].texture;
      this.draw(renderer, this.taa, next);
      this.taa.uniforms.reset.value = 0;
      source = next.texture;
      if (this.scaled) {
        this.easu.uniforms.inputBuffer.value = source;
        this.draw(renderer, this.easu, this.big);
        source = this.big.texture;
      }
      u.encode.value = 0;
      u.sharpness.value = 0.87;
    }
    u.inputBuffer.value = source;
    this.draw(renderer, this.rcas, null);
  }
}

export function createUpscaler(composer, renderer, camera, smaaPass) {
  const pass = new UpscalePass();
  composer.addPass(pass);
  const full = new THREE.Vector2(), css = new THREE.Vector2(), small = new THREE.Vector2();
  const realSize = renderer.getDrawingBufferSize.bind(renderer);
  let scale = 1, temporal = false, applied = '', frame = 0;
  let subject = null, radius = 0;
  const prevViewProj = new THREE.Matrix4(), viewProj = new THREE.Matrix4(), prevSubject = new THREE.Matrix4();
  const lastPos = new THREE.Vector3(), lastDir = new THREE.Vector3(), dir = new THREE.Vector3();
  const proj = new THREE.Matrix4(), projInv = new THREE.Matrix4();
  let lastFov = 0;

  // Выполняет fn так, будто буфер отрисовки имеет уменьшенный размер: его берут composer и проходы
  function shrunk(k, fn) {
    renderer.getDrawingBufferSize = (v) => {
      realSize(v);
      return v.set(Math.max(1, Math.round(v.x * k)), Math.max(1, Math.round(v.y * k)));
    };
    try { fn(); } finally { renderer.getDrawingBufferSize = realSize; }
  }
  const addPass = composer.addPass.bind(composer);
  composer.addPass = (p, index) => shrunk(scale, () => addPass(p, index)); // эхо мыши добавляется на ходу

  function resize(k) {
    realSize(full);
    const key = `${full.x}x${full.y}@${k}`;
    if (key === applied) return;
    applied = key;
    renderer.getSize(css);
    shrunk(k, () => { composer.setSize(css.x, css.y, false); renderer.getDrawingBufferSize(small); });
    pass.setTargets(small.x, small.y, full.x, full.y);
    pass.taa.uniforms.reset.value = 1;
  }

  function prepare() {
    const u = pass.taa.uniforms;
    camera.updateMatrixWorld();
    camera.getWorldDirection(dir);
    if (camera.position.distanceTo(lastPos) > 5 || dir.dot(lastDir) < 0.85 || Math.abs(camera.fov - lastFov) > 6) u.reset.value = 1;
    lastPos.copy(camera.position);
    lastDir.copy(dir);
    lastFov = camera.fov;
    viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.invViewProj.value.copy(viewProj).invert();
    u.prevViewProj.value.copy(u.reset.value ? viewProj : prevViewProj);
    prevViewProj.copy(viewProj);
    if (subject) {
      subject.updateWorldMatrix(true, false);
      const p = u.subject.value.setFromMatrixPosition(subject.matrixWorld);
      p.w = radius;
      u.subjectDelta.value.copy(subject.matrixWorld).invert().premultiply(prevSubject);
      prevSubject.copy(subject.matrixWorld);
    } else u.subject.value.w = 0;
  }

  return {
    setQuality(k, useTemporal) { scale = k; temporal = useTemporal; },
    // Зверь движется не вместе с миром: у пикселей рядом с ним своя репроекция и короткая история
    setSubject(object, r) {
      if (object !== subject) {
        pass.taa.uniforms.reset.value = 1;
        object?.updateWorldMatrix(true, false);
        if (object) prevSubject.copy(object.matrixWorld);
      }
      subject = object;
      radius = r;
    },
    reset() { pass.taa.uniforms.reset.value = 1; applied = ''; },
    render(dt) {
      // dt = 0 — снимок из фоторежима: полное разрешение без истории
      const still = dt === 0;
      const useTemporal = temporal && !still;
      resize(still || !temporal ? 1 : scale);
      pass.temporal = useTemporal;
      smaaPass.enabled = !useTemporal;
      if (!useTemporal) {
        pass.taa.uniforms.reset.value = 1;
        composer.render(dt);
        return;
      }
      prepare();
      // субпиксельный сдвиг только на время кадра
      proj.copy(camera.projectionMatrix);
      projInv.copy(camera.projectionMatrixInverse);
      const [jx, jy] = JITTER[frame++ % JITTER.length];
      camera.projectionMatrix.elements[8] += 2 * jx / small.x;
      camera.projectionMatrix.elements[9] += 2 * jy / small.y;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      composer.render(dt);
      camera.projectionMatrix.copy(proj);
      camera.projectionMatrixInverse.copy(projInv);
    },
  };
}
