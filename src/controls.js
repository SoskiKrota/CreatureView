import { keys, resetMouse } from './input.js';
import { CAMERA_MODES } from './camera.js';
import { hotkeys } from './hotkeys.js';

// Клавиши камеры (V, H, Q, R, ПКМ, колесо), подсказка и папка «Управление»
const KEY = 'creatureview.controls.v3', OLD = 'creatureview.controls.v2';
const NAMES = { chase: 'Погоня', close: 'Вблизи', eyes: 'Глазами зверя', orbit: 'Орбита', cinema: 'Кино' };

export function createControls(gui, canvas, { onRespawn, onInstincts }) {
  const state = { camera: 'chase', zoom: 1, invertY: false, smoothing: 1, help: true, sway: 0.5 };
  try {
    const saved = localStorage.getItem(KEY);
    // из старых настроек берём всё, кроме вида: теперь основной вид сзади
    Object.assign(state, saved ? JSON.parse(saved) : { ...JSON.parse(localStorage.getItem(OLD)), camera: 'chase' });
  } catch { /* по умолчанию */ }
  if (!CAMERA_MODES.includes(state.camera)) state.camera = 'chase';
  if (!(state.zoom >= 0.5 && state.zoom <= 2.5)) state.zoom = 1;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* не сохраняем */ } };

  const folder = gui.addFolder('Управление');
  folder.add(state, 'invertY').name('Инверсия по вертикали').onChange(save);
  folder.add(state, 'smoothing', 0, 3, 0.1).name('Сглаживание').onChange(save);
  folder.add(state, 'sway', 0, 1, 0.05).name('Качка камеры').onChange(save);

  const toast = document.createElement('div');
  toast.style.cssText = 'position:fixed;left:50%;top:12%;transform:translateX(-50%);color:#fff;font:20px sans-serif;text-shadow:0 0 4px #000;pointer-events:none;display:none';
  document.body.appendChild(toast);
  let timeout = 0, rmb = false;

  // H: панель подсказки и папка настроек открываются/закрываются вместе
  function showHelp() {
    hotkeys.setExpanded(state.help);
    gui.show(state.help);
  }
  showHelp();

  function say(text) {
    toast.textContent = text;
    toast.style.display = '';
    clearTimeout(timeout);
    timeout = setTimeout(() => { toast.style.display = 'none'; }, 1500);
  }

  addEventListener('keydown', (e) => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return;
    if (e.code === 'KeyV') {
      state.camera = CAMERA_MODES[(CAMERA_MODES.indexOf(state.camera) + 1) % CAMERA_MODES.length];
      say(NAMES[state.camera]);
      save();
    } else if (e.code === 'KeyI') {
      say(onInstincts() ? 'Инстинкты включены' : 'Инстинкты выключены');
    } else if (e.code === 'KeyH') {
      state.help = !hotkeys.isOpen();
      showHelp();
      save();
    } else if (e.code === 'KeyR') onRespawn();
  });
  canvas.addEventListener('mousedown', (e) => { if (e.button === 2) rmb = true; });
  addEventListener('mouseup', (e) => { if (e.button === 2 && rmb) { rmb = false; resetMouse(); } });
  addEventListener('blur', () => { rmb = false; });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    state.zoom = Math.max(0.5, Math.min(2.5, state.zoom * Math.exp(Math.max(-100, Math.min(100, e.deltaY)) * 0.0012)));
    save();
  }, { passive: false });

  const ctl = { mode: 'chase', back: false, looking: false, mouseX: 0, mouseY: 0, zoom: 1 };
  return {
    state,
    ctl,
    // Забирает мышь у зверя, когда она управляет камерой
    update(input, sensitivity) {
      input.mouseX *= sensitivity;
      input.mouseY *= state.invertY ? -sensitivity : sensitivity;
      Object.assign(ctl, {
        mode: state.camera, zoom: state.zoom, back: keys.has('KeyQ'), looking: rmb,
        mouseX: input.mouseX, mouseY: input.mouseY, sway: state.sway,
      });
      if (rmb || state.camera === 'orbit') input.mouseX = input.mouseY = 0;
    },
  };
}
