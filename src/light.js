import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

const ENV_INTENSITY = 0.45, GROUND = 0x3a3f26;
let maker = null;

// Карта окружения из неба: мягкий холодный свет в тенях и отражения.
// Пересобирается редко, когда плагин времени суток ставит scene.userData.envDirty.
export function createEnvironment(renderer, scene) {
  const data = scene.userData, { sky } = data;
  if (!sky || (scene.environment && !data.envDirty)) return;
  data.envDirty = false;
  if (!maker) {
    const env = new THREE.Scene(), copy = new Sky();
    copy.scale.setScalar(100);
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(90, 32).rotateX(-Math.PI / 2).translate(0, -2, 0),
      new THREE.MeshBasicMaterial(),
    );
    env.add(copy, ground);
    // Генератор и сцена живут дальше: повторная сборка без компиляции шейдеров
    maker = { env, copy, ground, pmrem: new THREE.PMREMGenerator(renderer), target: null };
  }
  const { env, copy, ground } = maker;
  for (const [key, u] of Object.entries(sky.material.uniforms)) {
    const target = copy.material.uniforms[key];
    if (u.value?.isVector3) target.value.copy(u.value);
    else target.value = u.value;
  }
  // Солнце уже даёт DirectionalLight
  if (copy.material.uniforms.showSunDisc) copy.material.uniforms.showSunDisc.value = 0;
  ground.material.color.set(GROUND).multiplyScalar(data.dayLight ?? 1);
  const old = maker.target;
  maker.target = maker.pmrem.fromScene(env, 0.02);
  if (!scene.environment) scene.environmentIntensity = ENV_INTENSITY;
  scene.environment = maker.target.texture;
  old?.dispose();
}

// Лучи солнца: проход включён, только когда солнце в кадре и камера над водой
export function createSunRays(composer, scene, camera, GodRaysEffect, EffectPass) {
  const disc = new THREE.Mesh(
    new THREE.SphereGeometry(70, 16, 8),
    new THREE.MeshBasicMaterial({ color: 0xffd9a0, transparent: true, depthWrite: false, fog: false }),
  );
  disc.frustumCulled = false;
  const effect = new GodRaysEffect(camera, disc, {
    resolutionScale: 0.5, samples: 40, density: 0.94, decay: 0.93, weight: 0.35, exposure: 0.45,
  });
  const pass = new EffectPass(camera, effect);
  pass.enabled = false;
  composer.addPass(pass);
  const point = new THREE.Vector3(), dir = new THREE.Vector3();

  return {
    allowed: true,
    update() {
      const { sunDir, rayColor, rayStrength = 1 } = scene.userData;
      if (!sunDir) return;
      // Ночью и в пасмурную погоду лучи слабеют
      if (rayColor) disc.material.color.copy(rayColor);
      disc.position.copy(camera.position).addScaledVector(sunDir, 2000);
      disc.updateMatrixWorld();
      camera.updateMatrixWorld();
      const ahead = camera.getWorldDirection(dir).dot(sunDir) > 0;
      point.copy(disc.position).project(camera);
      pass.enabled = this.allowed && ahead && rayStrength > 0.05 && camera.position.y > 0
        && Math.abs(point.x) < 1.2 && Math.abs(point.y) < 1.2;
    },
  };
}
