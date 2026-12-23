import * as THREE from 'three';

// До трёх чернильных облаков: клубы-точки расходятся, тормозят и тают.
const CLOUDS = 3, N = 70, TTL = 6;

function blot() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function makeInk(scene) {
  const map = blot();
  const clouds = Array.from({ length: CLOUDS }, () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const points = new THREE.Points(geo, new THREE.PointsMaterial({ map, color: 0x07040c, transparent: true, depthWrite: false }));
    points.frustumCulled = false;
    points.visible = false;
    points.renderOrder = 2;
    scene.add(points);
    return { points, vel: new Float32Array(N * 3), age: TTL };
  });
  let next = 0;
  return {
    emit(pos, dir) {
      const c = clouds[next++ % CLOUDS], p = c.points.geometry.attributes.position;
      for (let i = 0; i < N; i++) {
        p.setXYZ(i, pos.x, pos.y, pos.z);
        const push = Math.random() * 3.5;
        for (let k = 0; k < 3; k++) c.vel[i * 3 + k] = (Math.random() - 0.5) * 3.2 + dir.getComponent(k) * push;
      }
      c.age = 0;
      c.points.visible = true;
    },
    update(dt, level) {
      for (const c of clouds) {
        if (!c.points.visible) continue;
        c.age += dt;
        const p = c.points.geometry.attributes.position, a = p.array, drag = Math.exp(-1.6 * dt);
        for (let i = 0; i < N * 3; i++) {
          c.vel[i] = c.vel[i] * drag + (Math.random() - 0.5) * 0.7 * dt;
          a[i] += c.vel[i] * dt;
        }
        for (let i = 1; i < N * 3; i += 3) a[i] = Math.min(a[i], level - 0.2);
        p.needsUpdate = true;
        c.points.material.size = 0.5 + 2.3 * (1 - Math.exp(-c.age * 1.4));
        c.points.material.opacity = 0.85 * Math.min(1, (TTL - c.age) / 3.5);
        if (c.age >= TTL) c.points.visible = false;
      }
    },
    dispose() {
      for (const { points } of clouds) {
        scene.remove(points);
        points.geometry.dispose();
        points.material.dispose();
      }
      map.dispose();
    },
  };
}
