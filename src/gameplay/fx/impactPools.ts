import * as THREE from 'three';
import { clamp, easeOutCubic } from '../../engine/core/math';

/** Pooled expanding rings for explosions and pickups. */
export class ShockwavePool {
  private readonly meshes: THREE.Mesh[] = [];
  private readonly materials: THREE.MeshBasicMaterial[] = [];
  private readonly age: number[] = [];
  private readonly duration: number[] = [];
  private readonly radius: number[] = [];
  private readonly colors: THREE.Color[] = [];
  private cursor = 0;

  constructor(scene: THREE.Scene, capacity: number) {
    const geo = new THREE.RingGeometry(0.9, 1, 64);
    for (let i = 0; i < capacity; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        // Additive: one pass looks the same as a back-then-front pair, which re-derives the program per draw.
        forceSinglePass: true,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.position.z = 0.6;
      this.meshes.push(mesh);
      this.materials.push(mat);
      this.age.push(0);
      this.duration.push(0);
      this.radius.push(1);
      this.colors.push(new THREE.Color());
      scene.add(mesh);
    }
  }

  spawn(x: number, y: number, color: THREE.Color, radius: number, duration: number): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.meshes.length;
    this.meshes[i].position.x = x;
    this.meshes[i].position.y = y;
    this.meshes[i].visible = true;
    this.age[i] = 0;
    this.duration[i] = duration;
    this.radius[i] = radius;
    this.colors[i].copy(color);
  }

  update(dt: number): void {
    for (let i = 0; i < this.meshes.length; i++) {
      const mesh = this.meshes[i];
      if (!mesh.visible) continue;
      this.age[i] += dt;
      const t = this.age[i] / this.duration[i];
      if (t >= 1) {
        mesh.visible = false;
        continue;
      }
      mesh.scale.setScalar(0.2 + easeOutCubic(t) * this.radius[i]);
      this.materials[i].color.copy(this.colors[i]).multiplyScalar((1 - t) * (1 - t) * 0.45);
    }
  }
}

/** Pooled soft glow sprites: a faint warm bloom at the point of an impact. */
export class ImpactFlashPool {
  private readonly sprites: THREE.Sprite[] = [];
  private readonly materials: THREE.SpriteMaterial[] = [];
  private readonly age: number[] = [];
  private readonly life: number[] = [];
  private readonly size: number[] = [];
  private readonly gain: number[] = [];
  private cursor = 0;

  constructor(scene: THREE.Scene, texture: THREE.Texture, capacity: number) {
    for (let i = 0; i < capacity; i++) {
      const mat = new THREE.SpriteMaterial({
        map: texture,
        color: 0xffffff,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      sprite.renderOrder = 4;
      this.sprites.push(sprite);
      this.materials.push(mat);
      this.age.push(0);
      this.life.push(1);
      this.size.push(1);
      this.gain.push(1);
      scene.add(sprite);
    }
  }

  spawn(x: number, y: number, size: number, life = 0.32, gain = 2.2): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.sprites.length;
    const s = this.sprites[i];
    // Behind the ball (depth-tested), so impact glows never cover it.
    s.position.set(x, y, -0.6);
    s.visible = true;
    this.materials[i].rotation = Math.random() * Math.PI;
    this.age[i] = 0;
    this.life[i] = life;
    this.size[i] = size;
    this.gain[i] = gain;
  }

  update(dt: number): void {
    for (let i = 0; i < this.sprites.length; i++) {
      const s = this.sprites[i];
      if (!s.visible) continue;
      this.age[i] += dt;
      const t = this.age[i] / this.life[i];
      if (t >= 1) {
        s.visible = false;
        continue;
      }
      // Soft swell and smooth fade (no instant full-brightness pop).
      const grow = clamp(t / 0.3, 0, 1);
      s.scale.setScalar(this.size[i] * (0.6 + 0.4 * easeOutCubic(grow)));
      const fade = Math.sin(Math.PI * Math.min(1, t * 1.6 + 0.08)) * (1 - t);
      this.materials[i].color.setRGB(1, 0.92, 0.8).multiplyScalar(this.gain[i] * Math.max(0, fade));
    }
  }
}
