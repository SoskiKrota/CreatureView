// Моргание в виде из глаз: веки с мягкой тёмной кромкой смыкаются сверху и снизу (CSS-оверлей)
const KEY = 'creatureview.controls.v2';
const CLOSE = 0.08, OPEN = 0.15;
const NEVER = ['fish', 'spider', 'fern']; // век нет
let top, bottom, wait = 5, t = -1, again = false;

function lid(edge, to) {
  const el = document.createElement('div');
  el.style.cssText = `position:fixed;left:-5%;width:110%;height:66%;${edge}:0;pointer-events:none;z-index:4;display:none;`
    + `background:linear-gradient(to ${to},#05030a 72%,rgba(5,3,10,0));border-radius:${edge === 'top' ? '0 0 50% 50% / 0 0 18% 18%' : '50% 50% 0 0 / 18% 18% 0 0'}`;
  document.body.appendChild(el);
  return el;
}

function eyesView() {
  try { return JSON.parse(localStorage.getItem(KEY))?.camera === 'eyes'; } catch { return false; }
}

function draw(k) {
  for (const [el, sign] of [[top, -1], [bottom, 1]]) {
    el.style.display = k > 0 ? '' : 'none';
    el.style.transform = `translateY(${sign * (1 - k) * 100}%)`;
  }
}

export default {
  init() { top = lid('top', 'bottom'); bottom = lid('bottom', 'top'); },

  view(dt, active) {
    const name = active?.def.name;
    if (!name || NEVER.includes(name) || !eyesView()) { t = -1; draw(0); return; }
    if (t < 0) {
      if ((wait -= dt) > 0) return;
      t = 0;
    }
    t += dt;
    if (t < CLOSE) draw(t / CLOSE);
    else if (t < CLOSE + OPEN) draw(1 - (t - CLOSE) / OPEN);
    else {
      draw(0);
      t = -1;
      again = !again && Math.random() < 0.12; // изредка двойное
      wait = again ? 0.12 : (4 + Math.random() * 5) * (name === 'octopus' ? 2 : 1);
    }
  },
};
