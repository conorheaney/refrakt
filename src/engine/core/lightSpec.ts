/** The kinds of light a rig holds: point lights (fall off with distance) and directional ones (sunlight). */
export type LightKind = 'point' | 'directional';

/**
 * One light, as data: what a rig's slot (engine/render/LightRig.ts) is set to when it is claimed. Plain values, so
 * the same shape can be saved in a file or edited (colours as `#rrggbb` or a hex number). Headless.
 */
export interface LightSpec {
  readonly kind: LightKind;
  readonly color: string | number;
  /** Its brightness when claimed (an owner that animates it, such as a flickering torch, sets it each frame). */
  readonly intensity: number;
  readonly position: readonly [number, number, number];
  /** Directional lights: the point they shine towards (default the origin). */
  readonly target?: readonly [number, number, number];
  /** Point lights: how far they reach (0: no limit) and how fast they fade over it (2: physically). */
  readonly distance?: number;
  readonly decay?: number;
}

/** How many lights of each kind a rig holds. */
export type LightBudget = Readonly<Record<LightKind, number>>;
