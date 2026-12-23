// Панель подсказки по управлению: одна низкая полоса внизу по центру, кейкапы, мышь из SVG, подсветка нажатых клавиш.
// Модуль сам добавляет свой <style> и разметку. Разворот панели ведёт controls.js (клавиша H).

const CSS = `
#hk{position:fixed;left:0;right:0;bottom:8px;z-index:5;display:flex;justify-content:center;pointer-events:none;font:12px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;color:#e6ebf2;user-select:none;-webkit-user-select:none}
#hk .hk-full,#hk .hk-mini{box-sizing:border-box;background:rgba(12,16,22,.5);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);border:1px solid rgba(255,255,255,.12);box-shadow:0 10px 28px rgba(0,0,0,.35);transition:opacity .45s ease,transform .45s ease}
#hk .hk-full{position:relative;box-sizing:border-box;width:min(1280px,calc(100vw - 16px));max-width:calc(100vw - 16px);max-height:25vh;overflow:hidden;display:flex;flex-wrap:wrap;justify-content:center;align-content:center;align-items:flex-start;gap:8px 4px;padding:8px 6px;border-radius:12px}
#hk.hk-lean .hk-grp.opt{display:none}
#hk .hk-more{display:none;align-self:center;height:22px;padding:0 10px;border:1px solid rgba(143,184,230,.45);border-radius:8px;background:rgba(255,255,255,.06);color:#8fb8e6;font:600 11px/1 system-ui,sans-serif;cursor:pointer;pointer-events:auto}
#hk .hk-more.v{display:inline-flex;align-items:center}
#hk .hk-grp{display:flex;flex-direction:column;padding:0 7px;border-left:1px solid rgba(255,255,255,.12)}
#hk .hk-grp:first-child{border-left:0}
#hk .hk-h{font:600 9px/1 system-ui,sans-serif;letter-spacing:.09em;text-transform:uppercase;color:#8fb8e6;margin:2px 0 auto}
#hk .hk-items{display:flex;align-items:flex-end;gap:6px}
#hk .hk-it{display:flex;flex-direction:column;align-items:center;gap:3px}
#hk .hk-kc{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;min-width:22px;height:22px;padding:0 6px;border-radius:6px;background:linear-gradient(#4b525f,#2b303a);box-shadow:inset 0 1px 0 rgba(255,255,255,.3),0 2px 0 #0e1116,0 3px 5px rgba(0,0,0,.35);font:600 11px/1 system-ui,sans-serif;color:#f3f6fa;transition:transform .07s ease,box-shadow .07s ease,background .07s ease}
#hk .hk-kc.wd{min-width:52px}
#hk .hk-kc.sp{min-width:84px}
#hk .hk-kc.on{transform:translateY(2px);background:linear-gradient(#63b0f2,#2f74bb);box-shadow:inset 0 1px 0 rgba(255,255,255,.4),0 0 0 #0e1116,0 0 14px rgba(110,190,255,.75)}
#hk .hk-cross{display:grid;grid-template-columns:repeat(3,22px);grid-template-rows:repeat(2,22px);gap:2px}
#hk .hk-cap{color:#9aa4b3;font-size:11px;line-height:1;white-space:nowrap}
#hk .hk-m{display:block;width:22px;height:30px;overflow:visible}
#hk .hk-hl{fill:rgba(90,168,238,.22)}
#hk .hk-hl.on{fill:#5aa8ee}
#hk .hk-mini{position:absolute;left:0;right:0;bottom:8px;margin:0 auto;width:max-content;display:flex;align-items:center;gap:8px;padding:5px 11px 5px 6px;border-radius:10px;opacity:0;transform:translateY(8px)}
#hk .hk-mini .hk-l{color:#c8d0dc}
#hk .hk-full{opacity:1;transform:none}
#hk.hk-c .hk-full{opacity:0;transform:translateY(12px) scale(.98);pointer-events:none}
#hk.hk-c .hk-mini{opacity:1;transform:none}
`;

const mouse = (hl) => '<svg class="hk-m" viewBox="-6 -6 42 54" fill="none">'
  + '<rect x="2" y="2" width="26" height="38" rx="13" stroke="#aeb8c6" stroke-width="1.5"/>'
  + '<path d="M2 15H28M15 2V15" stroke="#aeb8c6" stroke-width="1.2"/>'
  + (hl === 'right' ? '<path class="hk-hl" data-k="MouseRight" d="M15 2A13 13 0 0 1 28 15H15Z"/>' : '')
  + (hl === 'wheel'
    ? '<rect class="hk-hl" data-k="Wheel" x="13.2" y="6" width="3.6" height="6" rx="1.8" stroke="#aeb8c6" stroke-width="1.2"/>'
    : '<rect x="13.2" y="6" width="3.6" height="6" rx="1.8" stroke="#aeb8c6" stroke-width="1.2"/>')
  + '</svg>';

const key = (code, label, cls = '') => `<span class="hk-kc ${cls}" data-k="${code}">${label}</span>`;
// Элемент: кейкап (или иконка) и подпись под ним. sec — вторичная подпись, прячется на узких экранах.
const item = (inner, caption, sec = false) =>
  `<div class="hk-it">${inner}<span class="hk-cap${sec ? ' sec' : ''}">${caption}</span></div>`;
const group = (title, items, cls = '') =>
  `<div class="hk-grp${cls ? ' ' + cls : ''}"><div class="hk-h">${title}</div><div class="hk-items">${items}</div></div>`;

const CROSS = '<div class="hk-cross">'
  + '<span class="hk-kc" data-k="KeyW" style="grid-column:2;grid-row:1">W</span>'
  + '<span class="hk-kc" data-k="KeyA" style="grid-column:1;grid-row:2">A</span>'
  + '<span class="hk-kc" data-k="KeyS" style="grid-column:2;grid-row:2">S</span>'
  + '<span class="hk-kc" data-k="KeyD" style="grid-column:3;grid-row:2">D</span>'
  + '</div>';

