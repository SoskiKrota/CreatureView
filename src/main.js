import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import GUI from 'lil-gui';
import { createWorld } from './world.js';
import { input, initInput, updateInput } from './input.js';
import { createFx } from './fx.js';
import { createFlare } from './flare.js';
import { createLife } from './life.js';
import { createSettings } from './gui.js';
import { createCameraRig, freeSpawn } from './camera.js';
import { createControls } from './controls.js';
import { tumble } from './tumble.js';
import { pickSpawn } from './spawn.js';
import { createAudio } from './audio.js';

const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance', antialias: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 20000);
const world = createWorld(scene);
const life = createLife(scene, world);
const fx = createFx(renderer, scene, camera);
const flare = createFlare(scene, camera, world);
const audio = createAudio();
const gui = new GUI().close();
initInput(renderer.domElement);

// Отсутствующие режимы просто не попадают в список
const modules = import.meta.glob('./creatures/*.js', { eager: true });
const creatures = ['bird', 'fish', 'insect', 'bat', 'spider', 'octopus', 'fern', 'cat'].map((n) => modules[`./creatures/${n}.js`]?.default);
const loader = new GLTFLoader();
const ctx = { scene, camera, world, fx, gui, renderer, life, audio, input, creatures, paused: false };
// Плагины: src/plugins/*.js, default { init?(ctx), model?(object, def, ctx), update?(dt, active, ctx), view?(dt, active, ctx) }
const plugins = Object.values(import.meta.glob('./plugins/*.js', { eager: true })).map((m) => m.default).filter(Boolean);
let active = null, loading = false;
const settings = createSettings(gui, (s) => { fx.setSettings(s); audio.setVolume(s.volume); });
ctx.settings = settings;
const before = new THREE.Vector3();
// postprocessing копирует near/far камеры только по запросу
const rig = createCameraRig(camera, world, () => fx.composer?.setMainCamera?.(camera));
const controls = createControls(gui, renderer.domElement, { onRespawn: () => switchTo(current, true), onInstincts: () => settings.toggleInstincts() });
let current = 0;

// Радиус столкновений и обычная/рывковая скорости по имени режима (для размытия и fov)
const RADIUS = { insect: 0.08 };
const SPEEDS = { bird: [20, 30], fish: [9, 16], insect: [2.5, 6], bat: [10, 13] };
const BOOST_FOV = 10;
const radiusOf = (def) => def.radius ?? RADIUS[def.name] ?? 0.6;
let boost = 0;

// respawn: тот же зверь заново на месте появления
async function switchTo(index, respawn = false) {
  const def = creatures[index];
  if (!def || loading || (!respawn && active?.def === def)) return;
  loading = true;
  try {
    const object = new THREE.Group();
    let mixer = null;
    if (def.model) {
      const gltf = await loader.loadAsync(def.model);
      gltf.scene.scale.setScalar(def.scale);
      gltf.scene.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      object.add(gltf.scene);
      if (gltf.animations.length) {
        mixer = new THREE.AnimationMixer(gltf.scene);
        mixer.clipAction(gltf.animations.find((a) => a.name === def.clip) ?? gltf.animations[0]).play();
      }
    }
    const swap = () => {
      try {
        rig.release();
        if (active) { active.def.dispose(ctx); scene.remove(active.state.object); }
        current = index;
        tumble.reset(scene);
        def.homeSpawn ??= def.spawn; // место у дома, его задаёт plugins/home.js
        def.spawn = pickSpawn(world, def, def.homeSpawn);
        const state = { pos: new THREE.Vector3(...def.spawn), quat: new THREE.Quaternion(), speed: 0, animSpeed: 1, object };
        scene.add(object);
        def.init(ctx);
        def.update(state, input, 0, ctx);
        for (const p of plugins) p.model?.(object, def, ctx);
        freeSpawn(world, state.pos, radiusOf(def) + (def.name === 'insect' ? 0.7 : 1.5));
        object.position.copy(state.pos);
        object.quaternion.copy(state.quat);
        fx.applyLook(def.look, !active);
        active = { def, state, mixer };
        boost = 0;
        camera.fov = def.camera.fov;
        camera.updateProjectionMatrix();
        rig.place(def, state, 1, 0, radiusOf(def), settings.distance, controls.ctl);
        fx.setFocus(rig.focus);
        fx.snapFocus();
      } finally {
        loading = false;
      }
    };
    if (active) fx.transition(swap);
    else swap();
  } catch (error) {
    loading = false;
    throw error;
  }
}

addEventListener('keydown', (e) => {
  const i = /^Digit[1-9]$/.test(e.code) && !e.ctrlKey && !e.altKey ? Number(e.code[5]) - 1 : -1;
  if (i >= 0) switchTo(i);
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  fx.resize(innerWidth, innerHeight);
});

const timer = new THREE.Timer();
renderer.setAnimationLoop((time) => {
  timer.update(time);
  const dt = Math.min(timer.getDelta(), 0.05);
  updateInput(dt, controls.state.smoothing);
  controls.update(input, settings.mouse);
  fx.update(dt);
  if (active && !ctx.paused) {
    const { def, state, mixer } = active;
    const step = dt * settings.speed, radius = radiusOf(def);
    for (const p of plugins) p.input?.(dt, active, ctx);
    def.update(state, input, step, ctx);
    before.copy(state.pos);
    // bump: нормаль удара = направление выталкивания
    if (world.collide(state.pos, radius)) def.bump?.(state, before.subVectors(state.pos, before).normalize(), ctx);
    state.object.position.copy(state.pos);
    state.object.quaternion.copy(state.quat);
    mixer?.update(step * state.animSpeed);

    const [normal, fast] = def.speeds ?? SPEEDS[def.name] ?? [20, 30];
    boost = THREE.MathUtils.damp(boost, THREE.MathUtils.smoothstep(state.speed, normal * 1.05, fast), 4, dt);
    fx.setBoost(boost);
    camera.fov = def.camera.fov + BOOST_FOV * boost;
    camera.updateProjectionMatrix();

    rig.place(def, state, 1 - Math.exp(-dt / Math.max(def.camera.lag, 0.001)), dt, radius, settings.distance, controls.ctl);
    fx.setFocus(rig.focus);
    world.update(dt, state.pos);
    if (input.boost) life.scare(state.pos, 12); // рывок пугает живность
    life.update(step, state.pos, { kind: def.name, pos: state.pos });
    audio.update(dt, { def, state, world, camera });
  }
  for (const p of plugins) p.update?.(dt, active, ctx);
  for (const p of plugins) p.view?.(dt, active, ctx);
  flare.setStrength(settings.flare);
  flare.update(dt);
  // тряска только на время кадра, чтобы не накапливалась в камере
  const shake = tumble.frame(dt);
  camera.position.add(shake);
  fx.render(dt);
  camera.position.sub(shake);
});

for (const p of plugins) p.init?.(ctx);
switchTo(0);
if (import.meta.env.DEV) window.__cv = { ctx, camera, world, life, scene, renderer, get active() { return active; } }; // для проверок
