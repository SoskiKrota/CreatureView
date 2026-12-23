import * as THREE from 'three';
import { createFirstPerson } from './first-person.js';

// Камеры (вперёд = +Z локально): не ниже рельефа, не в деревьях, ныряющие режимы — под водой
export const CAMERA_MODES = ['chase', 'close', 'eyes', 'orbit', 'cinema'];
const BLEND = 0.4; // переход между режимами, с

export function createCameraRig(camera, world, onNear) {
  const v = () => new THREE.Vector3();
  const offset = v(), desired = v(), target = v(), rel = v(), point = v(), probe = v();
  const rig = v(); // положение погони без учёта препятствий
  const focus = v(); // куда наводить резкость
  const fromOffset = v(), spot = v();
  const fromQuat = new THREE.Quaternion(), sphere = new THREE.Spherical();
  let zoom = 1; // доля пути от зверя до rig
  let shown = '', blend = 1, fromFov = 60;
  let lookYaw = 0, lookPitch = 0, orbitYaw = 0, orbitPitch = 1.3;
  let shotTime = 0, shotAge = 0, checkTime = 0;
  const firstPerson = createFirstPerson(camera, world);

  function aboveGround(p, def, state, clearance = def.camera.clearance ?? 1, depth = 0.3) {
    let floor = world.heightAt(p.x, p.z) + clearance;
    if (state.pos.y > world.waterLevel) floor = Math.max(floor, world.waterLevel + clearance * 0.5);
    p.y = Math.max(p.y, floor);
    // ныряющие режимы: пока существо под водой, камера тоже под водой
    if (def.camera.dive && state.pos.y <= world.waterLevel) p.y = Math.min(p.y, Math.max(floor, world.waterLevel - depth));
  }

  // Если p оказалась в дереве или камне, придвигает к зверю
  function unblock(p, state, pad) {
    if (world.blocked(p, pad)) p.lerpVectors(state.pos, p, world.freeFraction(state.pos, p, pad));
  }

  // Поворот вектора вокруг зверя: yaw вокруг вертикали, pitch по высоте
  function swing(vec, yaw, pitch) {
    if (!yaw && !pitch) return vec;
    sphere.setFromVector3(vec);
    sphere.theta += yaw;
    sphere.phi = THREE.MathUtils.clamp(sphere.phi + pitch, 0.15, Math.PI - 0.15);
    return vec.setFromSphericalCoords(sphere.radius, sphere.phi, sphere.theta);
  }

  function visible(from, to, pad) {
    for (let i = 1; i < 16; i++) {
      probe.lerpVectors(from, to, i / 16);
      if (probe.y < world.heightAt(probe.x, probe.z)) return false;
    }
    return world.freeFraction(from, to, pad) >= 1;
  }

  // Новая точка киносъёмки: впереди по ходу и сбоку, с прямой видимостью зверя
  function newShot(def, state, pad) {
    const { distance, height } = def.camera;
    offset.set(0, 0, 1).applyQuaternion(state.quat);
    const flat = Math.hypot(offset.x, offset.z) || 1;
    const fx = offset.x / flat, fz = offset.z / flat;
    shotTime = 5 + Math.random() * 2;
    shotAge = checkTime = 0;
    for (let i = 0; i < 12; i++) {
      const shrink = 1 - i * 0.06;
      const ahead = (distance * 2 + state.speed * 1.5) * shrink;
      const side = (Math.random() < 0.5 ? -1 : 1) * distance * (0.6 + Math.random()) * shrink;
      spot.set(state.pos.x + fx * ahead - fz * side, state.pos.y + height * (Math.random() * 1.5 - 0.3), state.pos.z + fz * ahead + fx * side);
      aboveGround(spot, def, state);
      if (!world.blocked(spot, pad) && visible(state.pos, spot, pad)) return;
    }
    spot.copy(state.pos).addScaledVector(offset, -distance);
    spot.y += height;
    aboveGround(spot, def, state);
    unblock(spot, state, pad);
  }

  // k = 1: поставить сразу (смена зверя). ctl: { mode, back, looking, mouseX, mouseY, zoom }
  function place(def, state, k, dt, radius, distanceScale, ctl) {
    const { distance, height, lookAhead = 2 } = def.camera;
    const { mode, back } = ctl;
    const reset = k >= 1;
    const pad = Math.min(0.4, radius * 0.8);
    const scale = distanceScale * ctl.zoom;
    const view = mode + (back && mode !== 'cinema' ? '-back' : '');

    if (reset) { blend = 1; lookYaw = lookPitch = 0; shown = ''; }
    if (view !== shown) {
      if (!reset) {
        blend = 0;
        fromOffset.subVectors(camera.position, state.pos);
        fromQuat.copy(camera.quaternion);
        fromFov = camera.userData.fov ?? camera.fov;
      }
      if (mode === 'orbit' && !shown.startsWith('orbit')) { // орбита начинается из-за спины
        offset.set(0, 0, 1).applyQuaternion(state.quat);
        orbitYaw = Math.atan2(-offset.x, -offset.z);
        orbitPitch = Math.acos(height / Math.hypot(distance, height));
      }
      if (mode === 'cinema') newShot(def, state, pad);
      shown = view;
    }

    if (mode === 'orbit') {
      orbitYaw -= ctl.mouseX * 0.004;
      orbitPitch = THREE.MathUtils.clamp(orbitPitch - ctl.mouseY * 0.004, 0.15, Math.PI - 0.3);
    }
    if (ctl.looking && mode !== 'orbit') {
      lookYaw -= ctl.mouseX * 0.004;
      lookPitch = THREE.MathUtils.clamp(lookPitch - ctl.mouseY * 0.004, -1.2, 1.2);
    } else {
      const fade = Math.exp(-dt * 10);
      lookYaw = Math.abs(lookYaw) > 1e-3 ? lookYaw * fade : 0;
      lookPitch = Math.abs(lookPitch) > 1e-3 ? lookPitch * fade : 0;
    }

    offset.set(0, 0, 1).applyQuaternion(state.quat);
    let fov = camera.fov;
    camera.userData.near ??= camera.near;
    let near = Math.min(camera.userData.near, Math.max(0.02, distance * 0.05));
    focus.copy(state.pos);
    // вид со стороны: не ближе near*3 к земле и препятствиям
    const gap = Math.max(pad, near * 3), low = Math.max(def.camera.clearance ?? 1, near * 3);

    if (mode === 'chase' || mode === 'close') {
      const close = mode === 'close';
      const reach = distance * scale * (close ? 0.5 : 1);
      desired.copy(state.pos).addScaledVector(offset, back ? reach : -reach);
      desired.y += height * scale * (close ? 0.6 : 1);
      if (close) desired.addScaledVector(rel.set(-1, 0, 0).applyQuaternion(state.quat), reach * (back ? -0.35 : 0.35));
      rig.lerp(desired, reset || blend === 0 ? 1 : k);
      aboveGround(rig, def, state);
      point.subVectors(rig, state.pos);
      swing(point, lookYaw, lookPitch).add(state.pos);
      aboveGround(point, def, state);

      const free = Math.max(world.freeFraction(state.pos, point, gap), 0.05);
      // придвигается быстро, отъезжает не спеша
      zoom = reset ? free : zoom + (free - zoom) * (1 - Math.exp(-dt * (free < zoom ? 10 : 2)));
      camera.position.lerpVectors(state.pos, point, zoom);
      if (world.blocked(camera.position, gap)) { // сглаживание не успело: не даём оказаться внутри
        zoom = free;
        camera.position.lerpVectors(state.pos, point, zoom);
      }
      aboveGround(camera.position, def, state, low);
      unblock(camera.position, state, gap);
      target.copy(offset).multiplyScalar((back ? -1 : 1) * lookAhead * (close ? 3 : 1));
      target.y += height * 0.25;
      swing(target, lookYaw, lookPitch).add(state.pos);
      camera.lookAt(target);
    } else if (mode === 'eyes') {
      const eyes = firstPerson.place(def, state, dt, fov, ctl, lookYaw, lookPitch, reset || blend === 0, (p, gap) => {
        unblock(p, state, gap);
        aboveGround(p, def, state, gap, 0.08);
        unblock(p, state, gap);
      }, focus);
      ({ fov, near } = eyes);
    } else if (mode === 'orbit') {
      const r = Math.hypot(distance, height) * scale;
      point.setFromSphericalCoords(r, orbitPitch, orbitYaw + (back ? Math.PI : 0)).add(state.pos);
      aboveGround(point, def, state);
      camera.position.copy(point);
      unblock(camera.position, state, pad);
      camera.lookAt(target.copy(state.pos).setY(state.pos.y + height * 0.25));
    } else {
      shotTime -= dt;
      shotAge += dt;
      checkTime -= dt;
      let lost = false;
      if (checkTime <= 0) {
        checkTime = 0.25;
        lost = shotAge > 0.7 && (spot.distanceTo(state.pos) > distance * 6 + state.speed * 1.5 || !visible(state.pos, spot, pad));
      }
      if (shotTime <= 0 || lost) newShot(def, state, pad);
      camera.position.copy(spot);
      aboveGround(camera.position, def, state);
      unblock(camera.position, state, pad);
      camera.lookAt(state.pos);
      // дальний зверь не должен превращаться в точку
      const span = 2 * THREE.MathUtils.radToDeg(Math.atan(distance * 0.6 / Math.max(camera.position.distanceTo(state.pos), 0.01)));
      fov = THREE.MathUtils.clamp(span, 22, fov);
    }

    if (blend < 1) {
      blend = Math.min(1, blend + dt / BLEND);
      const s = THREE.MathUtils.smootherstep(blend, 0, 1);
      point.copy(state.pos).add(fromOffset);
      camera.position.lerpVectors(point, camera.position, s);
      unblock(camera.position, state, pad);
      aboveGround(camera.position, def, state, mode === 'eyes' ? 0.02 : undefined, mode === 'eyes' ? 0.08 : 0.3);
      camera.quaternion.slerpQuaternions(fromQuat, camera.quaternion, s);
      fov = THREE.MathUtils.lerp(fromFov, fov, s);
    }

    // вызывается каждый кадр: скины и новые меши тоже получают отсечение
    if (mode === 'eyes') firstPerson.clip(state.object);
    else firstPerson.release();

    camera.userData.fov = fov;
    camera.fov = fov;
    const changed = camera.near !== near;
    camera.near = near;
    camera.updateProjectionMatrix();
    if (changed) onNear?.();
  }

  return { place, release: firstPerson.release, focus };
}

// Если точка появления внутри дерева или вплотную к нему, переносит на ближайшее свободное место
export function freeSpawn(world, pos, pad) {
  if (!world.blocked(pos, pad)) return;
  const above = pos.y - world.heightAt(pos.x, pos.z);
  const p = pos.clone();
  for (let r = 1; r <= 30; r++) {
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * Math.PI * 2;
      p.set(pos.x + Math.cos(a) * r, pos.y, pos.z + Math.sin(a) * r);
      const ground = world.heightAt(p.x, p.z);
      // над сушей держим высоту над землёй, под водой — глубину
      p.y = pos.y > world.waterLevel ? ground + above : Math.max(pos.y, ground + 1);
      if (!world.blocked(p, pad)) { pos.copy(p); return; }
    }
  }
}