// Умения по номеру зверя (индекс 0 = Digit1). [код, подпись на кейкапе, класс, подпись].
const HUNT = [['ShiftLeft ShiftRight', 'Shift', 'wd', 'охота']];
const SKILLS = [
  HUNT, HUNT, HUNT,
  [['KeyE', 'E', '', 'крик']],
  [['KeyE', 'E', '', 'нить'], ['KeyF', 'F', '', 'сеть'], ['Space', 'Space', 'sp', 'прыжок']],
  [['KeyE', 'E', '', 'маскировка'], ['KeyF', 'F', '', 'чернила']],
  [['KeyW', 'W', '', 'время'], ['Space', 'Space', 'sp', 'побег'], ['KeyE', 'E', '', 'корни'], ['KeyF', 'F', '', 'споры']],
  [['KeyF', 'F', '', 'ночное зрение'], ['Space', 'Space', 'sp', 'прыжок']],
];
const skillsHead = (i) => '<div class="hk-h">Умения</div><div class="hk-items">'
  + SKILLS[i].map(([c, l, cls, cap]) => item(key(c, l, cls), cap)).join('') + '</div>';

const PANEL = '<div class="hk-full">'
  + group('Движение',
      item(CROSS, 'ход')
    + item(key('Space', 'Space', 'sp'), 'вверх')
    + item(key('KeyC', 'C'), 'вниз')
    + item(key('ShiftLeft ShiftRight', 'Shift', 'wd'), 'рывок'))
  + group('Камера',
      item(key('KeyV', 'V'), 'камера')
    + item(mouse('right'), 'осмотр')
    + item(key('KeyQ', 'Q'), 'назад', true)
    + item(mouse('wheel'), 'дистанция', true), 'opt')
  + group('Звери',
      item(key('Digit1', '1'), 'птица')
    + item(key('Digit2', '2'), 'рыба')
    + item(key('Digit3', '3'), 'бабочка')
    + item(key('Digit4', '4'), 'мышь')
    + item(key('Digit5', '5'), 'паук')
    + item(key('Digit6', '6'), 'осьминог')
    + item(key('Digit7', '7'), 'папоротник')
    + item(key('Digit8', '8'), 'кот'))
  + '<div class="hk-grp" id="hk-skills">' + skillsHead(0) + '</div>'
  + group('Режим',
      item(key('KeyT', 'T'), 'авто', true)
    + item(key('KeyX', 'X'), 'позвать', true)
    + item(key('KeyG', 'G'), 'дом', true)
    + item(key('KeyP', 'P'), 'фото')
    + item(key('KeyR', 'R'), 'старт', true)
    + item(key('KeyI', 'I'), 'инст.', true)
    + item(key('KeyH', 'H'), 'скрыть', true), 'opt')
  + '<button class="hk-more" type="button">ещё</button>'
  + '</div>';

const MINI = '<div class="hk-mini">' + key('KeyH', 'H') + '<span class="hk-l">управление</span></div>';

// Через 12 с после первого управления панель сворачивается в кнопку H.
export function createHotkeys({ onAutoCollapse } = {}) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.id = 'hk';
  root.innerHTML = PANEL + MINI;
  document.body.appendChild(root);

  const mark = (code, on) => {
    if (!code) return;
    root.querySelectorAll(`[data-k~="${code}"]`).forEach((el) => el.classList.toggle('on', on));
  };
  let open = true, started = false, wheelTimer = 0, cur = 0;
  const skills = root.querySelector('#hk-skills');
  const moreBtn = root.querySelector('.hk-more');
  let more = false;

  // Если строк больше двух, прячем «Камера» и «Режим» за кнопкой «ещё».
  const fit = () => {
    root.classList.remove('hk-lean');
    const rows = new Set([...root.querySelectorAll('.hk-full > .hk-grp')]
      .map((g) => Math.round(g.getBoundingClientRect().top))).size;
    if (rows <= 2) more = false;
    root.classList.toggle('hk-lean', rows > 2 && !more);
    moreBtn.classList.toggle('v', rows > 2);
    moreBtn.textContent = more ? 'меньше' : 'ещё';
  };
  moreBtn.addEventListener('click', () => { more = !more; fit(); });
  addEventListener('resize', fit);

  const start = () => {
    if (started) return;
    started = true;
    setTimeout(() => { if (open && onAutoCollapse) onAutoCollapse(); }, 12000);
  };

  addEventListener('keydown', (e) => {
    if (/^Digit[1-8]$/.test(e.code)) {
      const i = Number(e.code.slice(5)) - 1;
      if (i !== cur) { cur = i; skills.innerHTML = skillsHead(i); fit(); }
    }
    mark(e.code, true);
    start();
  });
  fit();
  addEventListener('keyup', (e) => mark(e.code, false));
  addEventListener('blur', () => root.querySelectorAll('.on').forEach((el) => el.classList.remove('on')));
  addEventListener('pointerdown', (e) => { start(); if (e.button === 2) mark('MouseRight', true); });
  addEventListener('pointerup', (e) => { if (e.button === 2) mark('MouseRight', false); });
  addEventListener('wheel', () => {
    start();
    mark('Wheel', true);
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => mark('Wheel', false), 160);
  }, { passive: true });

  return {
    isOpen: () => open,
    setExpanded(v) {
      open = !!v;
      root.classList.toggle('hk-c', !open);
    },
  };
}

// Общий экземпляр: controls.js синхронизирует его с клавишей H.
export const hotkeys = createHotkeys({
  onAutoCollapse: () => hotkeys.setExpanded(false),
});
