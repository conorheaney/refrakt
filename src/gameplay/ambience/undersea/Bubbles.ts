import type * as THREE from 'three';
import type { BackdropLights } from '../../../engine/render/BackdropLights';
import type { PolygonBoundary } from '../../arena/boundary';
import { CAMERA_HOME } from '../../CameraRig';
import { BubbleSprites } from '../../fx/BubbleSprites';
import { between } from '../Ambience';

const MAX_BUBBLES = 220;
/** Diameters (world units): the fizz, the usual, and the odd big one. The ball's is 1, so none could pass for it. */
const FIZZ: readonly [number, number] = [0.09, 0.16];
const USUAL: readonly [number, number] = [0.2, 0.36];
const BIG: readonly [number, number] = [0.42, 0.68];
/** Most that pass in front of the play, and how big they may be: they must never hide the ball. */
const IN_FRONT = 0.18;
const FRONT_BIGGEST = 0.24;
/** How much a full current carries them (world units a second). */
const CARRIED = 7;
/** Seconds a bubble takes to pop. */
const POP = 0.22;
/** The ball sweeps them aside within this distance. */
const BRUSH = 1.7;

interface Bubble {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  /** Where on its way up it pops (y), and seconds since it did (-1: it has not). */
  top: number;
  popped: number;
  /** How hard it is wobbling: struck, or let go, it shivers, and settles. */
  shiver: number;
  readonly seed: number;
}

/** A place on the sea bed letting go of air for a while. */
interface Vent {
  x: number;
  y: number;
  z: number;
  left: number;
  next: number;
  rate: number;
}

/**
 * The undersea ambience's bubbles. Places on the sea bed let go of air for a while: a train of bubbles, a big one or
 * two among the fizz, and a few come up alone. Each climbs at its own speed (big ones faster), swaying in a spiral and
 * wobbling as it goes, swells as it nears the surface, and pops. A current sweeps them along, and the ball knocks them
 * aside and sets them shivering. One draw call.
 */
export class Bubbles {
  readonly points: THREE.Points;
  /** How many there are about, 0-1. */
  plenty = 1;
  readonly items: Bubble[] = [];
  private readonly vents: Vent[] = [];
  private untilVent = 0;
  private untilStray = 0;
  private readonly sprites: BubbleSprites;
  private readonly at = { x: 0, y: 0, z: 0 };

  constructor(uniforms: { uScale: { value: number }; uColor: { value: THREE.Color } }, light: BackdropLights) {
    this.sprites = new BubbleSprites(MAX_BUBBLES, uniforms, light);
    this.points = this.sprites.points;
  }

  clear(): void {
    this.items.length = 0;
    this.vents.length = 0;
    this.untilVent = this.untilStray = 0;
    this.sprites.commit(0);
  }

  /** Under way at once: the water as it would be after a while, rather than empty. */
  settle(boundary: PolygonBoundary): void {
    for (let t = 0; t < 12; t += 0.1) this.update(0.1, 0, 0, boundary, null);
  }

  /**
   * `flow`: the water's movement, -1 to 1; `surge`: how hard the sea is stirred up, 0-1, which brings more of them;
   * `ball`: the ball that brushes them aside, if one is in play.
   */
  update(
    dt: number,
    flow: number,
    surge: number,
    boundary: PolygonBoundary,
    ball: { x: number; y: number } | null,
  ): void {
    this.release(dt * this.plenty * (1 + 1.6 * surge), dt, boundary);
    for (let i = this.items.length - 1; i >= 0; i--) {
      const b = this.items[i];
      this.move(b, dt, flow, surge, ball);
      const side = Math.abs(b.x) > 24;
      if (b.popped >= POP || side) {
        this.items[i] = this.items[this.items.length - 1];
        this.items.pop();
      }
    }
    this.items.forEach((b, i) => this.draw(b, i));
    this.sprites.commit(this.items.length);
  }

  /** New vents, what they let go of, and strays; `share` is `dt` by how many are wanted. */
  private release(share: number, dt: number, boundary: PolygonBoundary): void {
    const { bounds } = boundary;
    this.untilVent -= share;
    if (this.untilVent <= 0) {
      this.untilVent = between(0.9, 2.4);
      const x = between(bounds.left + 2, bounds.right - 2);
      this.vents.push({ ...this.bed(x, bounds.bottom), left: between(1.2, 3.2), next: 0, rate: between(0.07, 0.16) });
    }
    for (let i = this.vents.length - 1; i >= 0; i--) {
      const v = this.vents[i];
      v.left -= dt;
      v.next -= dt;
      if (v.next <= 0) {
        // In gulps: a few close together, then a breath.
        v.next = v.rate * (Math.random() < 0.18 ? 4 : between(0.4, 1.2));
        const kind = Math.random();
        const size = kind < 0.52 ? FIZZ : kind < 0.93 ? USUAL : BIG;
        this.add(v.x + between(-0.14, 0.14), v.y, v.z + between(-0.1, 0.1), between(...size), bounds.top);
      }
      if (v.left <= 0) this.vents.splice(i, 1);
    }
    this.untilStray -= share;
    if (this.untilStray <= 0) {
      this.untilStray = between(0.2, 0.6);
      const from = this.bed(between(bounds.left + 1, bounds.right - 1), bounds.bottom);
      this.add(from.x, from.y, from.z, between(...(Math.random() < 0.6 ? FIZZ : USUAL)), bounds.top);
    }
  }

