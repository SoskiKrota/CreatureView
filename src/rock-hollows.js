// Геометрия грота и кратера
import * as THREE from 'three';
import { Builder, strata, hash, fbm } from './rock-shapes.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2, { lerp, clamp, smoothstep } = THREE.MathUtils;
const col = (c) => { const x = new THREE.Color(c); return () => x; };
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export function cave(world, c) {
  const rock = new Builder(), obstacles = [], R = 24, H = 23, h0 = world.heightAt(c.x, c.z);
  // входы вдоль склона: там земля по обе стороны примерно на одной высоте
  const gx = world.heightAt(c.x + R, c.z) - world.heightAt(c.x - R, c.z), gz = world.heightAt(c.x, c.z + R) - world.heightAt(c.x, c.z - R);
  const up = Math.atan2(gz, gx), doors = [up + Math.PI / 2, up - Math.PI / 2], hole = { a: up + Math.PI, t: 0.7 };
  const surface = (a, t, r, h) => {
    // склон крутой: берём самую низкую землю вокруг точки, чтобы основание не повисло
    const low = Math.min(...[r - 5, r, r + 5].map((d) => world.heightAt(c.x + Math.cos(a) * d, c.z + Math.sin(a) * d)));
    const ground = Math.min(low, h0 + H - 8) - 6;
    const k = Math.cos(t * Math.PI / 2) ** 0.6;
    const p = V(c.x + Math.cos(a) * r * k, lerp(ground, h0 + h, Math.sin(t * Math.PI / 2) ** 0.9), c.z + Math.sin(a) * r * k);
    const n = 1 + (fbm(p, 0.14) - 0.5) * 0.3;
    p.x = c.x + (p.x - c.x) * n; p.z = c.z + (p.z - c.z) * n;
    p.y += (fbm(p, 0.22) - 0.5) * 3;
    return p;
  };
  const isHole = (a, t) => {
    const x = c.x + Math.cos(a) * R, z = c.z + Math.sin(a) * R;
    const y = surface(a, t, R, H).y, floor = world.heightAt(x, z);
    if (doors.some((d) => turn(a, d) < 0.36 - Math.max(0, y - floor - 8) * 0.03) && y < floor + 15) return true;
    return turn(a, hole.a) < 0.42 && Math.abs(t - hole.t) < 0.11;
  };
  const NA = 72, NT = 22, open = (i, j) => isHole(((i + 0.5) / NA) * TAU, (j + 0.5) / NT);
  const crystals = [];
  for (let n = 0; n < 16; n++) {
    let a = hash(n + 11) * TAU;
    if (doors.some((d) => turn(a, d) < 0.45)) a += 0.95;
    const d = 15 + hash(n) * 6, x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
    const tint = new THREE.Color([0x49e6ff, 0xb46bff, 0x58ffb0, 0x6b9dff][n % 4]);
    const base = V(x, world.heightAt(x, z), z);
    for (let k = 0; k < 7; k++) {
      const dir = V(hash(n * 9 + k) - 0.5, 0.7 + hash(k + n), hash(k * 5 + n) - 0.5).normalize();
      crystals.push({ pos: base.clone().addScaledVector(dir, 0.7), dir, len: 1.6 + hash(n + k * 3) * 4, tint });
    }
    crystals.push({ lamp: true, pos: base.clone().add(V(0, 1.5, 0)), tint });
  }
  const lamps = crystals.filter((k) => k.lamp);
  const inner = new THREE.Color(0x4a4448);
  const glow = (p) => lamps.reduce((sum, l) => sum.add(l.tint.clone().multiplyScalar(0.55 / (1 + p.distanceToSquared(l.pos) * 0.05))), new THREE.Color(0, 0, 0));
  rock.glow = glow;
  const A = rock.grid(NA, NT, (u, v) => surface(u * TAU, v, R, H), () => inner, open);
  rock.glow = null;
  const B = rock.grid(NA, NT, (u, v) => surface(u * TAU, v, R + 5, H + 6), strata, open);
  // кромки проёмов: соединяем внутреннюю и наружную стенки
  for (let i = 0; i < NA; i++) for (let j = 0; j < NT; j++) {
    if (open(i, j)) continue;
    const edge = (p, q) => rock.quad(A[p[0]][p[1]], A[q[0]][q[1]], B[q[0]][q[1]], B[p[0]][p[1]], strata);
    if (open((i + 1) % NA, j)) edge([i + 1, j], [i + 1, j + 1]);
    if (open((i + NA - 1) % NA, j)) edge([i, j], [i, j + 1]);
    if (j < NT - 1 && open(i, j + 1)) edge([i, j + 1], [i + 1, j + 1]);
    if (j > 0 && open(i, j - 1)) edge([i, j], [i + 1, j]);
  }
  // каменный пол поверх травы и осыпь вокруг подножия
  rock.glow = glow;
  rock.grid(72, 16, (u, v) => {
    const a = u * TAU, r = v * (R + 1), x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
    return V(x, world.heightAt(x, z) + 0.45 + fbm(V(x, 0, z), 0.3) * 0.5, z);
  }, () => inner);
  rock.glow = null;
  for (let i = 0; i < 60; i++) {
    const a = hash(i + 400) * TAU, d = R + 4 + hash(i + 500) * 6, size = 1 + hash(i + 600) ** 2 * 3.5;
    if (doors.some((door) => turn(a, door) < 0.5)) continue;
    const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d;
    rock.blob(V(x, world.heightAt(x, z), z), size, size * 0.8, size, strata, 0.5, 1);
  }
  for (let i = 0; i < 50; i++) {
    const a = hash(i + 200) * TAU, t = 0.55 + hash(i + 300) * 0.4;
    if (isHole(a, t) || isHole(a, t - 0.12)) continue;
    const from = surface(a, t, R, H), len = 1 + hash(i) * 4.5;
    rock.glow = glow;
    rock.horn([from.clone().add(V(0, 0.8, 0)), from.clone().add(V(0, -len * 0.5, 0)), from.clone().add(V(0, -len, 0))], 0.4 + len * 0.13, col(0x6a5f58), 6);
    rock.glow = null;
  }
  for (let j = 0; j <= 16; j++) {
    const t = j / 16, rows = Math.max(1, Math.round((TAU * (R + 2.5) * Math.cos(t * Math.PI / 2) ** 0.6) / 3.6));
    for (let i = 0; i < rows; i++) {
      const a = ((i + (j % 2) * 0.5) / rows) * TAU;
      if (isHole(a, t) || [-0.09, 0.09].some((d) => isHole(a + d, t))) continue;
      const p = surface(a, t, R + 2.5, H + 3), prev = surface(a, Math.max(0, t - 1 / 16), R + 2.5, H + 3);
      const next = surface(a, Math.min(1, t + 1 / 16), R + 2.5, H + 3);
      obstacles.push({ x: p.x, z: p.z, r: 2.7, y0: Math.min(p.y - 2, (p.y + prev.y) / 2), y1: Math.max(p.y + 2, (p.y + next.y) / 2) });
    }
  }
  const roof = surface(hole.a, hole.t, R + 2, H + 2);
  return { rock: rock.build(), obstacles, crystals: crystals.filter((k) => !k.lamp), roof, center: V(c.x, h0, c.z), doors, R, H };
}

