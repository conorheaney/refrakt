import { describe, expect, it } from 'vitest';
import { BALL, SIM } from '../src/gameplay/config';
import type { Ball } from '../src/gameplay/types';
import { World, type StepInput } from '../src/gameplay/World';
import { SHIPPED_CAMPAIGN } from './support/worlds';

/**
 * Review 004 Q3: in 250k benchmark steps two balls were counted as escaped through a side wall just above the loss
 * line (Pharoughs Tomb L5 at (16.47, -10.50), Jungle Ruins L10 at (-18.80, -10.60)). Balls dropped into both bottom
 * corners of those arenas at grazing angles, at every speed, must leave only through the drain.
 */
const CASES = [
  { name: 'Pharoughs Tomb L5', world: 'Pharoughs Tomb', stage: 4 },
  { name: 'Jungle Ruins L10', world: 'Jungle Ruins', stage: 9 },
];

describe('balls near the drain corners (review 004 Q3)', () => {
  for (const c of CASES) {
    it(`leave ${c.name} only through the drain`, { timeout: 60000 }, () => {
      const w = SHIPPED_CAMPAIGN.worlds.findIndex((entry) => entry.def.name === c.world);
      expect(w).toBeGreaterThanOrEqual(0);
      const level = SHIPPED_CAMPAIGN.firstLevel(w) + c.stage;
      const outcomes = { drained: 0, escaped: [] as string[] };
      for (const bonus of [0, BALL.maxSpeedBonus / 2, BALL.maxSpeedBonus]) {
        for (const side of [-1, 1]) {
          for (let start = 0; start < 6; start++) {
            for (const graze of [0.02, 0.08, 0.2, 0.45, 1, 2, 4]) {
              const world = new World(SHIPPED_CAMPAIGN);
              world.newGame(99, level);
              world.lives = 1000;
              for (const brick of world.bricks) brick.alive = false;
              const bounds = world.boundary.bounds;
              const ball = world.balls.items.find((b) => b.active) as Ball;
              ball.stuck = false;
              world.phase = 'live';
              (world.ballPhysics as unknown as { speedBonus: number }).speedBonus = bonus;
              // Start inside, beside the side wall, between a third and all the way down the lower half.
              let x = side * (bounds.right - bounds.left) * 0.5 * 0.9;
              const y = bounds.bottom + (bounds.top - bounds.bottom) * (0.01 + start * 0.02);
              while (!world.boundary.contains(x, y) || world.boundary.belowDrain(x, y)) x -= side * 0.25;
              ball.x = ball.px = x;
              ball.y = ball.py = y;
              // Downwards, leaning into the wall by `graze`.
              const l = Math.hypot(graze, 1);
              ball.dx = (side * graze) / l;
              ball.dy = -1 / l;
              const lost: { x: number; y: number }[] = [];
              world.events.on('ballLost', ({ x }) => lost.push({ x, y: ball.y }));
              const input: StepInput = { targetX: -side * 40, axis: 0, action: false }; // paddle in the far corner
              for (let i = 0; i < 120 * 4 && lost.length === 0; i++) world.step(SIM.step, input);
              const margin = BALL.radius * 4;
              for (const at of lost) {
                if (at.x < bounds.left - margin || at.x > bounds.right + margin)
                  outcomes.escaped.push(
                    `speed+${bonus} side ${side} start ${start} graze ${graze}: lost at x ${at.x.toFixed(2)}`,
                  );
                else outcomes.drained++;
              }
            }
          }
        }
      }
      expect(outcomes.escaped).toEqual([]);
      expect(outcomes.drained).toBeGreaterThan(0);
    });
  }
});
