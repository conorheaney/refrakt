import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { POWERUPS } from '../powerups/powerUps';
import { lerp } from '../../engine/core/math';
import { POWERUP_KIND_COUNT, PowerUpKind } from '../types';
import type { World } from '../World';
import { createIconTexture } from '../powerups/iconTexture';

function glowSprite(texture: THREE.Texture, color: THREE.Color, scale: number): THREE.Sprite {
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: texture,
      color,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    }),
  );
  sprite.scale.setScalar(scale);
  return sprite;
}

export class DropsView {
  private readonly groups: THREE.Group[] = [];
  private readonly tiles: THREE.Mesh[] = [];
  private readonly icons: THREE.Sprite[] = [];
  private readonly halos: THREE.Sprite[] = [];
  private readonly materials: THREE.MeshPhysicalMaterial[] = [];
  private readonly iconMaterials: THREE.SpriteMaterial[] = [];
  private readonly haloColors: THREE.Color[] = [];

  constructor(scene: THREE.Scene, capacity: number, glowTexture: THREE.Texture) {
    for (let kind = 0; kind < POWERUP_KIND_COUNT; kind++) {
      const info = POWERUPS[kind as PowerUpKind];
      this.materials.push(
        new THREE.MeshPhysicalMaterial({
          color: 0x1c2330,
          roughness: 0.14,
          metalness: 0.3,
          clearcoat: 1,
          clearcoatRoughness: 0.05,
          emissive: info.color,
          emissiveIntensity: 0.12,
          envMapIntensity: 1.4,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
      this.iconMaterials.push(
        new THREE.SpriteMaterial({
          map: createIconTexture(kind as PowerUpKind, info.letter),
          transparent: true,
          depthTest: false,
          depthWrite: false,
        }),
      );
      this.haloColors.push(new THREE.Color(info.color).multiplyScalar(0.55));
    }
    const geo = new RoundedBoxGeometry(1.3, 1.15, 0.42, 3, 0.2);
    for (let i = 0; i < capacity; i++) {
      const group = new THREE.Group();
      // Draw the whole pickup after the arena, with halo, body and icon in that order.
      // Depth testing is disabled on each layer so bricks cannot cut through it.
      group.renderOrder = 10;
      const tile = new THREE.Mesh(geo, this.materials[0]);
      tile.renderOrder = 1;
      const icon = new THREE.Sprite(this.iconMaterials[0]);
      icon.scale.setScalar(0.92);
      icon.position.z = 0.3;
      icon.renderOrder = 2;
      const halo = glowSprite(glowTexture, new THREE.Color(), 2.6);
      halo.position.z = -0.3;
      halo.material.depthTest = false;
      group.add(halo, tile, icon);
      group.visible = false;
      this.groups.push(group);
      this.tiles.push(tile);
      this.icons.push(icon);
      this.halos.push(halo);
      scene.add(group);
    }
  }

  update(world: World, alpha: number): void {
    const drops = world.drops.items;
    for (let i = 0; i < drops.length; i++) {
      const drop = drops[i];
      const group = this.groups[i];
      group.visible = drop.active;
      if (!drop.active) continue;
      group.position.set(drop.x, lerp(drop.py, drop.y, alpha), 0.2);
      this.tiles[i].material = this.materials[drop.kind];
      this.tiles[i].rotation.y = Math.sin(world.time * 1.6 + i) * 0.35;
      this.icons[i].material = this.iconMaterials[drop.kind];
      // Steady halo with only a slow, faint breathe (was a ~1 Hz, +/-20% pulse).
      (this.halos[i].material as THREE.SpriteMaterial).color
        .copy(this.haloColors[drop.kind])
        .multiplyScalar(0.6 + Math.sin(world.time * 2 + i) * 0.05);
    }
  }
}
