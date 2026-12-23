import * as THREE from 'three';

// Подводные декорации осьминога: поверхность снизу, каустика, водоросли, взвесь (ночью светится), щели и ракушки.
function makeSurface(lake, level) {
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uDay: { value: 1 } }]),
    vertexShader: `
      varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform float uTime, uDay; varying vec3 vW;
      #include <fog_pars_fragment>
      void main(){
        vec2 p = vW.xz * 0.6;
        float r = sin(p.x + uTime) * sin(p.y * 1.3 - uTime * 0.8) + 0.5 * sin((p.x + p.y) * 2.1 + uTime * 1.7);
        float d = length(vW.xz - cameraPosition.xz);
        float window = 1.0 - smoothstep(9.0, 30.0, d + r * 4.0);
        vec3 col = mix(vec3(0.16, 0.55, 0.62), vec3(0.8, 1.0, 1.0), window) + max(r, 0.0) * 0.18;
        gl_FragColor = vec4(col * uDay, 0.85);
        #include <fog_fragment>
      }`,
    transparent: true, fog: true, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(lake.radius * 1.7, 64).rotateX(Math.PI / 2), mat);
  mesh.position.set(lake.x, level - 0.05, lake.z);
  return mesh;
}

function makeCaustics(world) {
  const { x, z } = world.lake;
  const geo = new THREE.PlaneGeometry(152, 152, 76, 76).rotateX(-Math.PI / 2).translate(x, 0, z);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, Math.min(world.heightAt(p.getX(i), p.getZ(i)) + 0.06, world.waterLevel - 0.1));
  return new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uDay: { value: 1 }, uLevel: { value: world.waterLevel } },
    vertexShader: `varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uTime, uDay, uLevel; varying vec3 vW;
      void main(){
        vec2 p = vW.xz * 0.9; float t = uTime * 0.7;
        p += vec2(sin(p.y * 0.7 + t), cos(p.x * 0.6 - t));
        float a = abs(sin(p.x + t) + sin(p.y - t * 1.2) + sin((p.x + p.y) * 0.7 + t * 0.5));
        float c = pow(max(0.0, 1.0 - a * 0.7), 3.0);
        float depth = uLevel - vW.y;
        float fade = smoothstep(0.2, 2.0, depth) * (1.0 - smoothstep(14.0, 28.0, depth));
        fade *= 1.0 - smoothstep(40.0, 80.0, distance(vW, cameraPosition));
        gl_FragColor = vec4(vec3(0.55, 0.9, 0.75) * c * fade * 0.6 * uDay, 1.0);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4,
  }));
}

function makeWeeds(world) {
  const geo = new THREE.PlaneGeometry(0.22, 1, 1, 5).translate(0, 0.5, 0);
  const uTime = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({ color: 0x4fa85a, roughness: 0.8, side: THREE.DoubleSide });
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = 'uniform float uTime;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      transformed.x *= 1.0 - uv.y * 0.8;
      transformed.z += sin(uTime * 1.2 + instanceMatrix[3].x + instanceMatrix[3].z + uv.y * 2.0) * uv.y * uv.y * 0.25;`);
  };
  const { x, z, radius } = world.lake, spots = [], dummy = new THREE.Object3D();
  for (let i = 0; i < 6000 && spots.length < 1200; i++) {
    const a = i * 2.39996, r = Math.sqrt((i + 0.5) / 6000) * radius;
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, h = world.heightAt(px, pz);
    if (h < -4 && Math.sin(px * 0.21) + Math.sin(pz * 0.17) > 0.2) spots.push([px, h, pz]);
  }
  const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
  spots.forEach(([px, h, pz], i) => {
    dummy.position.set(px, h - 0.05, pz);
    dummy.rotation.y = i * 1.7;
    dummy.scale.set(1, 0.5 + (i % 7) * 0.22, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
  });
  return { mesh, uTime };
}

function makeSpecks() {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  g.beginPath(); g.arc(16, 16, 12, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  const geo = new THREE.BufferGeometry();
  const a = Float32Array.from({ length: 1500 }, () => (Math.random() - 0.5) * 30);
  geo.setAttribute('position', new THREE.BufferAttribute(a, 3));
  const points = new THREE.Points(geo, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(c), color: 0xcdeef0, size: 0.06, transparent: true, opacity: 0.5, depthWrite: false }));
  points.frustumCulled = false;
  return points;
}

