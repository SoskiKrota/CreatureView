import * as THREE from 'three';
import { tumble } from './tumble.js';

// Рыба на берегу: прыгает по земле, Space подбрасывает к воде, через STRAND секунд — гарантированный прыжок в озеро
const STRAND = 6;
const hv = new THREE.Vector3(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
let stranded = 0, hopT = 0, rescue = false;

export const flop = {
  start(pause = 0) { stranded = 0; hopT = pause; rescue = false; hv.set(0, 0, 0); },

  // swimming(x, z) — достаточно ли глубоко. Возвращает { yaw, wet }: wet — рыба снова в воде
  update(state, input, dt, yaw, swimming, { scene, world }) {
    const { pos } = state, { lake, waterLevel: level } = world;
    const ground = world.heightAt(pos.x, pos.z) + 0.3;
    const down = !rescue && pos.y <= ground && hv.y <= 0;
    stranded += dt; hopT -= dt;
    if (down) { pos.y = ground; hv.set(0, 0, 0); }
    const to = Math.atan2(lake.x - pos.x, lake.z - pos.z);
    if (!rescue && stranded > STRAND) {
      let k = 0.02;
      const at = (a, b) => a + (b - a) * k;
      while (k < 1 && world.heightAt(at(pos.x, lake.x), at(pos.z, lake.z)) > level - 3) k += 0.02;
      const T = 1.4;
      hv.set((at(pos.x, lake.x) - pos.x) / T, (level - 1 - pos.y) / T + 6.5 * T, (at(pos.z, lake.z) - pos.z) / T);
      yaw = to; rescue = true;
    } else if (down && input.up > 0 && dt) {
      yaw = to; hv.set(Math.sin(to) * 6, 6, Math.cos(to) * 6);
    } else if (down && hopT <= 0) {
      yaw += (Math.random() - 0.5) * 1.5; hv.set(Math.sin(yaw), 3, Math.cos(yaw)); hopT = 0.9;
      tumble.burst(scene, pos, 'dust', 8, 0.12);
    }
    if (!down || hv.y > 0) { hv.y -= 13 * dt; pos.addScaledVector(hv, dt); }
    const wet = swimming(pos.x, pos.z) && pos.y < level - 0.4 && hv.y < 0;
    if (wet) tumble.burst(scene, pos, 'splash', 60, 0.15);
    state.animSpeed = 2.5;
    state.quat.setFromEuler(euler.set(down ? 0 : -Math.atan2(hv.y, 4), yaw, down ? 1.4 : 0));
    return { yaw, wet };
  },
};
