// Столкновения с препятствиями {x, z, r, y0, y1, cone}
import * as THREE from 'three';

// Сетка: препятствие лежит во всех клетках, откуда до него можно дотянуться (запас MARGIN)
const CELL = 16, MARGIN = 3;
const cellKey = (i, j) => i * 4096 + j;

export function makeCollider(obstacles) {
  const grid = new Map();
  function insert(o) {
    const reach = o.r + MARGIN;
    for (let i = Math.floor((o.x - reach) / CELL); i <= Math.floor((o.x + reach) / CELL); i++) {
      for (let j = Math.floor((o.z - reach) / CELL); j <= Math.floor((o.z + reach) / CELL); j++) {
        const k = cellKey(i, j);
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(o);
      }
    }
  }
  obstacles.forEach(insert);
  // Для плагинов: y0/y1 потом можно менять на лету (сетка только по x, z)
  const addObstacles = (list) => { for (const o of list) { obstacles.push(o); insert(o); } };
  const near = (p) => grid.get(cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL))) ?? [];
  const radiusAt = (o, y) => (o.cone ? o.r * THREE.MathUtils.clamp((o.y1 - y) / (o.y1 - o.y0), 0, 1) : o.r);
  const outside = (o, p, pad) => p.y + pad <= o.y0 || p.y - pad >= o.y1
    || Math.hypot(p.x - o.x, p.z - o.z) >= radiusAt(o, p.y) + pad;

  // Выталкивает pos; сдвиг чуть в сторону, чтобы при ударе в лоб зверь соскальзывал
  function collide(pos, radius) {
    let hit = false;
    for (let pass = 0, again = true; again && pass < 6; pass++) for (const o of (again = false, near(pos))) {
      if (outside(o, pos, radius)) continue;
      hit = again = true;
      const dx = pos.x - o.x, dz = pos.z - o.z, d = Math.hypot(dx, dz);
      const side = radiusAt(o, pos.y) + radius - d;
      const up = o.cone ? Infinity : o.y1 + radius - pos.y, down = pos.y - (o.y0 - radius);
      if (up < side && up <= down) pos.y += up;
      else if (down < side) pos.y -= down;
      else {
        const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;
        const tx = nx - nz * 0.15, tz = nz + nx * 0.15, k = (side + 0.001) / Math.hypot(tx, tz) * 1.01;
        pos.x += tx * k; pos.z += tz * k;
      }
    }
    return hit;
  }
  const blocked = (p, pad) => near(p).some((o) => !outside(o, p, pad));
  const probe = new THREE.Vector3();
  // Доля отрезка from -> to, свободная от препятствий (0..1)
  function freeFraction(from, to, pad) {
    const n = Math.max(1, Math.ceil(from.distanceTo(to) / 0.2));
    for (let i = 1; i <= n; i++) if (blocked(probe.lerpVectors(from, to, i / n), pad)) return (i - 1) / n;
    return 1;
  }
  return { obstacles, addObstacles, collide, blocked, freeFraction };
}
