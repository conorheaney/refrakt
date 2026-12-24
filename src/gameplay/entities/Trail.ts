import * as THREE from 'three';

const TRAIL_POINTS = 40;
const TRAIL_HISTORY = 96;
/** Short, faint trail: enough to show direction without a glittering streak. */
const TRAIL_LENGTH = 2.2;

/** Per-ball ribbon trail fed from a short history of rendered positions. */
export class Trail {
  readonly mesh: THREE.Mesh;
  private readonly hx = new Float32Array(TRAIL_HISTORY);
  private readonly hy = new Float32Array(TRAIL_HISTORY);
  private head = 0;
  private size = 0;
  private readonly position: THREE.BufferAttribute;
  private readonly trail: THREE.BufferAttribute;

  constructor(material: THREE.ShaderMaterial) {
    const geo = new THREE.BufferGeometry();
    this.position = new THREE.BufferAttribute(new Float32Array(TRAIL_POINTS * 2 * 3), 3);
    this.position.setUsage(THREE.DynamicDrawUsage);
    this.trail = new THREE.BufferAttribute(new Float32Array(TRAIL_POINTS * 2 * 2), 2);
    this.trail.setUsage(THREE.DynamicDrawUsage);
    const index: number[] = [];
    for (let i = 0; i < TRAIL_POINTS - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    geo.setIndex(index);
    geo.setAttribute('position', this.position);
    geo.setAttribute('aTrail', this.trail);
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
  }

  reset(): void {
    this.size = 0;
  }

  push(x: number, y: number): void {
    if (this.size > 0) {
      const last = (this.head + TRAIL_HISTORY - 1) % TRAIL_HISTORY;
      const dx = x - this.hx[last];
      const dy = y - this.hy[last];
      const d2 = dx * dx + dy * dy;
      if (d2 > 9)
        this.size = 0; // teleported (respawn / split): start over
      else if (d2 < 0.0004) return;
    }
    this.hx[this.head] = x;
    this.hy[this.head] = y;
    this.head = (this.head + 1) % TRAIL_HISTORY;
    this.size = Math.min(TRAIL_HISTORY, this.size + 1);
  }

  private dirX = 0;
  private dirY = -1;

  /** Writes one cross-section of the ribbon at slot n (a method rather than a per-frame closure: no garbage). */
  private writePoint(n: number, cx: number, cy: number, t: number, width: number): void {
    const pos = this.position.array as Float32Array;
    const tr = this.trail.array as Float32Array;
    const w = width * (1 - t * 0.75);
    const nx = -this.dirY * w;
    const ny = this.dirX * w;
    const o = n * 6;
    pos[o] = cx + nx;
    pos[o + 1] = cy + ny;
    pos[o + 2] = -0.05;
    pos[o + 3] = cx - nx;
    pos[o + 4] = cy - ny;
    pos[o + 5] = -0.05;
    const k = n * 4;
    tr[k] = t;
    tr[k + 1] = 1;
    tr[k + 2] = t;
    tr[k + 3] = -1;
  }

  /** Rebuilds the ribbon from the head (current position) backwards, clipped to TRAIL_LENGTH. */
  build(x: number, y: number, width: number): void {
    const pos = this.position.array as Float32Array;
    const tr = this.trail.array as Float32Array;
    let px = x;
    let py = y;
    let dist = 0;
    let n = 0;
    this.dirX = 0;
    this.dirY = -1;
    for (let i = 1; i <= this.size; i++) {
      const idx = (this.head - i + TRAIL_HISTORY * 2) % TRAIL_HISTORY;
      const seg = Math.hypot(px - this.hx[idx], py - this.hy[idx]);
      if (seg > 1e-4) {
        this.dirX = (px - this.hx[idx]) / seg;
        this.dirY = (py - this.hy[idx]) / seg;
        break;
      }
    }
    this.writePoint(n++, px, py, 0, width);
    for (let i = 1; i <= this.size && n < TRAIL_POINTS; i++) {
      const idx = (this.head - i + TRAIL_HISTORY * 2) % TRAIL_HISTORY;
      const qx = this.hx[idx];
      const qy = this.hy[idx];
      const seg = Math.hypot(qx - px, qy - py);
      if (seg < 1e-5) continue;
      this.dirX = (px - qx) / seg;
      this.dirY = (py - qy) / seg;
      if (dist + seg >= TRAIL_LENGTH) {
        const f = (TRAIL_LENGTH - dist) / seg;
        this.writePoint(n++, px + (qx - px) * f, py + (qy - py) * f, 1, width);
        dist = TRAIL_LENGTH;
        break;
      }
      dist += seg;
      this.writePoint(n++, qx, qy, dist / TRAIL_LENGTH, width);
      px = qx;
      py = qy;
    }
    // Collapse unused vertices onto the tail.
    const lastO = (n - 1) * 6;
    for (let j = n; j < TRAIL_POINTS; j++) {
      const o = j * 6;
      for (let c = 0; c < 6; c++) pos[o + c] = pos[lastO + c];
      const k = j * 4;
      tr[k] = 1;
      tr[k + 1] = 1;
      tr[k + 2] = 1;
      tr[k + 3] = -1;
    }
    this.position.needsUpdate = true;
    this.trail.needsUpdate = true;
    this.mesh.visible = n > 1;
  }
}
