import * as THREE from 'three';

/** The kinds of light a rig holds: point lights (fall off with distance) and directional ones (sunlight). */
export type LightKind = 'point' | 'directional';

/**
 * One light, as data: what a rig's slot is set to when it is claimed. Plain values, so the same shape can be
 * saved in a file or edited (colours as `#rrggbb` or a hex number).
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

type Slot<K extends LightKind> = K extends 'point' ? THREE.PointLight : THREE.DirectionalLight;
export type RigLight = THREE.PointLight | THREE.DirectionalLight;

/**
 * A fixed set of lights, made once and kept in the scene for good, that every owner (the scene's own lighting, the
 * ball's glow, an ambience's torches or lightning) claims from and gives back. Every lit material is compiled for
 * the number of lights of each kind in the scene, so that number never changes as worlds and ambiences come and go:
 * a slot no one has claimed sits dark (intensity 0). The budget is the one place the cost of lighting is decided.
 *
 * `hideFree` (`?debugLights`): free slots are switched off rather than left dark, to measure what they cost. That
 * recompiles every material when a slot is claimed or given back, so owners do it only between levels.
 */
export class LightRig {
  private readonly free: { [K in LightKind]: Slot<K>[] } = { point: [], directional: [] };
  private readonly claimed = new Set<RigLight>();

  constructor(
    scene: THREE.Scene,
    readonly budget: LightBudget,
    private readonly hideFree = false,
  ) {
    for (let i = 0; i < budget.point; i++) this.free.point.push(this.dark(new THREE.PointLight()));
    for (let i = 0; i < budget.directional; i++) {
      const light = this.dark(new THREE.DirectionalLight());
      scene.add(light.target);
      this.free.directional.push(light);
    }
    for (const light of [...this.free.point, ...this.free.directional]) scene.add(light);
  }

  /** How many slots of `kind` are free. */
  available(kind: LightKind): number {
    return this.free[kind].length;
  }

  /** Takes a free slot of the spec's kind and sets it to the spec. A rig with none free is a bug: the budget is short. */
  claim<K extends LightKind>(spec: LightSpec & { readonly kind: K }): Slot<K> {
    const light = this.free[spec.kind].pop() as Slot<K> | undefined;
    if (!light) throw new Error(`No ${spec.kind} light free: the light budget (${this.budget[spec.kind]}) is short.`);
    light.color.set(spec.color);
    light.intensity = spec.intensity;
    light.position.set(...spec.position);
    if (light instanceof THREE.PointLight) {
      light.distance = spec.distance ?? 0;
      light.decay = spec.decay ?? 2;
    } else light.target.position.set(...(spec.target ?? [0, 0, 0]));
    light.visible = true;
    this.claimed.add(light);
    return light;
  }

  /** Gives a claimed slot back, dark. */
  release(light: RigLight): void {
    if (!this.claimed.delete(light)) return;
    this.dark(light);
    if (light instanceof THREE.PointLight) this.free.point.push(light);
    else this.free.directional.push(light);
  }

  private dark<L extends RigLight>(light: L): L {
    light.intensity = 0;
    light.visible = !this.hideFree;
    return light;
  }
}

/**
 * A light an owner borrows from a rig while it needs it (an ambience, while it is the level's): made from its spec
 * up front, it holds a slot only between `lend` and `takeBack`. Its brightness can be set at any time; while it holds
 * no slot that changes nothing.
 */
export class LightLoan {
  private slot: RigLight | null = null;

  constructor(readonly spec: LightSpec) {}

  get lit(): boolean {
    return this.slot !== null;
  }

  get intensity(): number {
    return this.slot?.intensity ?? 0;
  }

  set intensity(value: number) {
    if (this.slot) this.slot.intensity = value;
  }

  /** Claims its slot (if it holds none). */
  lend(rig: LightRig): void {
    this.slot ??= rig.claim(this.spec);
  }

  /** Gives its slot back (if it holds one). */
  takeBack(rig: LightRig): void {
    if (!this.slot) return;
    rig.release(this.slot);
    this.slot = null;
  }
}
