// Фоторежим, клавиша P: мир и зверь стоят, свободная камера, фокус, размытие, снимок PNG.
import * as THREE from 'three';
import { keys } from '../input.js';

const FOV_MIN = 15, FOV_MAX = 90, MAX_DIST = 40, SPEED = 12, LOOK = 0.0025, BLUR_MAX = 10;
const clamp = THREE.MathUtils.clamp;

// Во время фото прячем всё, кроме канваса и строки подсказки (она в снимок не попадает)
const STYLE = `
body.cv-photo > *:not(canvas):not(#photo-hint):not(script):not(style){display:none !important}
#photo-hint{position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:9;display:none;pointer-events:none;white-space:nowrap;
  font:12px/1.3 system-ui,sans-serif;color:#dfe6ef;background:rgba(12,16,22,.45);padding:4px 10px;border-radius:8px}
body.cv-photo #photo-hint{display:block}`;

let ctx = null, on = false, saved = null, hint = null, lastActive = null;
let yaw = 0, pitch = 0, fov = 60, blur = 2, down = null;
const focus = new THREE.Vector3();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const raycaster = new THREE.Raycaster();
const tmp = new THREE.Vector3(), fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);

const hintText = () => `Фото · WASD ход · Space/C вверх-вниз · Shift быстрее · мышь взгляд · колесо fov ${Math.round(fov)} · клик фокус · [ ] размытие ${blur.toFixed(1)} · Enter снимок · P выход`;

// Точка на рельефе (или на воде) под центром экрана; шаг 1 м, затем уточнение делением пополам
function groundPoint(world, origin, dir, maxT) {
  const surface = (p) => Math.max(world.heightAt(p.x, p.z), world.waterLevel);
  const p = new THREE.Vector3();
  let prev = 0;
  for (let t = 1; t <= maxT; t += 1) {
    p.copy(origin).addScaledVector(dir, t);
    if (p.y <= surface(p)) {
      let lo = prev, hi = t;
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) / 2;
        p.copy(origin).addScaledVector(dir, mid);
        if (p.y <= surface(p)) hi = mid; else lo = mid;
      }
      return origin.clone().addScaledVector(dir, hi);
    }
    prev = t;
  }
  return null;
}

function pickFocus() {
  const { camera, world } = ctx;
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const { origin, direction } = raycaster.ray;
  let hit = groundPoint(world, origin, direction, 1500);
  // Нет рельефа на луче (небо): фокус на расстоянии до зверя или на 50 м
  if (!hit) hit = origin.clone().addScaledVector(direction, lastActive ? origin.distanceTo(lastActive.state.pos) : 50);
  focus.copy(hit);
}

function snapshot() {
  const { fx, renderer } = ctx;
  fx.render(0); // буфер канваса не хранится, снимаем сразу
  renderer.domElement.toBlob((blob) => {
    if (!blob) return;
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `creatureview-${stamp}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');
}

function enter() {
  const { camera, fx } = ctx;
  saved = { pos: camera.position.clone(), quat: camera.quaternion.clone(), fov: camera.fov, bokeh: fx.dof.bokehScale, paused: ctx.paused };
  euler.setFromQuaternion(camera.quaternion, 'YXZ');
  yaw = euler.y; pitch = euler.x;
  fov = camera.fov; blur = fx.dof.bokehScale;
  if (lastActive) focus.copy(lastActive.state.pos);
  else focus.copy(camera.position).addScaledVector(fwd.set(0, 0, -1).applyQuaternion(camera.quaternion), 10);
  fx.setBoost(0);
  ctx.paused = true;
  on = true;
  document.body.classList.add('cv-photo');
  hint.textContent = hintText();
}

function exit() {
  const { camera, fx } = ctx;
  on = false;
  document.body.classList.remove('cv-photo');
  ctx.paused = saved.paused;
  camera.position.copy(saved.pos);
  camera.quaternion.copy(saved.quat);
  camera.fov = saved.fov;
  camera.updateProjectionMatrix();
  fx.dof.bokehScale = saved.bokeh;
  saved = null;
}

export default {
  init(c) {
    ctx = c;
    const style = document.createElement('style');
    style.textContent = STYLE;
    document.head.appendChild(style);
    hint = document.createElement('div');
    hint.id = 'photo-hint';
    document.body.appendChild(hint);

    // Клавиши в фазе захвата: в фото R и 1-9 не меняют зверя, Enter снимает
    addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return;
      if (e.code === 'KeyP' && !e.repeat) {
        if (on) exit(); else enter();
        return;
      }
      if (!on) return;
      if (e.code === 'KeyR' || /^Digit[1-9]$/.test(e.code)) e.stopImmediatePropagation();
      else if (e.code === 'Enter' && !e.repeat) snapshot();
      else if (e.code === 'BracketLeft') { blur = clamp(blur - 0.5, 0, BLUR_MAX); hint.textContent = hintText(); }
      else if (e.code === 'BracketRight') { blur = clamp(blur + 0.5, 0, BLUR_MAX); hint.textContent = hintText(); }
    }, true);

    // Колесо меняет fov и не трогает дистанцию камеры из controls.js
    addEventListener('wheel', (e) => {
      if (!on) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      fov = clamp(fov + e.deltaY * 0.03, FOV_MIN, FOV_MAX);
      hint.textContent = hintText();
    }, { capture: true, passive: false });

    // Левая кнопка в фото не трогает зверя (его клик-крик)
    addEventListener('mousedown', (e) => {
      if (on && e.button === 0) e.stopImmediatePropagation();
    }, true);

    // Взгляд: мышь при захвате или с зажатой левой кнопкой
    addEventListener('mousemove', (e) => {
      if (!on) return;
      if (document.pointerLockElement === ctx.renderer.domElement || (e.buttons & 1)) {
        yaw -= e.movementX * LOOK;
        pitch = clamp(pitch - e.movementY * LOOK, -1.5, 1.5);
      }
    });

    // Клик без протяжки переносит фокус на точку под центром экрана
    const canvas = ctx.renderer.domElement;
    canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
    canvas.addEventListener('pointerup', (e) => {
      if (on && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 4) pickFocus();
      down = null;
    });
  },

  update(dt, active) {
    lastActive = active;
  },

  view(dt, active, c) {
    if (!on) return;
    lastActive = active;
    const { camera, world, fx } = c;

    euler.set(pitch, yaw, 0, 'YXZ');
    camera.quaternion.setFromEuler(euler);
    fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
    right.set(1, 0, 0).applyQuaternion(camera.quaternion);

    const f = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
    const r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    const u = (keys.has('Space') ? 1 : 0) - (keys.has('KeyC') ? 1 : 0);
    const step = SPEED * dt * (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 3 : 1);
    camera.position.addScaledVector(fwd, f * step).addScaledVector(right, r * step).addScaledVector(up, u * step);

    // Не дальше 40 м от зверя (если он есть), не ниже рельефа и воды
    if (active) {
      tmp.subVectors(camera.position, active.state.pos);
      if (tmp.length() > MAX_DIST) camera.position.copy(active.state.pos).addScaledVector(tmp.normalize(), MAX_DIST);
    }
    const p = camera.position;
    const floor = Math.max(world.heightAt(p.x, p.z), world.waterLevel) + 0.5;
    if (p.y < floor) p.y = floor;

    if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
    fx.setFocus(focus);
    fx.dof.bokehScale = blur;
  },

  // Зверь и мир стоят; при выходе ctx.paused возвращается сам, камера и fov восстанавливаются в exit()
  exit,
};
