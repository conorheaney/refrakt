import * as THREE from 'three';
import { uploadFirst } from '../../../engine/render/uploads';
import { clamp, lerp, smooth01, smoothstep } from '../../../engine/core/math';
import type { Tentacle, TentacleState } from './kraken';
import { suckerGeometry, type TentacleSkin } from './tentacleSkin';

/** Rings along a tentacle, and vertices round each. */
const SEG = 72;
const RAD = 20;
/** Round the skin: the cosine and sine of each of its vertices. */
const ROUND = Array.from({ length: RAD + 1 }, (_, k) => (k / RAD) * Math.PI * 2);
const COS = ROUND.map(Math.cos);
const SIN = ROUND.map(Math.sin);
/** Its length, and its radius at the root. */
const LENGTH = 9;
const ROOT = 0.72;
/** How much of its length stands above the floor when it is reared. */
const REARED = 0.86;
/** It comes up through the floor this far behind the middle of the lane, clear of the paddle's back. */
export const ROOT_Z = -2;
/** Suckers in each of its two rows. */
const SUCKERS = 34;

type Pose = Float32Array;
const pose = (): Pose => new Float32Array((SEG + 1) * 3);

/** Points along a smooth curve through `points` ([x, y, z], from the floor at its root), evenly spaced. */
function curve(points: readonly (readonly [number, number, number])[]): Pose {
  const out = pose();
  const path = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(...p)),
    false,
    'centripetal',
  );
  path.arcLengthDivisions = 400;
  path.getSpacedPoints(SEG).forEach((p, i) => p.toArray(out, i * 3));
  return out;
}

/** Down across the lane, having missed: flung forward along the floor, its tip still curling. */
const FLOORED = curve([
  [0, 0, ROOT_Z],
  [0, 1.1, ROOT_Z - 0.05],
  [0.05, 1.75, -1.35],
  [0.1, 1.2, -0.3],
  [0, 0.5, 0.8],
  [-0.15, 0.32, 2],
  [-0.05, 0.3, 3],
  [0.35, 0.45, 3.7],
  [0.7, 0.9, 3.9],
]);

/** Over the top on its way down, between reared and floored. */
const ARCHED = curve([
  [0, 0, ROOT_Z],
  [0, 2.6, ROOT_Z - 0.05],
  [0, 4.6, -1.2],
  [0, 5.3, 0.6],
  [0, 4.7, 2.4],
  [0, 3.4, 3.8],
  [0, 2.2, 4.6],
]);

/** Round the paddle: up behind it, over the top, and about one and a half turns, ending curled on its top. */
const COILED = curve(
  (() => {
    const points: [number, number, number][] = [
      [-0.75, 0, ROOT_Z],
      [-0.75, 1, ROOT_Z - 0.02],
    ];
    const turns = 1.55;
    const steps = 26;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = Math.PI * 0.8 - t * turns * Math.PI * 2;
      // Closer in as it thins; the paddle is a rounded slab, wider than it is tall.
      const loose = lerp(0.42, 0.14, t);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const square = (v: number) => Math.sign(v) * Math.abs(v) ** 0.72;
      points.push([lerp(-0.7, 0.95, t), Math.max(0.1, 0.55 + square(s) * (0.57 + loose)), square(c) * (1.15 + loose)]);
    }
    return points;
  })(),
);

/** The middle of the paddle it coils round, above the floor. */
const PADDLE_MID = 0.55;

/** What a held paddle is doing to its coils: how far it has strained (x), its roll, and how loose they are (0-1). */
export interface Hold {
  shift: number;
  roll: number;
  loose: number;
}

