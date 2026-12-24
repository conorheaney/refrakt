import * as THREE from 'three';
import { LASER } from '../config';
import { lerp } from '../../engine/core/math';
import type { World } from '../World';
import { hdr } from '../../engine/render/hdr';

export class LasersView {
  private readonly meshes: THREE.Mesh[] = [];

  constructor(scene: THREE.Scene) {
    const geo = new THREE.BoxGeometry(0.1, LASER.halfLength * 2, 0.1);
    const mat = new THREE.MeshBasicMaterial({ color: hdr(0xff4a3a, 5) });
    for (let i = 0; i < LASER.capacity; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      this.meshes.push(mesh);
      scene.add(mesh);
    }
  }

  update(world: World, alpha: number): void {
    const lasers = world.lasers.items;
    for (let i = 0; i < lasers.length; i++) {
      const laser = lasers[i];
      const mesh = this.meshes[i];
      mesh.visible = laser.active;
      if (laser.active) mesh.position.set(laser.x, lerp(laser.py, laser.y, alpha), 0);
    }
  }
}
