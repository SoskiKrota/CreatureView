import * as THREE from 'three';

// Вид глазами зверя. Всё в локальных метрах зверя (вперёд = +Z):
// eye [y, z] — точка глаз (голова скрыта, поэтому точка может быть позади неё);
// keep(x, y, z, mesh, i) — какие вершины исходной позы видно: только конечности;
// bob — размах качки, freq — её частота; roll — доля крена; tilt — взгляд вниз, рад
const EYES = {
  bird:    { eye: [0.85, -0.12], keep: (x, y, z) => Math.abs(x) > 0.6 || (y < -0.2 && z < 0.2 && Math.abs(x) < 0.42), fov: 80, near: 0.05, bob: 0.09, freq: 9, roll: 0.45, tilt: 0.2 },
  fish:    { eye: [0.35, 0.0], keep: (x, y, z) => Math.abs(x) > 0.205 && z > 0 && z < 0.6, fov: 95, near: 0.05, bob: 0.05, freq: 6, roll: 0.5, tilt: 0.12 },
  insect:  { eye: [0.095, -0.03], keep: (x, y, z) => Math.abs(x) > 0.025 || z > 0.062, fov: 92, near: 0.006, bob: 0.012, freq: 22, roll: 0.4, tilt: 0.3 },
  bat:     { eye: [0.14, -0.14], keep: (x) => Math.abs(x) > 0.14, fov: 84, near: 0.02, bob: 0.06, freq: 12, roll: 0.5, tilt: 0.08 },
  spider:  { eye: [0.14, 0.02], keep: (x, y, z, mesh) => mesh.isInstancedMesh, fov: 85, near: 0.008, bob: 0.012, freq: 14, roll: 1, tilt: 0.25, walk: true },
  octopus: { eye: [0.75, 0.0], keep: (x, y, z, mesh, i) => { const arm = mesh.geometry.attributes.aArm; return !!arm && arm.getW(i) > 0.5 && arm.getX(i) > 0.42; }, fov: 88, near: 0.03, bob: 0.08, freq: 3, roll: 0.4, tilt: 0.4 },
  cat:     { eye: [0.09, -0.06], keep: (x, y, z, mesh) => !!mesh.userData.paw, fov: 85, near: 0.02, bob: 0.015, freq: 10, roll: 0.6, tilt: 0.25, walk: true },
  fern:    { eye: [0.45, -0.05], keep: () => true, fov: 75, near: 0.01, bob: 0.012, freq: 3, roll: 0.3, tilt: 0.4, walk: true },
};