/** One tentacle: a smooth tapering body posed afresh each frame, its suckers set along its underside. */
export class TentacleMesh {
  readonly group = new THREE.Group();
  private readonly body: THREE.Mesh;
  private readonly suckers: THREE.InstancedMesh;
  private readonly material: THREE.MeshPhysicalMaterial;
  private readonly positions = new THREE.BufferAttribute(new Float32Array((SEG + 1) * (RAD + 1) * 3), 3);
  private readonly normals = new THREE.BufferAttribute(new Float32Array((SEG + 1) * (RAD + 1) * 3), 3);
  private readonly uvs = new THREE.BufferAttribute(new Float32Array((SEG + 1) * (RAD + 1) * 2), 2);
  /** The spine as drawn, the pose it is moving to, and the one it was in when its state last changed. */
  private readonly spine = pose();
  private readonly goal = pose();
  private readonly before = pose();
  /** How much of its length is above the floor, now and when its state last changed. */
  private out = 0;
  private outBefore = 0;
  private state: TentacleState = 'boil';
  private id = -1;
  private seed = 0;
  /** The bend it leans to, picked afresh for each. */
  private side = 1;
  private flash = 0;
  private squeeze = 0;
  /** The way the last wrench went, the coils whipping after it. */
  private way = 1;
  // Each ring's frame: sideways, and towards the underside; and its radius.
  private readonly across = pose();
  private readonly under = pose();
  private readonly radii = new Float32Array(SEG + 1);
  private readonly t = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly n = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();
  /** Where the suckers sit along it (0 root to 1 tip), closer together as they shrink. */
  private readonly spots: number[] = [];

  constructor(skin: TentacleSkin, suckerMaterial: THREE.Material) {
    this.material = new THREE.MeshPhysicalMaterial({
      map: skin.map,
      emissiveMap: skin.glow,
      bumpMap: skin.bump,
      bumpScale: 2.2,
      emissive: 0xffffff,
      roughness: 0.42,
      metalness: 0,
      clearcoat: 0.7,
      clearcoatRoughness: 0.28,
      envMapIntensity: 0.9,
    });
    const index: number[] = [];
    for (let s = 0; s < SEG; s++)
      for (let k = 0; k < RAD; k++) {
        const a = s * (RAD + 1) + k;
        const c = a + RAD + 1;
        index.push(a, c, a + 1, c, c + 1, a + 1);
      }
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(index);
    for (const [name, attribute] of [
      ['position', this.positions],
      ['normal', this.normals],
      ['uv', this.uvs],
    ] as const)
      geometry.setAttribute(name, attribute.setUsage(THREE.DynamicDrawUsage));
    this.body = new THREE.Mesh(geometry, this.material);
    this.body.frustumCulled = false;
    this.suckers = new THREE.InstancedMesh(suckerGeometry(), suckerMaterial, SUCKERS * 2);
    this.suckers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.suckers.frustumCulled = false;
    let at = 0.16;
    for (let i = 0; i < SUCKERS; i++) {
      this.spots.push(at);
      at += (0.83 / SUCKERS) * lerp(1.45, 0.55, i / SUCKERS);
    }
    this.group.add(this.body, this.suckers);
    this.group.visible = false;
  }

  tint(glow: THREE.Color): void {
    this.material.emissive.copy(glow);
  }

  /** Wrenched off the paddle. */
  flungOff(): void {
    this.flash = 1;
  }

  /** A ball came up against it: it shivers. */
  brushed(): void {
    this.flash = Math.max(this.flash, 0.4);
    this.squeeze = Math.max(this.squeeze, 0.6);
  }

  /** The paddle was wrenched against its coils. */
  wrenched(way: number): void {
    this.squeeze = 1;
    this.way = way;
    this.flash = Math.max(this.flash, 0.45);
  }

  /** The point `q` (0 root, 1 tip) of the way along what shows of it, in the scene. */
  point(q: number, into: THREE.Vector3): THREE.Vector3 {
    const f = clamp(q, 0, 1) * SEG;
    const i = Math.min(SEG - 1, Math.floor(f));
    const at = (k: number) => lerp(this.spine[i * 3 + k], this.spine[i * 3 + 3 + k], f - i);
    return into.set(at(0), at(1), at(2)).multiplyScalar(this.group.scale.x).add(this.group.position);
  }

