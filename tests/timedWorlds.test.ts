import { describe, expect, it } from 'vitest';
import { BALL, BRICK_HP, GRID } from '../src/gameplay/config';
import { BrickKind, PowerUpKind } from '../src/gameplay/types';
import { World } from '../src/gameplay/World';
import { areaContour } from '../src/gameplay/arena/playAreas';
import { pointInPolygon } from './support/polygons';
import { SHIPPED_CAMPAIGN as campaign } from './support/worlds';

describe.each(['Outer Space', 'Verdant Hollow'])('%s', (worldName) => {
  const index = campaign.worlds.findIndex((entry) => entry.def.name === worldName);
  const first = campaign.firstLevel(index);
  const entry = campaign.worlds[index];

  it('loads a timed 15-stage run with three five-level bands', () => {
    expect(entry.levels).toHaveLength(15);
    expect(campaign.stageLabel(first + 14)).toBe(`${worldName} Level 15`);
    expect(campaign.stageLabel(first + 15)).toBe(`${campaign.worlds[index + 1].def.name} Level 1`);
    expect(campaign.timeLimit(first + 15)).toBe(60);
    for (let stage = 0; stage < 15; stage++) {
      expect(campaign.timeLimit(first + stage)).toBe([60, 90, 120][Math.floor(stage / 5)]);
      expect(campaign.runEndLevel(first + stage)).toBe(first + 15);
    }
  });

  it('never drops in durability while limiting power bricks and keeping full ball clearance', () => {
    const contour = areaContour(entry.playAreas.ball);
    const introductions = [
      [BrickKind.Glass, 1],
      [BrickKind.Ceramic, 3],
      [BrickKind.Explosive, 4],
      [BrickKind.Prism, 5],
      [BrickKind.Phase, 8],
      [BrickKind.Armoured, 10],
      [BrickKind.Steel, 12],
    ] as const;
    let lastHP = 0;
    for (const [stage, cells] of entry.cells.entries()) {
      const name = entry.levels[stage].name;
      const count = (kind: BrickKind) => cells.filter((cell) => cell.kind === kind).length;
      for (const [kind, introduction] of introductions)
        expect(count(kind) > 0, `${name}: ${BrickKind[kind]}`).toBe(stage + 1 >= introduction);
      expect(count(BrickKind.Explosive), name).toBe(stage + 1 >= 4 ? 2 : 0);
      expect(count(BrickKind.Prism), name).toBeLessThanOrEqual(2);
      let hp = 0;
      for (const { col, row, kind } of cells) {
        if (kind !== BrickKind.Steel) hp += BRICK_HP[kind];
        const x = (col - (GRID.cols - 1) / 2) * GRID.cellW;
        const y = GRID.topY - row * GRID.cellH;
        for (const dx of [-1, 1]) {
          for (const dy of [-1, 1]) {
            const corner = { x: x + dx * (GRID.halfW + BALL.radius), y: y + dy * (GRID.halfH + BALL.radius) };
            expect(pointInPolygon(corner, contour), `${name} at ${col},${row}`).toBe(true);
          }
        }
      }
      expect(hp, name).toBeGreaterThanOrEqual(lastHP);
      lastHP = hp;
    }
  });

  it('releases the scheduled pickups even when explosions overlap, and respects the chosen loadout', () => {
    const world = new World(campaign);
    const picks = [PowerUpKind.Magnet, PowerUpKind.Shield, PowerUpKind.Multi];
    world.setLoadout(picks);
    for (let stage = 0; stage < 15; stage++) {
      world.newGame(41, first + stage);
      const scheduled = [1, 2, 3][Math.floor(stage / 5)];
      expect(world.picks).toBe(scheduled);
      const lives = stage === 4 || stage === 9 ? 1 : 0;
      const slows = [2, 7, 12].includes(stage) ? 1 : 0;
      const expected = scheduled + lives + slows;
      const destroy = () => {
        for (const b of world.bricks) if (b.kind !== BrickKind.Steel) world.brickField.destroy(b, 'ball');
      };
      destroy();
      expect(world.drops.activeCount, entry.levels[stage].name).toBe(expected);
      const dropped = (kind: PowerUpKind) => world.drops.items.filter((d) => d.active && d.kind === kind).length;
      for (const kind of picks) expect(dropped(kind)).toBeLessThanOrEqual(1);
      expect([
        picks.reduce((sum, kind) => sum + dropped(kind), 0),
        dropped(PowerUpKind.Life),
        dropped(PowerUpKind.Slow),
      ]).toEqual([scheduled, lives, slows]);
      world.restartLevel();
      expect(world.drops.activeCount).toBe(0);
      destroy();
      // The level's own have come already, and don't again on a retry.
      expect(world.drops.activeCount).toBe(scheduled);
    }
  });

  it('keeps the pickup allowance across a life loss', () => {
    const world = new World(campaign);
    world.newGame(7, first + 5);
    const eligible = world.bricks.filter(
      (b) => b.alive && ![BrickKind.Steel, BrickKind.Prism, BrickKind.Explosive].includes(b.kind),
    );
    const firstDrop = Math.ceil(eligible.length / 3);
    const secondDrop = Math.ceil((2 * eligible.length) / 3);
    for (const [i, brick] of eligible.entries()) {
      world.brickField.destroy(brick, 'ball');
      const broken = i + 1;
      expect(world.drops.activeCount).toBe(broken === firstDrop || broken >= secondDrop ? 1 : 0);
      if (broken === firstDrop) {
        world.loseLife();
        expect(world.drops.activeCount).toBe(0);
      }
    }
  });
});
