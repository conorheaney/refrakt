import { okRadius, RADIUS_RULE } from '../placement';

/**
 * Scarab nests (gameplay/hazards/scarabs/scarabs.ts). Each nest is a spawn point with the path its scarabs walk in
 * along. Each swarm (see grind below) the nests stir (sand trickles and antennae peek out), then let out a small
 * swarm that walks in and crawls along the floor after the paddle. From a random distance
 * (`hopReach` / `flyReach` short of the paddle's nearer end) it crouches and hops, or opens its wing cases and
 * flies, at where the paddle will be, give or take `aimScatter`; a flyer keeps re-aiming as it goes, but only
 * at `flySteer`, so a quick paddle can dodge it. One that misses lands, recovers, turns round and tries again.
 * One that lands on the paddle clings where it came down, and its weight tips the paddle down on that side:
 * `fullLean` worth of summed cling offsets (-1 left end .. 1 right end) gives a full lean, which turns every
 * bounce up to `PADDLE.leanKick` radians towards the low end (as off a sloping mirror). With riders on both ends the
 * paddle see-saws between them (`teeter*`). The only way to get one off is to return the ball off it: a
 * paddle bounce crushes a clinging scarab only if the ball comes down within `crushReach` of it; nothing else
 * kills one. On the floor they never let the paddle run into them: brought within `startle` of it, one springs
 * up onto it, or with no room on it scuttles off (`flee*`) or leaps over it; while it is full the rest wait
 * `holdOff` away. The ball coming within `scareReach` of where a stirring nest shows
 * scares the swarm back for `scared` seconds. Pairs are [first level of the world,
 * tenth level]. Timers only run while the ball is in play.
 */
export const SCARAB = {
  /**
   * Scarabs come in swarms: the nests stir for `grind` seconds, then the swarm comes out (with dust, the
   * stone gate grinds open over the stir and the dust pours as they come). When the world cues them on its
   * ambience's pulses, each pulse starts one (gameplay/hazards/HazardTriggers.ts); otherwise they keep their own timer: seconds
   * between swarms, first level to tenth (between waitMin and waitMax), with `firstDelay` more before a level's first.
   */
  firstDelay: 3,
  waitMin: [14, 9],
  waitMax: [22, 14],
  grind: 1,
  /** Scarabs per swarm (shared between the nests), first level to tenth. */
  swarm: [2, 4],
  /** Seconds between scarabs leaving the crack. */
  stagger: 0.6,
  /** Seconds to scramble out of the crack down to the floor. */
  emerge: 0.35,
  /** Crawl speed along the floor, world units per second. */
  speed: [3.4, 4.6],
  /** Body half-length, for reaching the paddle. */
  radius: 0.9,
  /** Most that cling to the paddle at once, one on its front half and one on its back (two in a row on it
   *  would overlap); the rest wait nearby for a place to come free. */
  maxClinging: 2,
  /** Most scarabs out of their nests at once (clinging ones included). */
  maxActive: 6,
  /**
   * Any rider see-saws the paddle end to end: how far it rocks either way (1 = a full lean; past 1 it holds
   * fully over for a moment at each end), from a world's first level to its tenth...
   */
  teeterSwing: [1.1, 1.6],
  /** ...offset towards the end with more riders: this much when they are all on one side (2 v 1 gives a third). */
  teeterBias: 0.4,
  /** ...rocks per second with one rider, first level to tenth... */
  teeterHz: [0.8, 1.4],
  /** ...and how much quicker for each rider beyond the first. */
  teeterHzPerRider: 0.2,
  /** How quickly the paddle follows its lean, per second: brisk enough to keep up with the quickest rocking. */
  leanRate: 24,
  /** How far a scarab landing on the paddle shoves it on the way it was going (units, first level to tenth).
   *  Like a snake bite's (see BITE), it overrides the player's control while it plays out, so it shows even
   *  when the paddle is following a finger or the mouse. */
  landShove: [2.6, 4.2],
  /** Floor kept between scarabs' bodies, so a swarm queues up rather than piling into one spot. */
  crowdGap: 0.35,
  /** How quickly scarabs on the floor too close together ease apart, per second. */
  spreadRate: 10,
  /** Riders scuttle up and down the paddle: speed along it (units per second, first level to tenth)... */
  scuttleSpeed: [2.4, 3.6],
  /** ...pausing this long (seconds) between runs... */
  scuttlePause: [0.15, 0.7],
  /** ...and how quickly one that landed near an end (or is left there when the paddle shrinks) scrambles in. */
  scuttleRush: 8,
  /** Floor between a scarab's body and the paddle at which, on the floor, it reacts to the paddle coming at it. */
  startle: 0.7,
  /** A startled spring onto the paddle: upward speed, and the most it allows for the paddle's motion (units). */
  startleLift: 13,
  startleLead: 2.5,
  /** With no room on the paddle: scuttling out of its way (speed, seconds), or a leap over it (seconds in the air). */
  fleeSpeed: 12,
  fleeTime: 0.45,
  leapOverTime: 0.8,
  /**
   * How far off the paddle the next in line wait while it is full: the nearest on each side. The rest run
   * off and fly away.
   */
  holdOff: 1.6,
  /**
   * Those not next in line for a full paddle fly off into the scene (over awayLeave seconds) and swirl about
   * out there without pause: each loops round a horizontal circle swirlRadius across, swirlRate radians a
   * second, so it swings side to side and in and out of the distance (between the swirlDepth near and far,
   * 0 at the play to 1 as far off as it goes), bobbing swirlBob up and down. The circle's centre drifts
   * (swirlDrift per second) between spots up to awaySpread either side of the middle and awayHeight above the
   * paddle's top, picked every awayRetarget seconds. When a place comes free, one comes back for it (out of
   * the distance over awayReturn seconds, facing the camera as it comes, at up to awaySpeed, steering at
   * awaySteer per second) and swoops down onto the paddle.
   */
  awaySpread: 6,
  awayHeight: [3, 5.5],
  awayRetarget: [1, 2.2],
  awaySpeed: 5,
  swirlRadius: 3.5,
  swirlRate: [0.9, 1.3],
  swirlDepth: [0.35, 1],
  swirlBob: 0.8,
  swirlDrift: 0.6,
  awaySteer: 4,
  awayLeave: 1.3,
  awayReturn: 0.9,
  /** Ball centre within this distance of a scarab flying off or coming back (still near the play, not out in
   *  the distance) swats it out of the air (it tumbles to the floor). */
  swatReach: 1.1,
  /** Take-off distance from the paddle's nearer end (floor between it and the scarab's body), hop and flight. */
  hopReach: [0.8, 3],
  flyReach: [3.5, 8],
  /** Chance each attempt is a flight rather than a hop. */
  flyChance: [0.35, 0.55],
  /** Seconds winding up: a crouch to hop; opening the wing cases and unfolding the wings to fly. */
  hopCrouch: 0.18,
  flyCrouch: 0.42,
  /** A hop: gravity, horizontal speed and the shortest time in the air (enough to clear the paddle's top). */
  hopGravity: 34,
  hopSpeed: 7,
  hopMinTime: 0.45,
  /** A flight: horizontal speed, shortest time, extra height at the top of the arc, and how far below the
   *  paddle's top it aims to come down (so it settles onto it rather than skimming over). */
  flySpeed: 4.6,
  flyMinTime: 0.95,
  flyArc: [2, 3.2],
  flySink: 0.3,
  /** How quickly a flyer can re-aim at the moving paddle, units per second. */
  flySteer: 2.4,
  /** Gravity on a flyer that missed and is dropping to the floor (its wings still slow it). */
  flyFall: 14,
  /** Share of the paddle's motion during the leap a scarab allows for when it aims. */
  aimLead: 0.5,
  /** How far either side of the paddle's centre it may come down, units: wider than the paddle misses. */
  aimScatter: [2.6, 2],
  /** Seconds picking itself up after landing on the floor from a miss (a flyer folding its wings away). */
  hopLand: 0.3,
  flyLand: 0.5,
  /** Seconds before it tries again. */
  regroup: [0.4, 1],
  /** How close to a clinging scarab's middle a returned ball must land to crush it: its half-length plus the
   *  ball, so the ball has to come down on it. */
  crushReach: 1.4,
  /** Seconds a crushed scarab lies squashed on the paddle before it is gone. */
  crushed: 0.3,
  /** Ball centre within this distance of where a stirring nest shows (its warning) scares the swarm back. */
  scareReach: 2.5,
  scared: [10, 6],
  /** Wait before trying again when another nest is busy or too many scarabs are out. */
  retry: [0.8, 1.6],
} as const;