  /** A place on the sea bed that shows at `x` along the play's depth: mostly behind the play, a few in front. */
  private bed(x: number, bottom: number): { x: number; y: number; z: number } {
    const front = Math.random() < IN_FRONT;
    const z = front ? between(1, 2.2) : between(-6.5, -1.2);
    // The painted floor climbs the picture as it goes back.
    const y = front ? bottom : bottom + 0.6 + between(0.2, 0.62) * -z;
    return { ...seenAt(x, y, z), z };
  }

  private add(x: number, y: number, z: number, size: number, top: number): void {
    if (this.items.length >= MAX_BUBBLES) return;
    // Below the arch, whose shoulders come down at the sides.
    const pops = top - 1 - Math.random() * 3 - 5.5 * Math.min(1, Math.abs(x) / 17) ** 3;
    this.items.push({
      x,
      y,
      z,
      vx: 0,
      vy: 0.4,
      size: z > 0 ? Math.min(size, FRONT_BIGGEST) : size,
      age: 0,
      top: seenAt(0, pops, z).y,
      popped: -1,
      shiver: 1,
      seed: Math.random(),
    });
  }

  private move(b: Bubble, dt: number, flow: number, surge: number, ball: { x: number; y: number } | null): void {
    b.age += dt;
    if (b.popped >= 0) {
      b.popped += dt;
      return;
    }
    // Bigger ones climb faster; all are quickly up to speed, and lag a little behind the water.
    const climb = (0.9 + 2.6 * Math.sqrt(b.size)) * (0.9 + 0.2 * b.seed) * (1 + 0.35 * surge);
    b.vy += (climb - b.vy) * Math.min(1, dt * 2.5);
    b.vx += (flow * CARRIED - b.vx) * Math.min(1, dt * 2);
    if (ball && Math.abs(b.z) < 4) {
      const dx = b.x - ball.x;
      const dy = b.y - ball.y;
      const d = Math.hypot(dx, dy);
      if (d < BRUSH) {
        const push = ((1 - d / BRUSH) * 55 * dt) / Math.max(d, 0.15);
        b.vx += dx * push;
        b.vy += dy * push;
        b.shiver = 1;
      }
    }
    b.shiver = Math.max(0, b.shiver - dt * 0.7);
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    if (b.y >= b.top) b.popped = 0;
  }

  private draw(b: Bubble, i: number): void {
    const phase = b.seed * Math.PI * 2;
    // It winds upwards in a spiral, the wider the bigger it is, once clear of the bed.
    const turn = b.age * (3.2 + 2 * b.seed) + phase;
    const wide = (0.05 + 0.42 * b.size) * Math.min(1, b.age * 0.8);
    this.at.x = b.x + Math.sin(turn) * wide;
    this.at.y = b.y;
    this.at.z = b.z + Math.cos(turn) * wide * 0.6;
    // It swells out of the bed, and on as the water above grows less.
    const size = b.size * Math.min(1, 0.35 + b.age * 3) * (1 + 0.035 * Math.min(8, b.age));
    // Big ones are flattened by the water and never quite still.
    const loose = Math.min(1, b.size / 0.5);
    const wobble = 0.1 * loose + (0.07 * loose + 0.17 * b.shiver) * Math.sin(b.age * (15 - 8 * loose) + phase);
    const pop = b.popped < 0 ? 0 : Math.max(0.01, b.popped / POP);
    const depth = b.z > 0 ? 0.7 : 1 - 0.4 * Math.min(1, -b.z / 7);
    this.sprites.set(
      i,
      this.at,
      size,
      wobble,
      Math.cos(turn) * 0.4 * loose,
      pop,
      depth * Math.min(1, b.age * 4),
      b.seed,
    );
  }
}

/** The point at depth `z` that shows where (x, y) at the play's depth does. */
function seenAt(x: number, y: number, z: number): { x: number; y: number } {
  const k = (CAMERA_HOME.z - z) / CAMERA_HOME.z;
  return { x: x * k, y: CAMERA_HOME.y + (y - CAMERA_HOME.y) * k };
}
