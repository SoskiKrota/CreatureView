// Деревья из препятствий мира (ствол и крона идут парой с общей точкой) — для белок и птиц на ветках.
export function createTreeIndex(world, cell) {
  let byCell = null;
  function build() {
    byCell = new Map();
    const list = world.obstacles ?? [];
    for (let i = 0; i < list.length - 1; i++) {
      const trunk = list[i], crown = list[i + 1];
      if (trunk.x !== crown.x || trunk.z !== crown.z || crown.r <= trunk.r) continue;
      const key = `${Math.floor(trunk.x / cell)},${Math.floor(trunk.z / cell)}`;
      if (!byCell.has(key)) byCell.set(key, []);
      byCell.get(key).push({ x: trunk.x, z: trunk.z, r: trunk.r, crown });
      i++;
    }
  }
  return (i, j) => {
    if (!byCell?.size) build();
    return byCell.get(`${i},${j}`) ?? [];
  };
}
