import * as THREE from 'three';
import { uploadFirst } from '../../engine/render/uploads';
import { easeOutCubic } from '../../engine/core/math';

/** Rays sit in front of the bricks (like the shockwave rings) so the light washes over the board. */
const RAY_Z = 0.62;

/**
 * A beam of light as a texture: brightest at its root and fading to nothing at the tip, with a hot white core
 * inside a softer coloured sheath, so a thin quad reads as a shaft of light rather than a stripe.
 */
function createBeamTexture(): THREE.DataTexture {
  const w = 128;
  const h = 32;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const across = (y / (h - 1)) * 2 - 1;
    const core = Math.exp(-((across * 7) ** 2));
    const sheath = Math.exp(-((across * 2.4) ** 2));
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1);
      const along = Math.min(1, u / 0.05) * Math.pow(1 - u, 1.4);
      const v = Math.min(1, along * (0.55 * sheath + core));
      const k = (y * w + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = Math.round(v * 255);
      data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** How one ray looks and lasts (LightRays.add). */
export interface RayLook {
  readonly length: number;
  readonly width: number;
  readonly color: THREE.Color;
  /** Seconds it lasts. */
  readonly life: number;
  /** How fast it turns, radians a second. */
  readonly spin?: number;
  /** Seconds before it sets out. */
  readonly delay?: number;
}

/** What every LightRays draws with: a unit beam pivoting at its root, and its additive material. Made once. */
let beam: { readonly geometry: THREE.PlaneGeometry; readonly material: THREE.MeshBasicMaterial } | null = null;
function sharedBeam(): NonNullable<typeof beam> {
  if (beam) return beam;
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.translate(0.5, 0, 0); // pivot at the beam's root
  const material = new THREE.MeshBasicMaterial({
    map: createBeamTexture(),
    color: 0xffffff,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    // Additive with no depth write: one pass looks the same as three.js's back-then-front pair, and a pair
    // re-derives the program on every draw (review 005 P2).
    forceSinglePass: true,
    toneMapped: false,
  });
  return (beam = { geometry, material });
}

interface Ray {
  x: number;
  y: number;
  angle: number;
  spin: number;
  length: number;
  width: number;
  color: THREE.Color;
  age: number;
  life: number;
  delay: number;
  /** When it was added (a running count), so the oldest can make way when every slot is taken. */
  born: number;
}

/**
 * Beams of additive light, each shooting out from a point and dimming (Refrakt's spectra, the combo's gold), drawn
 * as one instanced mesh.
 */
export class LightRays {
  /**
   * A fixed pool, made once: the first `count` are in flight, in no particular order (they are drawn additively, so
   * order never shows). A finished one swaps places with the last in flight.
   */
  private readonly rays: Ray[];
  private count = 0;
  private born = 0;
  private readonly mesh: THREE.InstancedMesh;
  private readonly colors: THREE.InstancedBufferAttribute;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly zAxis = new THREE.Vector3(0, 0, 1);

  /**
   * @param capacity rays in flight at once (past it the oldest makes way)
   * @param extra    beams `draw` can add on top of them each frame
   */
  constructor(
    scene: THREE.Scene,
    private readonly capacity: number,
    extra = 0,
  ) {
    this.rays = Array.from({ length: capacity }, () => ({
      x: 0,
      y: 0,
      angle: 0,
      spin: 0,
      length: 0,
      width: 0,
      color: new THREE.Color(),
      age: 0,
      life: 0,
      delay: 0,
      born: 0,
    }));
    const { geometry, material } = sharedBeam();
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity + extra);
    this.colors = new THREE.InstancedBufferAttribute(new Float32Array((capacity + extra) * 3), 3);
    this.mesh.instanceColor = this.colors;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.mesh.count = 0;
    // Hidden while empty: an idle pool is not drawn at all (`draw` shows it).
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** Sends out a ray from (x, y). */
  add(x: number, y: number, angle: number, look: RayLook): void {
    let r: Ray;
    if (this.count < this.capacity) r = this.rays[this.count++];
    else {
      // Every slot taken: the oldest ray makes way.
      r = this.rays[0];
      for (const other of this.rays) if (other.born < r.born) r = other;
    }
    r.x = x;
    r.y = y;
    r.angle = angle;
    r.spin = look.spin ?? 0;
    r.length = look.length;
    r.width = look.width;
    r.color.copy(look.color);
    r.age = 0;
    r.life = look.life;
    r.delay = look.delay ?? 0;
    r.born = this.born++;
  }

  /** Moves the rays on and draws them; `draw` can then add this frame's own beams. */
  update(dt: number): void {
    this.mesh.count = 0;
    this.mesh.visible = false;
    // Backwards, so the ray swapped into a finished one's place has already been updated this frame.
    for (let i = this.count - 1; i >= 0; i--) {
      const r = this.rays[i];
      if (r.delay > 0) {
        r.delay -= dt;
        continue;
      }
      r.age += dt;
      if (r.age >= r.life) {
        const last = --this.count;
        this.rays[i] = this.rays[last];
        this.rays[last] = r;
        continue;
      }
      r.angle += r.spin * dt;
      const k = r.age / r.life;
      const grow = easeOutCubic(Math.min(1, k / 0.22)); // shoots out fast...
      const fade = k < 0.35 ? 1 : 1 - (k - 0.35) / 0.65; // ...then dims
      this.draw(r.x, r.y, r.angle, r.length * grow, r.width * (1 - 0.4 * k), r.color, fade * fade);
    }
  }

  /** One beam, for this frame only. */
  draw(
    x: number,
    y: number,
    angle: number,
    length: number,
    width: number,
    color: THREE.Color,
    gain: number,
    z = RAY_Z,
  ): void {
    const i = this.mesh.count++;
    this.mesh.visible = true;
    this.p.set(x, y, z);
    this.q.setFromAxisAngle(this.zAxis, angle);
    this.s.set(Math.max(0.001, length), Math.max(0.001, width), 1);
    this.m.compose(this.p, this.q, this.s);
    this.mesh.setMatrixAt(i, this.m);
    this.colors.setXYZ(i, color.r * gain, color.g * gain, color.b * gain);
    // Only the beams drawn so far this frame (review 004 P5).
    uploadFirst(this.mesh.instanceMatrix, i + 1);
    uploadFirst(this.colors, i + 1);
  }

  /** Drops every ray in flight. */
  clear(): void {
    this.count = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }
}
