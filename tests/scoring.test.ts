import { describe, expect, it } from 'vitest';
import { COMBO, SCORING } from '../src/gameplay/config';
import { clearBonus } from '../src/gameplay/scoring';
import { BrickKind } from '../src/gameplay/types';
import { World } from '../src/gameplay/World';
import type { GameEvents } from '../src/gameplay/events';
import { CLASSIC } from './support/worlds';

function playing(): World {
  const world = new World(CLASSIC);
  world.newGame(1);
  world.demo = false;
  return world;
}

describe('the combo', () => {
  /** Lands `n` brick breaks worth `points` each. */
  const breaks = (world: World, n: number, points = 50): void => {
    for (let i = 0; i < n; i++) world.brickBroken(points, i, 5);
  };
  /** Runs the world in play for `seconds` (with no ball in it, so nothing else happens). */
  const run = (world: World, seconds: number): void => {
    world.phase = 'live';
    for (const ball of world.balls.items) ball.active = false;
    for (let t = 0; t < seconds; t += 1 / 60) world.step(1 / 60, { targetX: null, axis: 0, action: false });
  };
  const record = (world: World) => {
    const seen: string[] = [];
    world.events.on('comboStarted', ({ multiplier }) => seen.push(`started x${multiplier}`));
    world.events.on('comboHit', ({ bricks }) => seen.push(`hit ${bricks}`));
    world.events.on('comboCompleted', ({ bonus, multiplier, bricks }) =>
      seen.push(`completed ${bricks} x${multiplier} +${bonus}`),
    );
    world.events.on('comboEnded', ({ bricks }) => seen.push(`lost ${bricks}`));
    return seen;
  };

  it('starts on the fifth brick broken in a row, with ten seconds on its clock', () => {
    expect(COMBO).toEqual({ start: 5, seconds: 10, payout: 1, bonus: 250, countdown: 5 });
    const world = playing();
    const seen = record(world);
    breaks(world, 4);
    expect(world.comboActive).toBe(false);
    expect(world.combo).toBe(4);
    breaks(world, 1);
    expect(world.comboActive).toBe(true);
    expect(world.comboTime).toBe(10);
    expect(seen).toEqual(['started x1']);
  });

  it('counts its last five seconds down, once each', () => {
    const world = playing();
    const left: number[] = [];
    world.events.on('comboCountdown', (e) => left.push(e.left));
    breaks(world, 5);
    run(world, 4.9);
    expect(left).toEqual([]);
    run(world, 5.5);
    expect(left).toEqual([5, 4, 3, 2, 1]);
    expect(world.comboActive).toBe(false);
  });

  it('pays its 250 at the end, not the start, even having broken nothing more', () => {
    const world = playing();
    const before = world.score;
    breaks(world, 5);
    expect(world.score - before).toBe(5 * 50);
    run(world, 10.1);
    expect(world.score - before).toBe(5 * 50 + 250);
    expect(world.tally.comboPoints).toBe(250);
  });

  it.each([
    [0, 250],
    [2, 350],
  ])('forfeits the entire payout after %i extra bricks', (extra, total) => {
    const world = playing();
    const before = world.score;
    const lost: number[] = [];
    world.events.on('comboEnded', (e) => lost.push(e.lost));
    breaks(world, COMBO.start + extra);
    world.events.emit('ballLost', { x: 0, remaining: 0 });
    expect(lost).toEqual([total]);
    expect(world.score - before).toBe((COMBO.start + extra) * 50);
    expect(world.tally.comboPoints).toBe(0);
  });

  describe('the life lost with it', () => {
    const lives = (world: World) => {
      const missed: number[] = [];
      world.events.on('lifeLost', ({ missedCombo }) => missed.push(missedCombo));
      return missed;
    };

    it('carries the payout the last ball forfeited', () => {
      const world = playing();
      const missed = lives(world);
      const lost: number[] = [];
      world.events.on('comboEnded', (e) => lost.push(e.lost));
      breaks(world, COMBO.start + 2);
      world.events.emit('ballLost', { x: 0, remaining: 0 });
      world.loseLife();
      expect(missed).toEqual(lost);
      expect(missed).toEqual([350]);
    });

    it('carries a combo still running when the life goes another way', () => {
      const world = playing();
      const missed = lives(world);
      breaks(world, COMBO.start + 1);
      world.loseLife();
      expect(missed).toEqual([300]);
    });

    it('carries nothing without a combo, and never one forfeited on an earlier level', () => {
      const world = playing();
      const missed = lives(world);
      world.loseLife();
      breaks(world, COMBO.start);
      world.events.emit('ballLost', { x: 0, remaining: 0 }); // the combo goes, but no life with it
      world.loadLevel(0);
      world.loseLife();
      expect(missed).toEqual([0, 0]);
    });
  });

  it('says what each brick adds to the payout: with the 250, the points it says add up to what is paid', () => {
    const world = playing();
    let said = 0;
    const paid: number[] = [];
    world.events.on('comboHit', ({ points }) => (said += points));
    world.events.on('comboCompleted', ({ bonus }) => paid.push(bonus));
    for (let i = 0; i < 2; i++) {
      said = 0;
      breaks(world, 5);
      breaks(world, 3, 80);
      run(world, 10.1);
      world.paddleReturn();
      expect(250 + said).toBe(paid.at(-1));
    }
    expect(paid).toEqual([490, 730]);
  });

  it('runs until its time is up however many bricks break, then pays 250 and their points again', () => {
    const world = playing();
    const seen = record(world);
    breaks(world, 5);
    const points = [50, 100, 160, 80, 120, 50, 50, 70];
    points.forEach((p, i) => world.brickBroken(p, i, 5));
    expect(world.comboActive).toBe(true);
    const sum = points.reduce((a, b) => a + b, 0);
    const before = world.score;
    run(world, 9.9);
    expect(world.comboActive).toBe(true);
    run(world, 0.2);
    expect(world.comboActive).toBe(false);
    expect(world.score - before).toBe(250 + sum);
    expect(world.tally.comboPoints).toBe(250 + sum);
    expect(world.combosDone).toBe(1);
    expect(world.combosCompleted).toBe(1);
    expect(seen.at(-1)).toBe(`completed 8 x1 +${250 + sum}`);
    expect(seen.filter((e) => e.startsWith('hit'))).toHaveLength(8);
  });

  it('pays the bricks one times more for each combo already done on the level, with no limit', () => {
    const world = playing();
    world.timeLimit = Infinity;
    const seen = record(world);
    for (let i = 0; i < 7; i++) {
      breaks(world, 5);
      breaks(world, 1, 100);
      run(world, 10.1);
      world.paddleReturn();
    }
    expect(seen.filter((e) => e.startsWith('completed'))).toEqual([
      'completed 1 x1 +350',
      'completed 1 x2 +450',
      'completed 1 x3 +550',
      'completed 1 x4 +650',
      'completed 1 x5 +750',
      'completed 1 x6 +850',
      'completed 1 x7 +950',
    ]);
  });

  it('after paying out, counts nothing towards the next until a ball comes back or is lost', () => {
    const world = playing();
    breaks(world, 5);
    run(world, 10.1);
    expect(world.combosDone).toBe(1);
    breaks(world, 8);
    expect(world.comboActive).toBe(false);
    expect(world.combo).toBe(0);
    world.paddleReturn();
    breaks(world, 4);
    expect(world.comboActive).toBe(false);
    breaks(world, 1);
    expect(world.comboActive).toBe(true);
    run(world, 10.1);
    breaks(world, 3);
    expect(world.combo).toBe(0);
    world.events.emit('ballLost', { x: 0, remaining: 0 });
    breaks(world, 5);
    expect(world.comboActive).toBe(true);
  });

  it('starts the count towards the next straight away after one lost with a ball', () => {
    const world = playing();
    breaks(world, 5 + 2);
    world.events.emit('ballLost', { x: 0, remaining: 0 });
    breaks(world, 5);
    expect(world.comboActive).toBe(true);
  });

  it('counts every brick of a blast towards starting one', () => {
    const world = playing();
    world.step(1 / 60, { targetX: null, axis: 0, action: false });
    breaks(world, 5); // all in one instant
    expect(world.comboActive).toBe(true);
  });

  it('starts from x1 again on the next level', () => {
    const world = playing();
    for (let i = 0; i < 3; i++) {
      breaks(world, 5);
      run(world, 10.1);
      world.paddleReturn();
    }
    expect(world.comboMultiplier).toBe(4);
    world.loadLevel(1);
    expect(world.combosDone).toBe(0);
    breaks(world, 5);
    expect(world.comboActive).toBe(true);
    expect(world.comboMultiplier).toBe(1);
  });

  it('scores every brick at its own points as it breaks', () => {
    const world = playing();
    const before = world.score;
    breaks(world, 8, 50);
    expect(world.score - before).toBe(8 * 50);
    expect(world.tally.brickPoints).toBe(8 * 50);
  });

  it('holds its clock while no ball is in play', () => {
    const world = playing();
    breaks(world, 5);
    world.phase = 'respawn';
    world.step(1, { targetX: null, axis: 0, action: false });
    expect(world.comboTime).toBe(10);
  });

  it('carries on when a spare ball is lost with others still in play', () => {
    const world = playing();
    const seen = record(world);
    breaks(world, 5 + 2);
    world.events.emit('ballLost', { x: 0, remaining: 2 });
    world.events.emit('ballLost', { x: 0, remaining: 1 });
    expect(world.comboActive).toBe(true);
    expect(seen).toEqual(['started x1', 'hit 1', 'hit 2']);
    world.events.emit('ballLost', { x: 0, remaining: 0 });
    expect(world.comboActive).toBe(false);
  });

  it('keeps the count towards one when a spare ball is lost', () => {
    const world = playing();
    breaks(world, 3);
    world.events.emit('ballLost', { x: 0, remaining: 1 });
    expect(world.combo).toBe(3);
  });

  it('ends if the last ball is lost while it runs', () => {
    const world = playing();
    const seen = record(world);
    breaks(world, 5 + 2);
    const before = world.score;
    world.events.emit('ballLost', { x: 0, remaining: 0 });
    expect(world.comboActive).toBe(false);
    expect(world.score).toBe(before);
    expect(world.combosDone).toBe(0);
    expect(seen).toEqual(['started x1', 'hit 1', 'hit 2', 'lost 2']);
  });

  it('is not ended by a return that broke nothing once running', () => {
    const world = playing();
    breaks(world, 5 + 1);
    world.paddleReturn();
    world.paddleReturn();
    expect(world.comboActive).toBe(true);
    expect(world.comboBricks).toBe(1);
  });

  it('builds up through breaks and starts over after an empty return or last ball loss', () => {
    const world = playing();
    for (let i = 0; i < 3; i++) {
      world.brickBroken(50, 0, 5);
      world.paddleReturn();
    }
    expect(world.combo).toBe(3);
    world.paddleReturn(); // broke nothing
    expect(world.combo).toBe(0);
    breaks(world, 3);
    world.events.emit('ballLost', { x: 0, remaining: 0 });
    expect(world.combo).toBe(0);
  });

  it('holds four pips through two armoured cracks and opens the combo only on the break', () => {
    const world = playing();
    const brick = world.bricks.find((b) => b.alive)!;
    Object.assign(brick, { kind: BrickKind.Armoured, hp: 3, maxHp: 3 });
    const hit = () => world.brickField.damage(brick, 1, 'ball', brick.x, brick.y, 0, -1);
    let holds = 0;
    world.events.on('comboHeld', () => holds++);
    breaks(world, 4);
    world.paddleReturn();
    const score = world.score;
    for (let i = 1; i <= 2; i++) {
      hit();
      world.paddleReturn();
      expect(holds).toBe(i);
      expect(world.combo).toBe(4);
      expect(world.comboActive).toBe(false);
      expect(world.score).toBe(score);
    }
    hit();
    expect(world.comboActive).toBe(true);
    expect(world.comboBricks).toBe(0);
    expect(world.score).toBe(score + 160);
    world.paddleReturn();
    world.brickDamaged();
    world.paddleReturn();
    expect(world.comboTime).toBe(COMBO.seconds);
    expect(world.comboBricks).toBe(0);
    expect(holds).toBe(2);
  });

  it('resolves mixed hits once per return and carries no protection into a steel-only return', () => {
    const world = playing();
    const brick = world.bricks.find((b) => b.alive)!;
    Object.assign(brick, { kind: BrickKind.Armoured, hp: 3, maxHp: 3 });
    let holds = 0;
    world.events.on('comboHeld', () => holds++);
    world.brickDamaged();
    breaks(world, 1);
    world.brickDamaged();
    world.paddleReturn();
    expect(holds).toBe(0);
    world.brickField.damage(brick, 1, 'laser', brick.x, brick.y, 0, -1);
    world.brickField.damage(brick, 1, 'explosion', brick.x, brick.y, 0, -1);
    world.paddleReturn();
    expect(holds).toBe(1);
    expect(world.combo).toBe(1);
    brick.kind = BrickKind.Steel;
    world.brickField.damage(brick, 1, 'ball', brick.x, brick.y, 0, -1);
    world.paddleReturn();
    expect(world.combo).toBe(0);
    expect(holds).toBe(1);
  });

  it('stays quiet when a crack has no progress to preserve', () => {
    const world = playing();
    let holds = 0;
    world.events.on('comboHeld', () => holds++);
    const brick = world.bricks.find((b) => b.alive && b.hp > 1);
    expect(brick).toBeDefined();
    world.brickField.damage(brick!, 1, 'ball', brick!.x, brick!.y, 0, -1);
    expect(brick!.alive).toBe(true);
    world.paddleReturn();
    expect(world.combo).toBe(0);
    expect(holds).toBe(0);
  });

  it('pays out when the level is cleared with it running', () => {
    const world = playing();
    breaks(world, 5 + 2, 100);
    const paid: number[] = [];
    world.events.on('comboCompleted', ({ bonus }) => paid.push(bonus));
    for (const brick of world.bricks) if (brick.alive) world.brickField.destroy(brick, 'ball');
    run(world, 0.05);
    expect(world.phase).toBe('cleared');
    expect(paid.length).toBe(1);
    expect(world.comboActive).toBe(false);
  });

  it('clears quietly with a lost life or a new level', () => {
    const world = playing();
    const seen = record(world);
    breaks(world, 5 + 1);
    world.loseLife();
    expect(world.comboActive).toBe(false);
    breaks(world, 5);
    world.loadLevel(1);
    expect(world.comboActive).toBe(false);
    expect(world.combo).toBe(0);
    expect(seen).toEqual(['started x1', 'hit 1', 'started x1']);
  });
});

