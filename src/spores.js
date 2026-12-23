import * as THREE from 'three';

// Эффекты папоротника: облако спор, ведущая спора и корневая сеть (грибница)
const CLOUD = 260, NET_TIME = 3.8;

function dotTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.25, 'rgba(255,230,160,0.8)');
  r.addColorStop(1, 'rgba(255,200,90,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export function createSpores(world) {
  const group = new THREE.Group();
  const map = dotTexture();
  const pts = new Float32Array(CLOUD * 3), vel = new Float32Array(CLOUD * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
  const cloudMat = new THREE.PointsMaterial({ map, size: 0.035, color: 0xd9a84e, transparent: true, depthWrite: false, opacity: 0 });
  const cloud = new THREE.Points(geo, cloudMat);
  cloud.frustumCulled = false;
  cloud.visible = false;

  const hero = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: 0xffd27a, transparent: true, depthWrite: false }));
  hero.scale.setScalar(0.09);
  hero.visible = false;
  group.add(cloud, hero);

  let net = null, netTime = 0, life = 0;
  const netUniforms = { uTime: { value: 0 }, uFade: { value: 0 } };
  const netMat = new THREE.ShaderMaterial({
    uniforms: netUniforms, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, forceSinglePass: true,
    vertexShader: `attribute vec2 aLine; varying vec2 vLine;
      void main() { vLine = aLine; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform float uTime, uFade; varying vec2 vLine;
      void main() {
        float grow = smoothstep(0.0, 1.0, uTime * 7.0 - vLine.x);
        float pulse = pow(0.5 + 0.5 * sin(vLine.x * 3.0 - uTime * 7.0), 8.0);
        float soft = 1.0 - abs(vLine.y);
        gl_FragColor = vec4(vec3(0.25, 0.85, 0.75) * (0.35 + 1.6 * pulse), grow * uFade * soft * 0.8);
      }`,
  });

  const clearNet = () => { if (net) { group.remove(net); net.geometry.dispose(); net = null; } };

  // Нити от from к каждой точке targets: извилистые ленты по рельефу с боковыми отростками
  function roots(from, targets) {
    clearNet();
    const pos = [], line = [];
    const ground = (x, z) => Math.max(world.heightAt(x, z), world.waterLevel) + 0.04;
    function thread(a, b, width, start, branch) {
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 0.01;
      const n = Math.max(6, Math.ceil(len * 7)), nx = -dz / len, nz = dx / len, phase = Math.random() * 6;
      let prev = null;
      for (let i = 0; i <= n; i++) {
        const t = i / n, bend = Math.sin(t * Math.PI) * (Math.sin(t * len * 4 + phase) * 0.12 + Math.sin(t * len * 11 + phase) * 0.04);
        const x = a.x + dx * t + nx * bend, z = a.z + dz * t + nz * bend, y = ground(x, z);
        const w = width * (1 - 0.6 * t), d = start + t * len;
        const cur = [[x + nx * w, y, z + nz * w, d, 1], [x - nx * w, y, z - nz * w, d, -1]];
        if (prev) {
          for (const v of [prev[0], prev[1], cur[1], prev[0], cur[1], cur[0]]) { pos.push(v[0], v[1], v[2]); line.push(v[3], v[4]); }
        }
        prev = cur;
        if (branch && i % 4 === 2) {
          const ang = Math.random() * 6.28, r = 0.15 + Math.random() * 0.5;
          thread({ x, z }, { x: x + Math.cos(ang) * r, z: z + Math.sin(ang) * r }, w * 0.45, d, false);
        }
      }
    }
    for (const t of targets) thread(from, t, 0.022, 0, true);
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * 6.28 + Math.random() * 0.3, r = 0.5 + Math.random() * 1.1;
      thread(from, { x: from.x + Math.cos(a) * r, z: from.z + Math.sin(a) * r }, 0.012, 0, true);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aLine', new THREE.Float32BufferAttribute(line, 2));
    net = new THREE.Mesh(g, netMat);
    net.frustumCulled = false;
    net.renderOrder = 20;
    group.add(net);
    netTime = 0;
  }

  // Залп спор из кроны
  function burst(origin, wind) {
    for (let i = 0; i < CLOUD; i++) {
      const o = i * 3, a = Math.random() * 6.28, r = Math.random() * 0.45;
      pts[o] = origin.x + Math.cos(a) * r;
      pts[o + 1] = origin.y + 0.25 + Math.random() * 0.3;
      pts[o + 2] = origin.z + Math.sin(a) * r;
      vel[o] = wind.x * (0.15 + Math.random() * 0.5) + Math.cos(a) * 0.5;
      vel[o + 1] = 0.4 + Math.random() * 1.1;
      vel[o + 2] = wind.z * (0.15 + Math.random() * 0.5) + Math.sin(a) * 0.5;
    }
    cloud.visible = true;
    life = 7;
  }

  function update(dt, wind, time) {
    if (net) {
      netTime += dt;
      netUniforms.uTime.value = netTime;
      netUniforms.uFade.value = Math.min(1, netTime * 3, Math.max(0, NET_TIME - netTime));
      if (netTime >= NET_TIME) clearNet();
    }
    if (life > 0) {
      life -= dt;
      const k = 1 - Math.exp(-dt * 0.6);
      for (let i = 0; i < CLOUD; i++) {
        const o = i * 3;
        vel[o] += (wind.x * 0.7 - vel[o]) * k + Math.sin(time * 2 + i) * 0.3 * dt;
        vel[o + 1] += (-0.12 - vel[o + 1]) * k;
        vel[o + 2] += (wind.z * 0.7 - vel[o + 2]) * k + Math.cos(time * 1.7 + i) * 0.3 * dt;
        pts[o] += vel[o] * dt; pts[o + 1] += vel[o + 1] * dt; pts[o + 2] += vel[o + 2] * dt;
      }
      geo.attributes.position.needsUpdate = true;
      cloudMat.opacity = Math.min(1, life / 3);
      cloud.visible = life > 0;
    }
  }

  function dispose() {
    clearNet();
    geo.dispose(); cloudMat.dispose(); netMat.dispose(); hero.material.dispose(); map.dispose();
  }

  return { group, hero, roots, burst, update, dispose };
}
