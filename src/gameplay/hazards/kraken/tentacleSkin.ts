import * as THREE from 'three';
import { Random } from '../../../engine/core/Random';
import { clamp, lerp, smoothstep } from '../../../engine/core/math';

const W = 256;
const H = 1024;

/** The painted skin: its colour, the lights in it, and its relief. */
export interface TentacleSkin {
  readonly map: THREE.CanvasTexture;
  readonly glow: THREE.CanvasTexture;
  readonly bump: THREE.CanvasTexture;
}

/** Smooth noise that repeats every `cols` across and `rows` along; returns 0-1. */
function tiled(rng: Random, cols: number, rows: number): (u: number, v: number) => number {
  const grid = Float32Array.from({ length: cols * rows }, () => rng.next());
  return (u, v) => {
    const x = u * cols;
    const y = v * rows;
    const [i, j] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [smoothstep(0, 1, x - i), smoothstep(0, 1, y - j)];
    const at = (a: number, b: number) => grid[((b + rows) % rows) * cols + ((a + cols) % cols)];
    return lerp(lerp(at(i, j), at(i + 1, j), fx), lerp(at(i, j + 1), at(i + 1, j + 1), fx), fy);
  };
}

/**
 * Tentacle skin: u runs round it (0.25 is the underside, 0.75 the back), v from root to tip. A dark mottled back with
 * paler freckles, wrinkled across, thinning over the flanks to a pale underside; and along each flank a row of lights,
 * bright-hearted and ringed, uneven as living things are.
 */
export function createTentacleSkin(skinColor: string, bellyColor: string): TentacleSkin {
  const rng = new Random(71);
  const layer = () => {
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    return { canvas, ctx, img: ctx.createImageData(W, H) };
  };
  const [colour, glow, bump] = [layer(), layer(), layer()];
  // Painted as seen (sRGB), so the colours chosen are the colours shown.
  const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [skin, belly] = [channels(skinColor), channels(bellyColor)];
  const broad = tiled(rng, 4, 14);
  const blotch = tiled(rng, 10, 40);
  const fine = tiled(rng, 40, 150);
  const grain = tiled(rng, 90, 340);
  // The lights: two uneven rows on each flank, shrinking to the tip.
  const lights: { u: number; v: number; r: number; power: number }[] = [];
  for (const flank of [0.055, 0.445]) {
    for (let v = 0.03; v < 0.97; v += lerp(0.034, 0.02, v) * rng.range(0.75, 1.3))
      lights.push({ u: flank + rng.range(-0.03, 0.03), v, r: rng.range(0.55, 1), power: rng.range(0.6, 1) });
    for (let v = 0.05; v < 0.95; v += 0.03 * rng.range(0.5, 1.6))
      lights.push({
        u: flank + (flank > 0.2 ? 1 : -1) * rng.range(0.09, 0.2),
        v,
        r: rng.range(0.18, 0.4),
        power: rng.range(0.3, 0.7),
      });
  }
  for (let py = 0; py < H; py++) {
    const v = (py + 0.5) / H;
    const near = lights.filter((l) => Math.abs(l.v - v) < 0.02);
    for (let px = 0; px < W; px++) {
      const u = (px + 0.5) / W;
      // 1 along the middle of the underside, -1 along the back.
      const under = Math.cos(2 * Math.PI * (u - 0.25));
      const mottle = broad(u, v) * 0.5 + blotch(u, v) * 0.5;
      const freckle = smoothstep(0.62, 0.8, blotch(1 - u, v) * 0.6 + fine(u, v) * 0.4);
      const pale = smoothstep(0.5, 0.86, under + (mottle - 0.5) * 0.5);
      const wrinkle = Math.sin((v * 150 + (broad(u, v) - 0.5) * 9) * Math.PI) * 0.5 + 0.5;
      const relief = 0.45 * wrinkle * (1 - pale * 0.6) + 0.35 * fine(u, v) + 0.2 * grain(u, v) + 0.35 * freckle;
      const shade = lerp(0.5, 1.4, mottle) * lerp(0.82, 1.1, relief) * (1 - 0.35 * smoothstep(0.2, -1, under));
      const light = clamp((1 - pale) * freckle * 0.45, 0, 1);
      let lit = 0;
      let halo = 0;
      for (const l of near) {
        let du = Math.abs(u - l.u);
        du = Math.min(du, Math.abs(1 - du));
        // The skin is far longer than it is round: even spots need the same measure both ways.
        const d = Math.hypot(du * 3.2, (l.v - v) * 11) / (0.19 * l.r);
        lit = Math.max(lit, l.power * (smoothstep(1, 0.35, d) * 0.75 + smoothstep(0.35, 0, d) * 0.4));
        halo = Math.max(halo, smoothstep(1.9, 1, d) * smoothstep(0.8, 1.05, d));
      }
      const o = (py * W + px) * 4;
      for (let c = 0; c < 3; c++) {
        const back = skin[c] * shade + (255 - skin[c]) * light * 0.35;
        const face = belly[c] * lerp(0.72, 1.08, mottle * 0.5 + relief * 0.5);
        colour.img.data[o + c] = clamp(lerp(back, face, pale) * (1 - 0.6 * halo), 0, 255);
        glow.img.data[o + c] = clamp(lit * 255, 0, 255);
        bump.img.data[o + c] = clamp((relief * 0.6 + lit * 0.4) * 255, 0, 255);
      }
      colour.img.data[o + 3] = glow.img.data[o + 3] = bump.img.data[o + 3] = 255;
    }
  }
  const finish = (l: ReturnType<typeof layer>, srgb: boolean): THREE.CanvasTexture => {
    l.ctx.putImageData(l.img, 0, 0);
    const texture = new THREE.CanvasTexture(l.canvas);
    if (srgb) texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    // v runs up the canvas as painted, not flipped.
    texture.flipY = false;
    texture.anisotropy = 4;
    return texture;
  };
  return { map: finish(colour, true), glow: finish(glow, true), bump: finish(bump, false) };
}

/** A sucker, opening along +y, one unit in radius: a fleshy rim round a dark cup. */
export function suckerGeometry(): THREE.BufferGeometry {
  const profile = [
    [0, 0.02],
    [0.22, 0.03],
    [0.42, 0.12],
    [0.55, 0.3],
    [0.68, 0.46],
    [0.82, 0.5],
    [0.95, 0.4],
    [1, 0.2],
    [0.94, -0.05],
    [0.86, -0.3],
  ]
    // From the rim's foot inwards, so its faces look out.
    .map(([r, y]) => new THREE.Vector2(r, y))
    .reverse();
  const geometry = new THREE.LatheGeometry(profile, 18);
  const position = geometry.attributes.position;
  const colour = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const r = Math.hypot(position.getX(i), position.getZ(i));
    const rim = smoothstep(0.3, 0.75, r);
    colour.set([lerp(0.12, 1, rim), lerp(0.02, 0.92, rim), lerp(0.1, 0.94, rim)], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  return geometry;
}

/** The suckers' colour beside an underside of `bellyColor`: paler, so they stand out from it. */
export function suckerColor(bellyColor: string): THREE.Color {
  return new THREE.Color(bellyColor).lerp(new THREE.Color(0xffe6ee), 0.72);
}
