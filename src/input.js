// forward: W/S, turn: D(+1)/A(-1), pitch: стрелки вверх(+1)/вниз(-1), up: Space(+1)/C(-1),
// boost: Shift, mouseX/mouseY: смещение мыши за кадр в пикселях (вправо/вниз = +)
export const input = { forward: 0, turn: 0, pitch: 0, up: 0, boost: false, mouseX: 0, mouseY: 0 };

export const keys = new Set();
const axis = (plus, minus) => (keys.has(plus) ? 1 : 0) - (keys.has(minus) ? 1 : 0);
const AXES = { forward: ['KeyW', 'KeyS'], turn: ['KeyD', 'KeyA'], pitch: ['ArrowUp', 'ArrowDown'], up: ['Space', 'KeyC'] };
const RAMP = 0.12, MOUSE_SMOOTH = 0.04, MAX_JUMP = 150; // с, с, пиксели за событие
const clip = (v) => Math.max(-MAX_JUMP, Math.min(MAX_JUMP, v));
let mx = 0, my = 0, drag = false;

export function resetMouse() { mx = my = 0; }

export function initInput(canvas) {
  addEventListener('keydown', (e) => { keys.add(e.code); if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault(); });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => { keys.clear(); drag = false; });
  canvas.addEventListener('click', () => canvas.requestPointerLock()?.catch?.(() => {}));
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  // без захвата мышь работает при зажатой кнопке
  canvas.addEventListener('mousedown', () => { drag = true; });
  addEventListener('mouseup', (e) => { if (!e.buttons) drag = false; });
  addEventListener('mousemove', (e) => {
    if (document.pointerLockElement === canvas || (drag && e.buttons)) { mx += clip(e.movementX); my += clip(e.movementY); }
  });
}

// smoothing: множитель сглаживания (0 = выключено)
export function updateInput(dt, smoothing = 1) {
  for (const [name, [plus, minus]] of Object.entries(AXES)) {
    const goal = axis(plus, minus), step = smoothing > 0 ? dt / (RAMP * smoothing) : 2;
    input[name] += Math.max(-step, Math.min(step, goal - input[name]));
  }
  input.boost = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const part = smoothing > 0 ? 1 - Math.exp(-dt / (MOUSE_SMOOTH * smoothing)) : 1;
  input.mouseX = Math.abs(mx) < 0.05 ? mx : mx * part;
  input.mouseY = Math.abs(my) < 0.05 ? my : my * part;
  mx -= input.mouseX;
  my -= input.mouseY;
}
