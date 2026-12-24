import * as THREE from 'three';
import { BackdropLights } from '../../../engine/render/BackdropLights';
import { CAMERA_HOME } from '../../CameraRig';
import { BubbleSprites } from '../../fx/BubbleSprites';

const CAPACITY = 420;
const POP = 0.18;

interface Bubble {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  age: number;
  life: number;
  seed: number;
}

/** Bubbles the kraken stirs up: thrown out hard, slowed by the water, then climbing, shivering, until they pop. */
export class KrakenBubbles {
  readonly points: THREE.Points;
  readonly items: Bubble[] = [];
  private readonly scale = { value: 600 };
  private readonly sprites: BubbleSprites;

  constructor() {
    const color = { value: new THREE.Color('#c4fff6') };
    this.sprites = new BubbleSprites(CAPACITY, { uScale: this.scale, uColor: color }, new BackdropLights());
    this.points = this.sprites.points;
    // Sized by the picture they are drawn into, whatever scale it is rendered at.
    const size = new THREE.Vector2();
    this.points.onBeforeRender = (renderer) => {
      const height = renderer.getRenderTarget()?.height ?? renderer.getDrawingBufferSize(size).y;
      this.scale.value = height / (2 * Math.tan((CAMERA_HOME.fov * Math.PI) / 360));
    };
  }

  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): void {
    if (this.items.length >= CAPACITY) return;
    this.items.push({ x, y, z, vx, vy, vz, size, life, age: 0, seed: Math.random() });
  }

  /** `count` thrown out from about (x, y, z), upwards within `spread` radians of straight up, at up to `speed`. */
  burst(x: number, y: number, z: number, count: number, speed: number, spread: number, biggest: number): void {
    for (let i = 0; i < count; i++) {
      const a = (Math.random() * 2 - 1) * spread;
      const s = speed * (0.25 + 0.75 * Math.random());
      const small = Math.random() ** 2.2;
      this.emit(
        x + (Math.random() - 0.5) * 0.9,
        y + Math.random() * 0.4,
        z + (Math.random() - 0.5) * 0.8,
        Math.sin(a) * s,
        Math.cos(a) * s,
        (Math.random() - 0.4) * s * 0.3,
        0.08 + small * (biggest - 0.08),
        0.5 + Math.random() * 1.1,
      );
    }
  }

  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const b = this.items[i];
      b.age += dt;
      if (b.age >= b.life + POP) {
        this.items[i] = this.items[this.items.length - 1];
        this.items.pop();
        continue;
      }
      if (b.age > b.life) continue;
      const drag = Math.min(1, dt * 3.4);
      b.vx -= b.vx * drag;
      b.vz -= b.vz * drag;
      b.vy += (1.2 + 3 * Math.sqrt(b.size) - b.vy) * drag;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.z += b.vz * dt;
    }
    this.items.forEach((b, i) => {
      const phase = b.seed * Math.PI * 2;
      const wobble = 0.16 * Math.exp(-b.age) * Math.sin(b.age * 17 + phase) + 0.08 * b.size;
      const size = b.size * Math.min(1, 0.4 + b.age * 5);
      const pop = b.age <= b.life ? 0 : Math.max(0.01, (b.age - b.life) / POP);
      const x = b.x + Math.sin(b.age * 6 + phase) * 0.16 * Math.min(1, b.age);
      this.sprites.set(i, { x, y: b.y, z: b.z }, size, wobble, Math.sin(phase + b.age * 3) * 0.5, pop, 0.95, b.seed);
    });
    this.sprites.commit(this.items.length);
  }
}
