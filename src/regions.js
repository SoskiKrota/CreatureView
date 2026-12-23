// Ареалы: тропики вокруг Древа-матери. tropicality(x, z): 0 — умеренный лес, 1 — тропики
import { place } from './places.js';

const R = 170, SOFT = 45, WOBBLE = 30; // радиус, ширина перехода, неровность границы

export function tropicality(x, z) {
  const c = place('tree'), dx = x - c.x, dz = z - c.z;
  const d = Math.hypot(dx, dz), a = Math.atan2(dz, dx);
  const wob = Math.sin(a * 3 + 1.7) * 0.55 + Math.sin(a * 7 + x * 0.031) * 0.3 + Math.sin(x * 0.047 + z * 0.039) * 0.25;
  const t = Math.min(Math.max((R + wob * WOBBLE + SOFT / 2 - d) / SOFT, 0), 1);
  return t * t * (3 - 2 * t);
}