// Щели (два камня домиком) и ракушки на дне вокруг места появления
function makeToys(world, [sx, , sz]) {
  const root = new THREE.Group(), dens = [], shells = [];
  const stone = new THREE.MeshStandardMaterial({ color: 0x8a8676, roughness: 0.95, flatShading: true });
  const rock = new THREE.IcosahedronGeometry(1, 1);
  // створка гребешка: приплюснутый купол с рёбрами
  const shellGeo = new THREE.SphereGeometry(0.24, 18, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = shellGeo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.09 * Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 14);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * 0.45, p.getZ(i) * k * 0.85);
  }
  shellGeo.computeVertexNormals();
  const shellMats = [0xf2d3b8, 0xe89a86, 0xf4ead6].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.45, side: THREE.DoubleSide }));
  const spot = (i, from, step) => {
    const a = i * 2.39996, r = from + i * step;
    const x = sx + Math.cos(a) * r, z = sz + Math.sin(a) * r;
    return { x, z, h: world.heightAt(x, z) };
  };
  for (let i = 0; i < 16; i++) {
    const { x, z, h } = spot(i, 7, 2.3);
    if (h > world.waterLevel - 2) continue;
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(rock, stone);
      m.position.set(x + side * 1.05, world.heightAt(x + side * 1.05, z) + 0.35, z);
      m.rotation.set(i, side, side * 0.45);
      m.scale.set(0.65, 1.05, 0.9);
      root.add(m);
    }
    dens.push({ x, z: z - 0.1, yaw: 0 });
  }
  for (let i = 0; i < 24; i++) {
    const { x, z, h } = spot(i + 0.5, 3, 1.4);
    if (h > world.waterLevel - 1.5) continue;
    const m = new THREE.Mesh(shellGeo, shellMats[i % 3]);
    m.position.set(x, h + 0.04, z);
    m.rotation.y = i * 2.1;
    root.add(m);
    shells.push(m);
  }
  // геометрию и материалы держим здесь: ракушка в щупальцах в этот момент не в root
  const owned = [rock, shellGeo, stone, ...shellMats];
  return { root, dens, shells, owned };
}

export function makeWater(scene, world, start) {
  const root = new THREE.Group(), level = world.waterLevel;
  const surface = makeSurface(world.lake, level), caustics = makeCaustics(world), weeds = makeWeeds(world), specks = makeSpecks();
  const toys = makeToys(world, start);
  root.add(surface, caustics, weeds.mesh, specks, toys.root);
  scene.add(root);
  let t = 0;
  return {
    root: toys.root,
    dens: toys.dens,
    shells: toys.shells,
    update(dt, pos, under, day = 1, night = 0) {
      t += dt;
      surface.material.uniforms.uTime.value = caustics.material.uniforms.uTime.value = weeds.uTime.value = t;
      surface.material.uniforms.uDay.value = caustics.material.uniforms.uDay.value = day;
      // под водой поверхность идёт за зверем: у дальних рифов озёрного круга не хватает
      const at = under ? pos : world.lake;
      surface.position.set(at.x, level - 0.05, at.z);
      const p = specks.geometry.attributes.position, a = p.array;
      for (let i = 0; i < a.length; i++) {
        const c = pos.getComponent(i % 3);
        a[i] = c + ((((a[i] - c + 15) % 30) + 30) % 30) - 15;
      }
      p.needsUpdate = true;
      // ночью взвесь превращается в светящийся планктон
      const m = specks.material, glow = night > 0.5;
      m.color.setHex(glow ? 0x6fffd8 : 0xcdeef0);
      m.size = 0.06 + 0.07 * night;
      m.opacity = 0.5 + 0.4 * night;
      m.blending = glow ? THREE.AdditiveBlending : THREE.NormalBlending;
      specks.visible = under;
    },
    dispose() {
      scene.remove(root);
      root.traverse((o) => {
        o.geometry?.dispose();
        o.material?.map?.dispose();
        o.material?.dispose();
        if (o.isInstancedMesh) o.dispose();
      });
      toys.owned.forEach((o) => o.dispose());
    },
  };
}