  /**
   * `hold`: what the paddle it holds is doing; `glow`: how bright the world's kraken
   * is lit.
   */
  update(t: Tentacle, floor: number, hold: Hold, time: number, dt: number, size: number, glow: number): void {
    if (t.id !== this.id) {
      this.id = t.id;
      this.seed = Math.random() * 100;
      this.side = Math.random() < 0.5 ? -1 : 1;
      this.state = 'boil';
      this.out = this.outBefore = 0;
      this.flash = this.squeeze = 0;
    }
    if (t.state !== this.state) {
      this.state = t.state;
      this.before.set(this.spine);
      this.outBefore = this.out;
    }
    this.group.visible = t.active && t.state !== 'boil';
    if (!this.group.visible) return;
    this.flash = Math.max(0, this.flash - dt * 4);
    this.squeeze = Math.max(0, this.squeeze - dt * 4);
    const p = clamp(1 - t.left / t.length, 0, 1);
    this.group.position.set(t.x, floor, 0);
    this.group.scale.setScalar(size);
    this.pose(t.state, p, t.length - t.left, time, hold);
    this.rings(t.state, time);
    this.placeSuckers();
    // Its lights wake as it rears, flare as it is about to strike, and smoulder while it holds.
    const lit =
      t.state === 'rise'
        ? 0.6 + 0.4 * p
        : t.state === 'poise'
          ? 1 + 2 * p * p
          : t.state === 'slam'
            ? 3
            : t.state === 'grip'
              ? 1.5 + 0.6 * Math.sin(time * 14)
              : 1.2 * (1 - p);
    this.material.emissiveIntensity = lit * glow + this.flash * 5;
  }

  /** Works out the spine: where the state would have it, eased from where it was when the state began. */
  private pose(state: TentacleState, p: number, age: number, time: number, hold: Hold): void {
    let blend = 1;
    switch (state) {
      case 'rise': {
        // Bursts up past its height, and settles; wound tight, then opening.
        const u = p - 1;
        this.out = REARED * (1 + 2.4 * u * u * u + 1.4 * u * u);
        this.rear(time, lerp(4.6, 3, p), 0.42, 0.1 + 0.14 * p);
        break;
      }
      case 'poise':
        // Leans back and opens out over the lane.
        this.out = lerp(REARED, 0.95, p);
        this.rear(time, lerp(3, 1.5, smooth01(p)), lerp(0.42, 0.85, smooth01(p)), 0.24);
        break;
      case 'slam':
      case 'lie': {
        this.out = 1;
        this.goal.set(FLOORED);
        blend = state === 'slam' ? p * p : 1;
        // It bounces where it struck, the shock running out to its tip.
        if (state === 'lie')
          for (let i = 0; i <= SEG; i++) {
            const q = i / SEG;
            this.goal[i * 3 + 1] += 0.5 * q * Math.max(0, Math.sin((p * 1.5 - q * 0.4) * Math.PI)) * (1 - p);
            this.goal[i * 3] += 0.35 * q * Math.sin(q * 9 - p * 12);
          }
        break;
      }
      case 'grip':
        this.out = 1;
        this.goal.set(COILED);
        blend = smooth01(age / 0.15);
        // Its free end feels about.
        for (let i = 0; i <= SEG; i++) {
          const q = smoothstep(0.86, 1, i / SEG);
          this.goal[i * 3] += q * 0.3 * Math.sin(time * 5 + i * 0.2);
          this.goal[i * 3 + 1] += q * (0.35 + 0.2 * Math.sin(time * 6.3));
        }
        this.wrestle(time, hold);
        break;
      default: {
        // Down through the floor: drawn in, or snatched back, lashing.
        const hurt = state === 'recoil';
        this.out = Math.max(0.02, this.outBefore * (1 - (hurt ? p ** 1.5 : p * p)));
        this.rear(time * (hurt ? 3.2 : 1), hurt ? 4.4 : 3, 0.3, hurt ? 0.75 * (1 - p * 0.5) : 0.25);
        blend = smooth01(age / (hurt ? 0.12 : 0.34));
      }
    }
    // Coming down, it goes over in an arc rather than straight through itself.
    const over = state === 'slam' ? ARCHED : null;
    for (let i = 0; i < this.spine.length; i++) {
      const by = over ? lerp(over[i], this.goal[i], blend) : this.goal[i];
      this.spine[i] = lerp(over ? lerp(this.before[i], over[i], blend) : this.before[i], by, blend);
    }
  }

