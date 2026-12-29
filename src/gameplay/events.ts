import type { Brick, DamageCause, LossCause, PowerUpKind } from './types';
import type { AmbienceKind } from './ambience/ambiences';
import type { ClearBonus, LevelTally } from './scoring';

/** Everything the simulation announces. Views, audio and flow control subscribe; the sim never calls them. */
export interface GameEvents {
  levelLoaded: { index: number; name: string };
  ballLaunched: { x: number; y: number };
  ballWall: { x: number; y: number; nx: number; ny: number };
  ballPaddle: { x: number; y: number; offset: number; caught: boolean };
  ballLost: { x: number; remaining: number };
  ballsSplit: { x: number; y: number };
  brickHit: { brick: Brick; x: number; y: number; nx: number; ny: number };
  brickDestroyed: { brick: Brick; cause: DamageCause; points: number };
  brickSpawned: { brick: Brick };
  explosion: { x: number; y: number };
  /** A Refrakt ball shattered a brick; its light splashes onto the neighbours. (x, y) is the brick, (dirX, dirY) the ball's travel as it hit. */
  refraktBurst: { x: number; y: number; dirX: number; dirY: number };
  /** A Prism brick broke and the ball turned to Refrakt light; (x, y) is the brick. */
  refraktStarted: { x: number; y: number };
  /** Refrakt ran out (`cut` when a lost life or a level change ended it early, with no send-off). */
  refraktEnded: { cut: boolean };
  /** Damage alone preserved existing combo pips on a paddle return at x. */
  comboHeld: { x: number };
  /**
   * COMBO.start bricks broken in a row: the combo started, its clock running; it will pay `multiplier` times its
   * bricks' points. (x, y) is the brick that started it.
   */
  comboStarted: { multiplier: number; x: number; y: number };
  /**
   * A brick broken during the combo: the `bricks`-th it has broken, adding `points` to what the combo will pay;
   * (x, y) is the brick.
   */
  comboHit: { bricks: number; points: number; x: number; y: number };
  /** The running combo's clock has `left` whole seconds left (COMBO.countdown down to 1). */
  comboCountdown: { left: number };
  /** The combo's clock ran out (or the level was cleared): it paid `bonus`: COMBO.bonus, plus `multiplier` times its `bricks`' points. */
  comboCompleted: { bonus: number; multiplier: number; bricks: number };
  /** The last ball went at x (out, or as the time ran out), forfeiting the entire pending combo payout. */
  comboEnded: { lost: number; bricks: number; x: number };
  powerUpCollected: { kind: PowerUpKind; x: number; y: number };
  /** A timed power ran out; x is the paddle's position. */
  powerUpExpired: { kind: PowerUpKind; x: number };
  /** A timed power is about to run out: `left` whole seconds remain (POWER_WARN down to 1); x is the paddle's position. */
  powerUpWarning: { kind: PowerUpKind; left: number; x: number };
  /** The barrier saved a ball at x; `left`: the seconds it has left after it (0: that was its last). */
  shieldHit: { x: number; left: number };
  /**
   * A life was lost to `cause`; `lives` are left. `missedCombo`: the payout of the combo that went with it (comboEnded's `lost`),
   * 0 if none was running.
   */
  lifeLost: { cause: LossCause; lives: number; missedCombo: number };
  /** After a life was lost, a new ball appeared on the paddle at (x, y). */
  ballRespawned: { x: number; y: number };
  /** The level's time ran out with a ball at (x, y), about to be taken: lifeLost follows. */
  timeUp: { x: number; y: number };
  gameOver: { score: number };
  /**
   * Every brick is gone. `bonus` is the clear bonus, made of `parts` (gameplay/scoring.ts); `time` is the game
   * seconds the level took.
   */
  levelCleared: { index: number; bonus: number; parts: ClearBonus; time: number; tally: LevelTally };
  /**
   * The world's ambience cycle (gameplay/ambience/AmbienceClock.ts): its warning (the foghorn; the action follows in
   * `warning` seconds), its action (a fog bank rolling in; the exit follows in `action` seconds) and its exit (the
   * bank thinning away).
   */
  warningPulse: { kind: AmbienceKind; warning: number };
  actionPulse: { kind: AmbienceKind; action: number };
  exitPulse: { kind: AmbienceKind };
  /** A wall snake starts its warning; (x, y) is its den; `volume` is the world's snake volume (1: as mixed). */
  snakeWarn: { x: number; y: number; volume: number };
  snakeStrike: { x: number; y: number; volume: number };
  /** A snake bit the paddle; (x, y) is the head. */
  paddleBitten: { x: number; y: number; volume: number };
  /** An icicle starts to crack before it drops; (x, y) is where it hangs from the ceiling. */
  icicleWarn: { x: number; y: number };
  icicleFall: { x: number; y: number };
  /** The ball knocked a hanging icicle off the ceiling; (x, y) is where it hung. */
  icicleKnocked: { x: number; y: number };
  /** An icicle broke: hit by the ball (`byBall`) or smashed on the floor. (x, y) is its middle or tip. */
  icicleShatter: { x: number; y: number; byBall: boolean };
  /** A falling icicle landed on the paddle and froze it; (x, y) is the tip. */
  paddleStruck: { x: number; y: number };
  /** A scarab nest stirs before its swarm; (x, y) is the foot of its cover's inner edge. */
  scarabWarn: { x: number; y: number };
  /** One scarab sets off from its nest; (x, y) is the nest. */
  scarabEmerge: { x: number; y: number };
  /** A scarab climbed onto the paddle; (x, y) is where it clings. */
  scarabCling: { x: number; y: number };
  /** A clinging scarab was thrown off (by a hard swing or a ball bounce). */
  scarabCrushed: { x: number; y: number };
  /** A scarab takes off for the paddle: a hop, or a flight (`time`: seconds it plans to be in the air). */
  scarabLeap: { x: number; y: number; fly: boolean; time: number };
  /** A scarab that missed the paddle lands on the floor. */
  scarabLand: { x: number; y: number; fly: boolean };
  /** A scarab in the air knocks against the paddle and drops away. */
  scarabBump: { x: number; y: number };
  /** A scarab off in the scene while the paddle is full heads somewhere new, or starts back ('time': seconds
   *  of flying; 'depth': 0 at the play to 1 far off, for how loud it is). */
  scarabBuzz: { x: number; y: number; time: number; depth: number };
  /** A ball swatted a flying scarab out of the air. */
  scarabSwatted: { x: number; y: number };
  /** The ball struck a stirring nest's cover and scared the swarm back; (x, y) is where the ball was. */
  scarabScared: { x: number; y: number };
  /**
   * A will-o'-the-wisp starts to materialise at (x, y) (gameplay/hazards/wisps/wisps.ts); `wave` on the first of
   * each wave. `volume` is the world's wisp volume (1: as mixed).
   */
  wispArrive: { x: number; y: number; wave: boolean; volume: number };
  /** A wisp's field took hold of a ball, at the start of a pass; (x, y) is the wisp. */
  wispPull: { x: number; y: number; volume: number };
  /** A wisp's time is up and it dissolves into motes. */
  wispDissolve: { x: number; y: number; volume: number };
  /**
   * A wormhole (gameplay/hazards/wormholes/wormholes.ts) opens or shuts at (x, y); `exit`: it is there to let a ball
   * out, not to take one in. `volume` is the world's wormhole volume (1: as mixed).
   */
  wormholeAppear: { x: number; y: number; exit: boolean; volume: number };
  wormholeVanish: { x: number; y: number; exit: boolean; volume: number };
  /** An entrance at (x, y) swallowed a ball. */
  wormholeCatch: { x: number; y: number; inside: number; volume: number };
  /** An exit at (x, y) spat the ball out, heading (dirX, dirY). */
  wormholeSpit: { x: number; y: number; dirX: number; dirY: number; volume: number };
  /** The kraken (gameplay/hazards/kraken/kraken.ts) is coming. `volume` is the world's kraken volume (1: as mixed). */
  krakenStir: { volume: number };
  /** The floor starts to boil at `x`, where a tentacle comes up in `time` seconds; then it bursts through. */
  krakenBoil: { x: number; time: number; volume: number };
  krakenBurst: { x: number; volume: number };
  /** A tentacle came down at `x`: on the paddle (`caught`) or the floor. */
  krakenSlam: { x: number; caught: boolean; volume: number };
  /** A tentacle has the paddle fast; the player wrenched it (`way`: -1 left, 1 right; `loose`: how
   * far its hold has gone, 0-1); it let go (`forced`: wrenched off). */
  krakenGrab: { x: number; volume: number };
  krakenWrench: { x: number; way: number; loose: number; volume: number };
  krakenRelease: { x: number; forced: boolean; volume: number };
  /** A ball came up against a tentacle, which only shivers. */
  krakenBrushed: { x: number; volume: number };
}
