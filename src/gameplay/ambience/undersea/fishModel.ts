import * as THREE from 'three';

/**
 * The fish's shape: one smooth body lofted along its length, with a forked tail, back and belly fins and a pair of
 * side fins. It faces +x, from its nose at x = 1 to the tips of its tail at x = -1; y is up and z its sides.
 *
 * Beside position and normal each vertex says what it is part of (`aPart`): x, 0 on the body and 1 on a fin; y, how far
 * out along the fin (0 at its root, 1 at its edge); z, for the side fins, which side (-1 or 1), else 0.
 */

/** The body's outline: distance from the nose (0) to the root of the tail (1), half its height and half its width. */
const OUTLINE: readonly (readonly [number, number, number])[] = [
  [0, 0.004, 0.004],
  [0.035, 0.066, 0.045],
  [0.12, 0.147, 0.088],
  [0.27, 0.222, 0.122],
  [0.45, 0.232, 0.122],
  [0.65, 0.168, 0.086],
  [0.85, 0.076, 0.038],
  [1, 0.048, 0.016],
];
/** Where the tail begins. */
const TAIL_X = -0.58;
const RINGS = 30;
const SIDES = 18;

export function fishGeometry(): THREE.BufferGeometry {
  const position: number[] = [];
  const part: number[] = [];
  const index: number[] = [];

  const curve = new THREE.CatmullRomCurve3(OUTLINE.map(([t, h, w]) => new THREE.Vector3(t, h, w)));
  for (let i = 0; i <= RINGS; i++) {
    const at = curve.getPoint(i / RINGS);
    for (let j = 0; j <= SIDES; j++) {
      const a = (j / SIDES) * Math.PI * 2;
      // The belly hangs a little fuller than the back.
      const y = Math.cos(a) * at.y * (Math.cos(a) < 0 ? 1.1 : 1);
      position.push(1 + at.x * (TAIL_X - 1), y, Math.sin(a) * at.z);
      part.push(0, 0, 0);
    }
  }
  const row = SIDES + 1;
  for (let i = 0; i < RINGS; i++)
    for (let j = 0; j < SIDES; j++) {
      const a = i * row + j;
      index.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }

  type P = readonly [number, number, number];
  /** A fin: a sheet from its root line to its edge line, both given from 0 to 1 along it. */
  const fin = (root: (u: number) => P, edge: (u: number) => P, side = 0, along = 10, out = 4): void => {
    const first = position.length / 3;
    for (let i = 0; i <= along; i++) {
      const [r, e] = [root(i / along), edge(i / along)];
      for (let k = 0; k <= out; k++) {
        const v = k / out;
        position.push(r[0] + (e[0] - r[0]) * v, r[1] + (e[1] - r[1]) * v, r[2] + (e[2] - r[2]) * v);
        part.push(1, v, side);
      }
    }
    for (let i = 0; i < along; i++)
      for (let k = 0; k < out; k++) {
        const a = first + i * (out + 1) + k;
        index.push(a, a + 1, a + out + 1, a + 1, a + out + 2, a + out + 1);
      }
  };
  const arch = (u: number) => Math.sin(Math.PI * u);
  // The tail: two swept lobes with a deep fork between them.
  fin(
    (u) => [TAIL_X + 0.03, (u - 0.5) * 0.09, 0],
    (u) => {
      const s = u * 2 - 1;
      return [-0.78 - 0.22 * Math.abs(s) ** 1.5, 0.36 * s, 0];
    },
    0,
    16,
    5,
  );
  // Along the back, tallest at the front and swept backwards; and a smaller one under the belly.
  fin(
    (u) => [0.34 - 0.66 * u, 0.205 - 0.11 * u * u, 0],
    (u) => [0.22 - 0.68 * u, 0.21 - 0.11 * u * u + 0.17 * arch(u ** 0.6) * (1 - 0.45 * u), 0],
  );
  fin(
    (u) => [-0.1 - 0.34 * u, -0.17 + 0.085 * u, 0],
    (u) => [-0.2 - 0.34 * u, -0.17 + 0.085 * u - 0.13 * arch(u ** 0.6) * (1 - 0.4 * u), 0],
  );
  for (const side of [-1, 1])
    fin(
      (u) => [0.42 - 0.03 * u, -0.04 - 0.07 * u, side * 0.112],
      (u) => [0.2 - 0.1 * arch(u), -0.06 - 0.16 * u, side * (0.17 + 0.08 * arch(u))],
      side,
      6,
      4,
    );

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // The seam under each ring's first and last vertex: one normal, so no line shows along the back.
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i <= RINGS; i++) {
    const [a, b] = [i * row, i * row + SIDES];
    const n = new THREE.Vector3(normal.getX(a) + normal.getX(b), normal.getY(a) + normal.getY(b), 0).normalize();
    normal.setXYZ(a, n.x, n.y, 0);
    normal.setXYZ(b, n.x, n.y, 0);
  }
  return geometry;
}