  /**
   * Its coils dragged about by the paddle they are round: they go and roll with it, a little late and slipping towards
   * the tip, while the root stays put and the length between is stretched taut the other way. They work loose as the
   * hold goes, and spring open for a moment at each wrench.
   */
  private wrestle(time: number, { shift, roll, loose }: Hold): void {
    const slack = 1 + 0.2 * loose + 0.16 * this.squeeze;
    for (let i = 0; i <= SEG; i++) {
      const q = i / SEG;
      const on = smoothstep(0.05, 0.24, q);
      const k = i * 3;
      const [x, y, z] = [this.goal[k], this.goal[k + 1], this.goal[k + 2]];
      // Whipping along it after each wrench, and the free end flailing harder as it loses its grip.
      const whip = this.squeeze * 0.28 * Math.sin(q * 16 - time * 26) * this.way;
      const flail = smoothstep(0.8, 1, q) * (0.25 + 0.6 * loose) * Math.sin(time * 13 + q * 6);
      const angle = roll * on;
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const up = (y - PADDLE_MID) * lerp(1, slack, on);
      const drag = shift * lerp(1, 0.86, q) * on;
      // The taut length behind bows away from the pull and heaves up.
      const bow = Math.sin(clamp(q / 0.3, 0, 1) * Math.PI);
      this.goal[k] = x * cos - up * sin + drag - shift * 0.35 * bow + (whip + flail * 0.5) * on;
      this.goal[k + 1] = Math.max(
        0.05 * on,
        PADDLE_MID + up * cos + x * sin + Math.abs(shift) * 0.4 * bow + flail * 0.4 * on,
      );
      this.goal[k + 2] = z * lerp(1, slack, on);
    }
  }

  /**
   * Standing up out of the floor: leaning `back`, its tip wound `curl` radians forward over the lane, and snaking from
   * side to side by `sway`.
   */
  private rear(time: number, curl: number, back: number, sway: number): void {
    const step = (LENGTH * this.out) / SEG;
    let [x, y, z] = [0, 0, ROOT_Z];
    for (let i = 0; i <= SEG; i++) {
      const q = i / SEG;
      this.goal[i * 3] = x;
      this.goal[i * 3 + 1] = y;
      this.goal[i * 3 + 2] = z;
      const tip = smoothstep(0.42, 1, q);
      const pitch = -back * Math.sin(q * Math.PI * 0.8) + curl * tip ** 1.7;
      const yaw =
        this.side * 0.3 * Math.sin(q * 5.2) + sway * 1.6 * Math.sqrt(q) * Math.sin(q * 5 - time * 4 + this.seed);
      x += Math.sin(yaw) * step;
      y += Math.cos(yaw) * Math.cos(pitch) * step;
      z += Math.cos(yaw) * Math.sin(pitch) * step;
    }
  }