export function createFirstPerson(camera, world) {
  const v = () => new THREE.Vector3();
  const eye = v(), forward = v(), right = v(), up = v(), at = v(), UP = v().set(0, 1, 0);
  const aim = new THREE.Quaternion(), head = new THREE.Quaternion(), matrix = new THREE.Matrix4(), sphere = new THREE.Spherical();
  const own = { value: 0 }; // 1 — идёт отрисовка из глаз
  const patched = new WeakSet(), ready = new WeakSet(), hooked = new WeakSet();
  let spec = EYES.bird, active = false, reach = 1, push = v(), phase = 0, prevY = 0, fall = 0, shut = 0;
  const lid = document.createElement('div'); // веки для моргания
  lid.style.cssText = 'position:fixed;inset:0;background:radial-gradient(ellipse at center,#000 30%,#000);pointer-events:none;opacity:0';
  document.body.appendChild(lid);

  // Только для камеры у глаз: фоторежим, отражения и вид сзади видят зверя целиком
  function cull(renderer, scene, cam) {
    own.value = active && cam.position.distanceTo(eye) < reach ? 1 : 0;
  }

  // Скрытое выбрасывается, своё сжато к ближней плоскости — земля и стволы его не режут. Тень не меняется
  function patch(material) {
    if (patched.has(material)) return;
    patched.add(material);
    const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
    material.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      shader.uniforms.fpOwn = own;
      shader.vertexShader = 'uniform float fpOwn;\nattribute float fpKeep;\nvarying float vKeep;\n' + shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvKeep = fpKeep;\nif (fpOwn > 0.5) gl_Position.z = mix(-gl_Position.w, gl_Position.z, 0.02);');
      shader.fragmentShader = 'uniform float fpOwn;\nvarying float vKeep;\n' + shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        '#include <clipping_planes_fragment>\nif (fpOwn > 0.5 && vKeep < 0.999) discard;');
    };
    material.customProgramCacheKey = () => key + '|own';
    material.needsUpdate = true;
  }

  // Метит вершины по исходной позе
  function mark(mesh, inverse) {
    if (ready.has(mesh.geometry)) return;
    ready.add(mesh.geometry);
    const position = mesh.geometry.attributes.position, flags = new Float32Array(position.count);
    const local = matrix.multiplyMatrices(inverse, mesh.matrixWorld), p = at;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(local);
      flags[i] = spec.keep(p.x, p.y, p.z, mesh, i) ? 1 : 0;
    }
    mesh.geometry.setAttribute('fpKeep', new THREE.BufferAttribute(flags, 1));
  }

  function clip(target) {
    active = true;
    target.updateWorldMatrix(true, true);
    const inverse = target.matrixWorld.clone().invert();
    target.traverse((mesh) => {
      if (!mesh.isMesh) return;
      mark(mesh, inverse);
      for (const m of [mesh.material].flat()) patch(m);
      if (hooked.has(mesh)) return;
      hooked.add(mesh);
      const before = mesh.onBeforeRender;
      mesh.onBeforeRender = function (...args) { before.apply(this, args); cull(...args); };
    });
  }

  function release() {
    active = false;
    lid.style.opacity = 0;
    shut = 0;
  }
  // Ставит камеру в глаза. constrain(p) не даёт уйти в землю, воду и стволы. Возвращает { fov, near }
  function place(def, state, dt, fov, { back, sway = 0.5 }, yaw, pitch, fresh, constrain, focus) {
    spec = EYES[def.name] ?? EYES.bird;
    const gait = spec.walk ? Math.min(state.speed * 4, 1) : 1;
    phase += dt * spec.freq * (state.animSpeed || 1);
    const swing = sway * 2 * spec.bob * gait;

    eye.set(0, spec.eye[0], spec.eye[1]).applyQuaternion(state.quat).add(state.pos);
    // упор в землю или ствол: отодвигаемся быстро, возвращаемся не спеша
    at.copy(eye);
    constrain(at, spec.near * 3);
    at.sub(eye);
    if (fresh) push.copy(at);
    else push.lerp(at, 1 - Math.exp(-dt * (at.lengthSq() > push.lengthSq() ? 25 : 5)));
    eye.add(push);
    reach = def.camera.distance * 0.1 + spec.bob * 2 + 0.02;
    up.set(0, 1, 0).applyQuaternion(state.quat);
    right.set(-1, 0, 0).applyQuaternion(state.quat);
    camera.position.copy(eye)
      .addScaledVector(up, Math.sin(phase) * swing * 0.5)
      .addScaledVector(right, Math.sin(phase * 0.5) * swing * 0.35);
    constrain(camera.position, spec.near * 3);

    forward.set(0, 0, 1).applyQuaternion(state.quat).addScaledVector(up, -Math.tan(spec.tilt)).normalize();
    if (back) forward.negate();
    if (yaw || pitch) {
      sphere.setFromVector3(forward);
      sphere.theta += yaw;
      sphere.phi = THREE.MathUtils.clamp(sphere.phi + pitch, 0.15, Math.PI - 0.15);
      forward.setFromSpherical(sphere);
    }
    up.lerp(UP, 1 - spec.roll).normalize();
    aim.setFromRotationMatrix(matrix.lookAt(camera.position, at.copy(camera.position).add(forward), up));
    // лёгкая инерция головы
    if (fresh) head.copy(aim);
    else head.slerp(aim, 1 - Math.exp(-dt * 14));
    camera.quaternion.copy(head);
    focus.copy(camera.position).addScaledVector(forward, def.camera.distance * 2);

    // моргание: быстро снижался и остановился у земли
    const vy = dt > 0 && !fresh ? (state.pos.y - prevY) / dt : 0;
    prevY = state.pos.y;
    const fast = def.camera.distance * 0.15;
    if (vy < -fast) fall = 0.4;
    else if (fall > 0) {
      fall -= dt;
      if (vy > -fast * 0.2 && state.pos.y - world.heightAt(state.pos.x, state.pos.z) < def.camera.distance * 0.2) { shut = 0.22; fall = 0; }
    }
    shut = Math.max(0, shut - dt);
    lid.style.opacity = shut ? Math.sin(Math.PI * shut / 0.22).toFixed(2) : 0;

    // fov приходит с добавкой за рывок от main.js
    return { fov: spec.fov + (fov - def.camera.fov), near: spec.near };
  }

  return { place, clip, release };
}
