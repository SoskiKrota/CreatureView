// Настроения по просьбе других модулей: follow | flee | curious.
// Возвращает true, если животным полностью управляет настроение (летуны и пловцы);
// ходокам и прыгунам задаётся только цель aim.
export function moodStep(a, dt, limitY, world) {
  const goal = a.target;
  if (!goal) return false;
  const sp = a.sp, legs = sp.type === 'walk' || sp.type === 'ground';
  const dx = goal.x - a.x, dz = goal.z - a.z, flat = Math.hypot(dx, dz) || 1;
  if (a.mood === 'flee') {
    a.aim = null;
    if (flat < 25) { a.fear = Math.max(a.fear, 0.5); a.fx = -dx / flat; a.fz = -dz / flat; }
    return false;
  }
  // скорость цели — чтобы follow повторял ход
  const p = a.was;
  let ux = 0, uy = 0, uz = 0;
  if (p && dt > 0) {
    ux = (goal.x - p.x) / dt; uy = (goal.y - p.y) / dt; uz = (goal.z - p.z) / dt;
    if (Math.hypot(ux, uy, uz) > 60) ux = uy = uz = 0;
  }
  a.was = { x: goal.x, y: goal.y, z: goal.z };
  const follow = a.mood === 'follow', stop = follow ? 0.5 : 2.5;
  a.pace = follow ? Math.hypot(ux, uz) : 0;
  a.fear = 0;
  if (legs) {
    const side = follow ? 2 : 0;
    a.aim = { x: goal.x + a.ox * side, z: goal.z + a.oz * side };
    a.stop = stop;
    return false;
  }
  // точка рядом с целью: у follow — своё место, у curious — не ближе stop
  const tx = follow ? goal.x + a.ox * 2 : goal.x - (dx / flat) * stop;
  const tz = follow ? goal.z + a.oz * 2 : goal.z - (dz / flat) * stop;
  let wx = (tx - a.x) * 1.6 + (follow ? ux : 0), wz = (tz - a.z) * 1.6 + (follow ? uz : 0);
  let wy = (goal.y + a.oy * 0.6 - a.y) * 1.6 + (follow ? uy : 0);
  const top = Math.max(sp.flee, a.pace * 1.3), v = Math.hypot(wx, wy, wz);
  if (v > top) { wx *= top / v; wy *= top / v; wz *= top / v; }
  const steer = Math.min(1, dt * 4);
  a.vx += (wx - a.vx) * steer; a.vy += (wy - a.vy) * steer; a.vz += (wz - a.vz) * steer;
  const x = a.x + a.vx * dt, z = a.z + a.vz * dt, gh = world.heightAt(x, z), level = world.waterLevel;
  if ((sp.type !== 'fish' || gh < level - 0.3) && (sp.type !== 'float' || gh < level - 0.2)) { a.x = x; a.z = z; a.gh = gh; }
  a.y = sp.type === 'float' ? level : limitY(sp, a.y + a.vy * dt, a.gh);
  // стоит и смотрит на цель
  if (!follow && Math.hypot(a.vx, a.vz) < 0.3) { a.vx = (dx / flat) * 0.01; a.vz = (dz / flat) * 0.01; a.vy = 0; }
  a.act = 1;
  return true;
}