/**
 * A scarab nest (gameplay/hazards/scarabs/scarabs.ts): a spawn point at (x, y), off centre (its side of centre
 * sets which way the swarm sets off), with an optional path its scarabs walk in along; where that reaches the
 * floor is the edge of the open floor its swarm lands within.
 */
export interface ScarabNestDef {
  readonly kind: 'scarabs';
  /** The entry point: where each scarab appears. */
  readonly x: number;
  readonly y: number;
  /**
   * Optional walk in: the points after the entry point that each scarab follows in order as it comes out
   * (over the scenery, round a pillar). The last is where it reaches the floor (its height is taken as the
   * floor's), and from there it hunts the paddle as usual. Without one it scrambles straight down to the floor.
   */
  readonly path?: readonly ScarabPoint[];
  /** How much the walk in's corners are rounded off (engine/core/paths.ts); 0 or absent: straight lines. */
  readonly radius?: number;
}

export interface ScarabPoint {
  readonly x: number;
  readonly y: number;
}

/** Most points in a scarab nest's path. */
export const SCARAB_PATH_POINTS = 16;
/** Checks a scarab nest from a world file. */
export function validateScarabNest(h: Record<string, unknown>, where: string): ScarabNestDef {
  const num = (v: unknown, min: number, max: number, what: string): number => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max)
      throw new Error(`${where}: invalid ${what}.`);
    return v;
  };
  const x = num(h.x, -25, 25, 'x');
  const y = num(h.y, -12, 12, 'y');
  if (x === 0) throw new Error(`${where}: a scarab nest must be left or right of centre.`);
  const def: { kind: 'scarabs'; x: number; y: number; path?: ScarabPoint[]; radius?: number } = {
    kind: 'scarabs',
    x,
    y,
  };
  if (h.path !== undefined) {
    if (!Array.isArray(h.path) || h.path.length < 1 || h.path.length > SCARAB_PATH_POINTS)
      throw new Error(`${where}: a scarab path must be 1-${SCARAB_PATH_POINTS} points.`);
    def.path = h.path.map((p: unknown, k) => {
      if (!p || typeof p !== 'object' || Array.isArray(p))
        throw new Error(`${where}: path point ${k + 1} needs x and y.`);
      const q = p as Record<string, unknown>;
      return { x: num(q.x, -25, 25, `path point ${k + 1} x`), y: num(q.y, -12, 14, `path point ${k + 1} y`) };
    });
  }
  if (h.radius !== undefined) {
    if (!okRadius(h.radius)) throw new Error(`${where}: ${RADIUS_RULE}`);
    if (h.radius) def.radius = h.radius as number;
  }
  return def;
}