  /** The skin round the spine. The underside (u = 0.25) faces the way it curls: the camera, or whatever it holds. */
  private rings(state: TentacleState, time: number): void {
    const spine = this.spine;
    const positions = this.positions.array;
    const normals = this.normals.array;
    const uvs = this.uvs.array;
    for (let s = 0; s <= SEG; s++) {
      const a = Math.max(0, s - 1) * 3;
      const c = Math.min(SEG, s + 1) * 3;
      const { t, b, n } = this;
      t.set(spine[c] - spine[a], spine[c + 1] - spine[a + 1], spine[c + 2] - spine[a + 2]);
      if (t.lengthSq() < 1e-10) t.set(0, 1, 0);
      t.normalize();
      b.set(1, 0, 0).addScaledVector(t, -t.x);
      if (b.lengthSq() < 1e-6) b.set(0, 0, -1);
      b.normalize();
      n.crossVectors(b, t);
      b.toArray(this.across, s * 3);
      n.toArray(this.under, s * 3);
      // Where this ring is along the whole of it: only the tip end shows while it is part way out.
      const along = 1 - this.out + (this.out * s) / SEG;
      let r = ROOT * (0.07 + 0.93 * (1 - along) ** (state === 'grip' ? 0.6 : 0.8));
      // Muscle working along it; tighter on the paddle at each wrench.
      r *= 1 + 0.035 * Math.sin(along * 34 - time * 6) + (state === 'grip' ? 0.05 * Math.sin(time * 9 + along * 8) : 0);
      r *= 1 + 0.16 * this.squeeze * Math.sin(along * Math.PI);
      this.radii[s] = r;
      const { x: bx, y: by, z: bz } = b;
      const { x: nx, y: ny, z: nz } = n;
      for (let k = 0; k <= RAD; k++) {
        const cos = COS[k];
        const sin = SIN[k];
        // A little flat underneath.
        const reach = r * (sin > 0 ? 1 - 0.16 * sin * sin : 1);
        const v = s * (RAD + 1) + k;
        const dx = bx * cos + nx * sin;
        const dy = by * cos + ny * sin;
        const dz = bz * cos + nz * sin;
        normals[v * 3] = dx;
        normals[v * 3 + 1] = dy;
        normals[v * 3 + 2] = dz;
        positions[v * 3] = spine[s * 3] + dx * reach;
        positions[v * 3 + 1] = spine[s * 3 + 1] + dy * reach;
        positions[v * 3 + 2] = spine[s * 3 + 2] + dz * reach;
        uvs[v * 2] = k / RAD;
        uvs[v * 2 + 1] = along;
      }
    }
    this.positions.needsUpdate = this.normals.needsUpdate = this.uvs.needsUpdate = true;
  }

  private placeSuckers(): void {
    const { spine, across, under, b, n, t } = this;
    const up = t.set(0, 1, 0);
    let count = 0;
    this.spots.forEach((spot, i) => {
      for (const row of [-1, 1]) {
        // The two rows are staggered.
        const along = spot + (row > 0 ? 0.42 * (0.83 / SUCKERS) : 0);
        const f = ((along - (1 - this.out)) / this.out) * SEG;
        if (f < 0.5 || f > SEG - 0.5) continue;
        const s = Math.floor(f);
        const u = f - s;
        const mix = (from: Float32Array, k: number) => lerp(from[s * 3 + k], from[s * 3 + 3 + k], u);
        b.set(mix(across, 0), mix(across, 1), mix(across, 2));
        n.set(mix(under, 0), mix(under, 1), mix(under, 2));
        const r = lerp(this.radii[s], this.radii[s + 1], u);
        const angle = 0.5 * row;
        // Out from the middle, to the side and towards the underside.
        n.multiplyScalar(Math.cos(angle)).addScaledVector(b, Math.sin(angle)).normalize();
        this.at.set(mix(spine, 0), mix(spine, 1), mix(spine, 2)).addScaledVector(n, r * 0.93);
        this.turn.setFromUnitVectors(up, n);
        const wide = r * 0.4 * (0.92 + 0.16 * Math.sin(i * 7.3 + row));
        this.scale.set(wide, wide * 0.8, wide);
        this.suckers.setMatrixAt(count++, this.matrix.compose(this.at, this.turn, this.scale));
      }
    });
    this.suckers.count = count;
    uploadFirst(this.suckers.instanceMatrix, count);
  }
}
