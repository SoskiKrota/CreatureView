const KEY = 'creatureview.settings';
const SLIDERS = [
  // ключ, подпись, мин, макс
  ['blur', 'Размытие', 0, 2],
  ['bloom', 'Свечение', 0, 2],
  ['flare', 'Блики солнца', 0, 2],
  ['exposure', 'Экспозиция', 0.4, 2],
  ['mouse', 'Чувствительность мыши', 0.2, 3],
  ['distance', 'Дистанция камеры', 0.5, 2],
  ['speed', 'Скорость существа', 0.3, 2],
  ['volume', 'Громкость', 0, 1],
];

const TOGGLES = [['ao', 'Тени в углах (AO)'], ['rays', 'Лучи солнца'], ['instincts', 'Инстинкты']];

// Множители (1 = как задумано), хранятся в localStorage
export function createSettings(gui, onChange) {
  const settings = Object.fromEntries(SLIDERS.map(([k]) => [k, k === 'volume' ? 0.5 : 1]));
  for (const [k] of TOGGLES) settings[k] = true;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY)) ?? {};
    for (const [k, , min, max] of SLIDERS) {
      if (Number.isFinite(saved[k])) settings[k] = Math.min(max, Math.max(min, saved[k]));
    }
    for (const [k] of TOGGLES) if (typeof saved[k] === 'boolean') settings[k] = saved[k];
  } catch { /* испорченное или недоступное хранилище: значения по умолчанию */ }

  const changed = () => {
    try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* не сохраняем */ }
    onChange(settings);
  };
  const folder = gui.addFolder('Настройки');
  const controllers = SLIDERS.map(([k, label, min, max]) =>
    folder.add(settings, k, min, max, 0.05).name(label).onChange(changed));
  controllers.push(...TOGGLES.map(([k, label]) => folder.add(settings, k).name(label).onChange(changed)));
  folder.add({
    reset() {
      for (const [k] of SLIDERS) settings[k] = k === 'volume' ? 0.5 : 1;
      for (const [k] of TOGGLES) settings[k] = true;
      controllers.forEach((c) => c.updateDisplay());
      changed();
    },
  }, 'reset').name('Сброс');
  // клавиша I; не перечисляется, чтобы не попасть в хранилище
  Object.defineProperty(settings, 'toggleInstincts', {
    value() {
      settings.instincts = !settings.instincts;
      controllers.forEach((c) => c.updateDisplay());
      changed();
      return settings.instincts;
    },
  });
  onChange(settings);
  return settings;
}
