// Меню «Сглаживание» и динамическое разрешение (цель 60 кадров/с).
import * as THREE from 'three';

const KEY = 'creatureview.quality';
const MODES = { 'Авто': 'auto', 'Качество (0,85)': '0.85', 'Баланс (0,7)': '0.7', 'Скорость (0,6)': '0.6', 'Без апскейла': 'off' };
const STEPS = [0.6, 0.7, 0.85, 1];
const SLOW = 1 / 52, FAST = 1 / 57; // границы с запасом, чтобы не дёргаться
const DOWN_AFTER = 1.5, UP_AFTER = 5;

const state = { mode: 'auto' };
let step = 2, time = 0, frames = 0, upAfter = UP_AFTER, lockDown = 0, sinceUp = 99, before = 0;
let object = null, radius = 0;
const box = new THREE.Box3(), size = new THREE.Vector3();

// Шаг вниз, не ускоривший кадр, значит упираемся не в видеокарту: возвращаемся
function auto(dt) {
  lockDown -= dt;
  sinceUp += dt;
  time += dt;
  frames++;
  const average = time / frames;
  if (time < (average > SLOW ? DOWN_AFTER : upAfter)) return;
  time = frames = 0;
  if (before && average > before * 0.92) {
    step++;
    lockDown = 30;
  } else if (average > SLOW && step > 0 && lockDown <= 0) {
    if (sinceUp < 10) upAfter = Math.min(upAfter * 2, 60); // только что поднимались — не торопиться снова
    before = average;
    step--;
    return;
  } else if (average < FAST && step < STEPS.length - 1) {
    step++;
    sinceUp = 0;
  }
  before = 0;
}

export default {
  init(ctx) {
    try {
      const saved = localStorage.getItem(KEY);
      if (Object.values(MODES).includes(saved)) state.mode = saved;
    } catch { /* без хранилища: Авто */ }
    ctx.gui.add(state, 'mode', MODES).name('Сглаживание').onChange((v) => {
      try { localStorage.setItem(KEY, v); } catch { /* не сохраняем */ }
      time = frames = before = lockDown = 0;
    });
  },

  view(dt, active, ctx) {
    const up = ctx.fx.upscaler;
    if (!up) return;
    // скрытая вкладка и подвисания загрузки не должны снижать разрешение
    if (state.mode === 'auto' && dt > 0 && dt < 0.05 && !document.hidden && !ctx.paused) auto(dt);
    const scale = state.mode === 'auto' ? STEPS[step] : Number(state.mode) || 1;
    up.setQuality(scale, state.mode !== 'off');

    const next = active?.state.object ?? null;
    if (next !== object) {
      object = next;
      if (object) {
        box.setFromObject(object).getSize(size);
        radius = THREE.MathUtils.clamp(size.length() * 0.55, 0.05, 6);
      }
    }
    up.setSubject(object, radius);
  },
};
