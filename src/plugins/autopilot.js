// Автопилот: T или 60 с бездействия — зверем управляет компьютер, любое движение игрока возвращает управление.
import { createBrain, hasBrain } from '../brains.js';

const KEY = 'creatureview.autopilot';
const MOVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'KeyC', 'ShiftLeft', 'ShiftRight'];
const IDLE = 60, MOUSE_LIMIT = 40, TAP = 0.12;

const cfg = { idle: false };
try { cfg.idle = localStorage.getItem(KEY) === '1'; } catch { /* без хранилища */ }

let ctx, label, on = false, brain = null, who = '', idle = 0, mouse = 0, own = false;
let cameraT = 0, homeCamera = null;
const held = new Map(); // нажатые нами клавиши -> сколько ещё держать

function send(type, code) {
  own = true; // свои события не должны выключать автопилот
  window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
  own = false;
}

function camera() {
  try { return JSON.parse(localStorage.getItem('creatureview.controls'))?.camera ?? 'chase'; } catch { return 'chase'; }
}

// Переключает камеру клавишей V, пока не получится нужный режим
function setCamera(mode) {
  for (let i = 0; i < 6 && camera() !== mode; i++) { send('keydown', 'KeyV'); send('keyup', 'KeyV'); }
}

function release() {
  for (const code of held.keys()) send('keyup', code);
  held.clear();
}

function set(value) {
  if (on === value) return;
  on = value;
  brain = null;
  idle = mouse = 0;
  label.style.display = on ? '' : 'none';
  if (on) { cameraT = 20 + Math.random() * 15; return; }
  release();
  if (homeCamera) setCamera(homeCamera);
  homeCamera = null;
}

function onKey(e) {
  if (own) return;
  idle = 0;
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest?.('input, textarea, select')) return;
  if (e.code === 'KeyT') { if (!e.repeat) set(!on); } else if (on && MOVE.includes(e.code)) set(false);
  // игрок сам выбрал камеру — прежнюю не возвращаем
  else if (e.code === 'KeyV') homeCamera = null;
}

function onMouse(e) {
  const d = Math.abs(e.movementX) + Math.abs(e.movementY);
  if (d > 1) idle = 0;
  if (on && (mouse += d) > MOUSE_LIMIT) set(false);
}

export default {
  init(context) {
    ctx = context;
    label = document.createElement('div');
    label.textContent = 'Автопилот';
    label.style.cssText = 'position:fixed;top:10px;left:50%;transform:translateX(-50%);padding:3px 12px;border-radius:12px;'
      + 'background:rgba(0,0,0,.4);color:#fff;font:13px system-ui,sans-serif;pointer-events:none;display:none';
    document.body.appendChild(label);
    addEventListener('keydown', onKey);
    addEventListener('mousemove', onMouse);
    addEventListener('mousedown', () => { idle = 0; });
    addEventListener('wheel', () => { idle = 0; }, { passive: true });
    ctx.gui.add(cfg, 'idle').name('Автопилот через 60 с').onChange((v) => {
      idle = 0;
      try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* без хранилища */ }
    });
  },

  update(dt, active) {
    mouse = Math.max(0, mouse - 80 * dt); // мелкое дрожание мыши не в счёт
    for (const [code, left] of held) {
      if (left > dt) held.set(code, left - dt);
      else { held.delete(code); send('keyup', code); }
    }
    if (ctx.paused || !active || !hasBrain(active.def.name)) return;
    if (!on) {
      if (cfg.idle && (idle += dt) > IDLE) set(true);
      return;
    }
    if ((cameraT -= dt) > 0) return;
    if (homeCamera) {
      setCamera(homeCamera);
      homeCamera = null;
      cameraT = 25 + Math.random() * 20;
    } else if (camera() !== 'cinema') {
      homeCamera = camera();
      setCamera('cinema');
      cameraT = 12 + Math.random() * 10;
    }
  },

  input(dt, active, context) {
    if (!on || !dt || !hasBrain(active.def.name)) return;
    if (!brain || who !== active.def.name) {
      who = active.def.name;
      brain = createBrain(who, context);
    }
    const { press, ...axes } = brain.think(active.state, dt);
    Object.assign(context.input, axes, { mouseX: 0, mouseY: 0 });
    for (const code of press) {
      if (held.has(code)) continue;
      held.set(code, TAP);
      send('keydown', code);
    }
  },
};
