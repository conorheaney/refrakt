import { Random } from '../../src/engine/core/Random';
import { BALL, PADDLE, SIM } from '../../src/gameplay/config';
import { BrickKind, type Ball } from '../../src/gameplay/types';
import type { StepInput, World } from '../../src/gameplay/World';

// Assumed parameters for each scenario. Error is a uniform half-angle in degrees.
export const profiles = {
  beginner: { delayMs: 300, error: 8, priority: 0.25, lapsesPerMinute: 3 },
  intermediate: { delayMs: 220, error: 5, priority: 0.65, lapsesPerMinute: 2 },
  expert: { delayMs: 150, error: 2.5, priority: 1, lapsesPerMinute: 1 },
};
export type Skill = keyof typeof profiles;
/** The one player the editor simulates, and the only one whose timing can be calibrated to a person. */
export const STANDARD: Skill = 'intermediate';
export const conditions = ['instant', 'focused', 'fresh', 'tired', 'noWisps'] as const;
export type Condition = (typeof conditions)[number];

export type Timing = { delayMs: number; jitterMs: number };

export function behaviour(skill: Skill, condition: Condition, seconds: number, delayMs = profiles[skill].delayMs) {
  const profile = profiles[skill];
  const fatigue = condition === 'tired' ? Math.min(1, (15 * 60 + seconds) / (20 * 60)) : 0;
  const distracted = condition !== 'instant' && condition !== 'focused';
  return {
    delay: condition === 'instant' ? 0 : Math.round((delayMs + fatigue * 90) / (1000 * SIM.step)),
    error: (profile.error * (1 + fatigue * 0.5) * Math.PI) / 180,
    lapseRate: distracted ? (profile.lapsesPerMinute * (1 + fatigue)) / 60 : 0,
    priority: profile.priority,
  };
}

const sampleTicks = 4;
const waiting: StepInput = { targetX: null, axis: 0, action: false };

/** Observe at 30 Hz. Delay the whole command, including serves, so late changes cannot leak into a return. */
export class Player {
  private readonly aim: Random;
  private readonly attention: Random;
  private readonly timing: Random;
  private incoming?: Ball;
  private jitter = 0;
  private readonly pending: { due: number; input: StepInput }[] = [];
  private input = waiting;
  private resume = 0;
  private offset: number | undefined;
  lapses = 0;

  constructor(
    private readonly skill: Skill,
    private readonly condition: Condition,
    seed: number,
    private readonly personal?: Timing,
  ) {
    this.aim = new Random(seed ^ 0x7f21);
    this.attention = new Random(seed ^ 0xa3bc);
    this.timing = new Random(seed ^ 0x85e2);
  }

  step(world: World, tick: number): StepInput {
    if (tick % sampleTicks === 0 && tick >= this.resume) {
      const state = behaviour(this.skill, this.condition, world.levelTime, this.personal?.delayMs);
      if (world.phase === 'live' && this.attention.chance(state.lapseRate * sampleTicks * SIM.step)) {
        this.lapses++;
        this.resume = tick + Math.ceil(this.attention.range(0.3, 0.7) / SIM.step);
      } else {
        const input = this.observe(world, state);
        const due = tick + state.delay + this.jitter;
        // A faster correction supersedes older inputs still scheduled after it.
        while (this.pending.length && this.pending[this.pending.length - 1].due >= due) this.pending.pop();
        this.pending.push({ due, input });
      }
    }
    while (this.pending.length && this.pending[0].due <= tick) this.input = this.pending.shift()!.input;
    return this.input;
  }

  private observe(world: World, state: ReturnType<typeof behaviour>): StepInput {
    let ball: Ball | undefined;
    let action = false;
    for (const b of world.balls.items) {
      if (!b.active || b.away) continue;
      if (b.stuck) action = true;
      else if (!ball || b.y + (b.dy > 0 ? 40 : 0) < ball.y + (ball.dy > 0 ? 40 : 0)) ball = b;
    }
    if (this.personal?.jitterMs && this.condition !== 'instant') {
      const incoming = ball && ball.dy < 0 ? ball : undefined;
      if (incoming !== this.incoming) {
        this.incoming = incoming;
        const width = this.personal.jitterMs;
        this.jitter = incoming ? Math.round(this.timing.range(-width, width) / (1000 * SIM.step)) : 0;
      }
    }
    const input = { targetX: ball?.x ?? 0, axis: 0, action };
    const contact = world.paddle.y + PADDLE.halfH + BALL.radius;
    // Track the flight, then choose a return on approach. Update the intercept through wisp pulls.
    if (!ball || ball.dy >= 0 || ball.y - contact > -ball.dy * world.ballSpeed * 0.6) {
      this.offset = undefined;
      return input;
    }
    const intercept = ball.x + ((contact - ball.y) * ball.dx) / ball.dy;
    if (this.offset === undefined) {
      let best = -Infinity;
      let angle = 0;
      for (const b of world.bricks) {
        if (!b.alive || !b.solid || b.kind === BrickKind.Steel) continue;
        const turn = Math.atan2(b.x - intercept, b.y - contact);
        const bonus = b.kind === BrickKind.Explosive ? 7 : b.kind === BrickKind.Prism ? 5 : 0;
        const value = bonus * state.priority - Math.abs(turn) * 3 - b.y * 0.16 + this.aim.next() * 2;
        if (value > best) {
          best = value;
          angle = turn;
        }
      }
      this.offset =
        ((angle + this.aim.range(-state.error, state.error)) * (world.paddle.width / 2 + BALL.radius)) /
        PADDLE.maxBounceAngle;
    }
    input.targetX = intercept - this.offset;
    return input;
  }
}
