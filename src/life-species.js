// Виды живности и мелкие помощники.
// type: fly | fish | float | ground (прыгает) | walk (ходит); h = высота над землёй/водой; view = дальность видимости
// day / night — доля особей на виду днём и ночью; band — высоты над водой, где вид ходит; orbit — ходит кругами
export const SPECIES = {
  songbird: { type: 'fly', cap: 220, n: 7, scale: 1.3, speed: 6, flee: 14, spread: 5, h: [3, 14], view: 150, night: 0.15 },
  duck: { type: 'float', cap: 80, n: 4, scale: 1.2, speed: 0.8, flee: 4, spread: 4, view: 130, night: 0.5 },
  fishSmall: { type: 'fish', cap: 300, n: 14, scale: 0.35, speed: 1.6, flee: 7, spread: 2.5, depth: 0.8, view: 60 },
  fishMedium: { type: 'fish', cap: 120, n: 6, scale: 0.85, speed: 1.4, flee: 6, spread: 4, depth: 1.8, view: 80 },
  fishLarge: { type: 'fish', cap: 40, n: 2, scale: 2, speed: 1, flee: 4.5, spread: 6, depth: 3.5, view: 100 },
  butterfly: { type: 'fly', cap: 160, n: 5, scale: 1.3, speed: 1.2, flee: 4, spread: 3, h: [0.4, 2.2], view: 55, night: 0.05 },
  dragonfly: { type: 'fly', cap: 80, n: 3, scale: 1.2, speed: 3, flee: 7, spread: 3.5, h: [0.4, 1.6], view: 50, night: 0.1 },
  bee: { type: 'fly', cap: 120, n: 6, scale: 1, speed: 1.5, flee: 4, spread: 1.2, h: [0.3, 1.3], view: 35, night: 0 },
  firefly: { type: 'fly', cap: 180, n: 8, scale: 1.1, speed: 0.6, flee: 2.5, spread: 4, h: [0.3, 2], view: 60, day: 0.2 },
  frog: { type: 'ground', cap: 80, n: 3, scale: 1.2, hop: 0.9, jump: 0.45, time: 0.45, spread: 4, view: 50, band: [0.03, 2] },
  rabbit: { type: 'ground', cap: 60, n: 2, scale: 1.2, hop: 1.4, jump: 0.35, time: 0.4, spread: 7, view: 90, band: [0.6, 99], night: 0.4 },
  squirrel: { type: 'ground', cap: 40, n: 2, scale: 1.4, hop: 0.9, jump: 0.2, time: 0.25, spread: 5, view: 60, band: [0.6, 99], flee: 4, night: 0.1 },
  deer: { type: 'walk', cap: 30, n: 4, scale: 1, speed: 1.1, flee: 8, spread: 9, view: 140, band: [0.15, 40], night: 0.6 },
  fox: { type: 'walk', cap: 12, n: 1, scale: 1.15, speed: 1.4, flee: 7, spread: 20, view: 110, band: [0.4, 40], day: 0.7 },
  heron: { type: 'walk', cap: 16, n: 1, scale: 1.15, speed: 0.45, flee: 5, spread: 7, view: 120, band: [-0.45, 0.4], night: 0.3 },
  crab: { type: 'walk', cap: 90, n: 4, scale: 1.4, speed: 0.6, flee: 2.2, spread: 3, view: 45, band: [-0.25, 1.4], side: true },
  beetle: { type: 'walk', cap: 80, n: 4, scale: 1.5, speed: 0.25, flee: 0.8, spread: 3, view: 30, band: [0.5, 40] },
  spider: { type: 'walk', cap: 40, n: 2, scale: 1.6, speed: 0.5, flee: 2, spread: 3, view: 35, band: [0.5, 40] },
  reefFish: { type: 'fish', cap: 180, n: 12, scale: 0.5, speed: 1.1, flee: 5, spread: 2.5, depth: 1.2, view: 60 },
  turtle: { type: 'fish', cap: 16, n: 1, scale: 1.2, speed: 0.7, flee: 2.5, spread: 10, depth: 2, view: 90 },
  jellyfish: { type: 'fish', cap: 60, n: 5, scale: 1.1, speed: 0.25, flee: 0.8, spread: 4, depth: 3, view: 70, upright: true },
  ray: { type: 'fish', cap: 12, n: 1, scale: 1.4, speed: 0.9, flee: 4, spread: 12, depth: 4, view: 100 },
  bat: { type: 'fly', cap: 70, n: 9, scale: 1.2, speed: 5, flee: 9, spread: 5, h: [2, 9], view: 80, day: 0 },
  gull: { type: 'fly', cap: 40, n: 4, scale: 1.4, speed: 6, flee: 9, spread: 14, h: [6, 22], view: 220, orbit: 16, night: 0.1 },
  eagle: { type: 'fly', cap: 2, n: 1, scale: 1.8, speed: 8, flee: 12, spread: 4, h: [25, 35], view: 450, orbit: 70, night: 0 },
  whale: { type: 'fish', cap: 1, n: 1, scale: 1.6, speed: 2.5, flee: 3, spread: 4, depth: 9, view: 420, orbit: 45 },
};
// Сородичи игрока: [вид, число групп]
export const KIN = {
  bird: [['songbird', 2]],
  fish: [['fishSmall', 2], ['fishMedium', 1]],
  insect: [['butterfly', 2], ['bee', 1], ['dragonfly', 1]],
  bat: [['bat', 1]],
};

export const rand = (a, b) => a + Math.random() * (b - a);
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// доля особей вида на виду при ночи night (0..1)
export const presence = (sp, night) => (sp.day ?? 1) + ((sp.night ?? 1) - (sp.day ?? 1)) * night;