export function crater(world, c) {
  const rock = new Builder(), obstacles = [], R = 21;
  const hs = [];
  for (let x = -18; x <= 18; x += 3) for (let z = -18; z <= 18; z += 3) if (Math.hypot(x, z) <= 18) hs.push(world.heightAt(c.x + x, c.z + z));
  hs.sort((a, b) => a - b);
  const level = hs[Math.floor(hs.length * 0.5)] + 1.4;
  // кольца солей от воды наружу; лежат поверх чаши рельефа, а где она ниже воды — образуют бортик
  const rings = [[18, 0x2f6f68], [21, 0xe8e4c8], [23, 0xf0cf4a], [25, 0xe0862c], [27.5, 0xa8432a], [40, 0x6b4a3e]];
  const radii = [15, 18, 20, 21, 22, 23, 24, 25, 26, 27.5, 29, 31, 34];
  const lip = [-2, -0.8, 0.1, 0.6, 0.45, 0.8, 0.6, 1.1, 0.8, 1, 0.5, -0.5, -5];
  const paint = (p) => {
    const d = Math.hypot(p.x - c.x, p.z - c.z) + (fbm(p, 0.2) - 0.5) * 3.5;
    return new THREE.Color((rings.find(([r]) => d <= r) ?? rings[5])[1]);
  };
  rock.grid(128, radii.length - 1, (u, v) => {
    const a = u * TAU, i = Math.round(v * (radii.length - 1));
    const q = V(Math.cos(a) * 3, i * 0.4, Math.sin(a) * 3), r = radii[i] * (0.95 + fbm(q, 0.9) * 0.1);
    const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r, ground = world.heightAt(x, z);
    const y = i < 2 ? level + lip[i] : i >= radii.length - 2 ? ground + Math.min(0, lip[i]) : Math.max(ground + 0.35, level + lip[i] * (0.5 + fbm(q, 1.6)));
    return V(x, y, z);
  }, paint);
  for (let i = 0; i < 70; i++) {
    const a = hash(i + 60) * TAU, d = 22.5 + hash(i) * 12, s = 0.5 + hash(i + 1) ** 3 * 2.2;
    const x = c.x + Math.cos(a) * d, z = c.z + Math.sin(a) * d, y = world.heightAt(x, z);
    rock.blob(V(x, Math.max(y, d < 27 ? level : y), z), s, s * 0.8, s, i % 4 ? strata : col(0xd9b84a), 0.5, 1);
    if (s > 1.6) obstacles.push({ x, z, r: s, y0: y - 1, y1: Math.max(y, level) + s * 0.7 });
  }
  return { rock: rock.build(), obstacles, level, R };
}