describe('the clear bonus (design review 001, L1 and L2)', () => {
  it('pays for the clear, each second left on the clock and a level without a life lost', () => {
    expect(SCORING.perSecondLeft).toBe(50);
    const clear = 30 * SCORING.clearPerBrick;
    const perfect = 30 * SCORING.perfectPerBrick;
    expect(clearBonus(30, 20, false)).toEqual({ clear, time: 20 * 50, perfect, total: clear + 1000 + perfect });
    expect(clearBonus(30, 0, true)).toEqual({ clear, time: 0, perfect: 0, total: clear });
  });

  it('pays for the seconds the clock shows, extra time included', () => {
    for (const [used, left] of [
      [0, 60],
      [35.5, 25],
      [59.5, 1],
    ]) {
      const world = playing();
      world.levelTime = used;
      let time = 0;
      world.events.on('levelCleared', (e) => (time = e.parts.time));
      world.brickField.remaining = 0;
      world.step(1 / 120, { targetX: null, axis: 0, action: false });
      expect(world.secondsLeft).toBe(left);
      expect(time).toBe(left * SCORING.perSecondLeft);
    }
  });

  it('pays by the level, not by where its world sits in the list', () => {
    const bonusAt = (level: number, lose: boolean): GameEvents['levelCleared'] & { bricks: number } => {
      const world = playing();
      world.loadLevel(level);
      if (lose) world.loseLife();
      let cleared: GameEvents['levelCleared'] | null = null;
      world.events.on('levelCleared', (e) => (cleared = e));
      for (const brick of world.bricks) brick.alive = false;
      world.brickField.remaining = 0;
      world.step(1 / 120, { targetX: null, axis: 0, action: false });
      return { ...cleared!, bricks: world.bricksTotal };
    };
    const first = bonusAt(0, false);
    const later = bonusAt(CLASSIC.levelCount - 10, false);
    for (const cleared of [first, later]) {
      expect(cleared.parts.clear).toBe(SCORING.clearPerBrick * cleared.bricks);
      expect(cleared.parts.perfect).toBe(SCORING.perfectPerBrick * cleared.bricks);
    }
    expect(first.bonus).toBe(first.parts.total);
    expect(bonusAt(0, true).parts.perfect).toBe(0);
  });
});
