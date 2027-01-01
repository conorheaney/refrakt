import { describe, expect, it } from 'vitest';
import { BALL, BRICK_HP, DROP, GRID, PADDLE, SHIELD, SIM } from '../src/gameplay/config';
import { PICKABLE_KINDS, POWERUPS, runLimit } from '../src/gameplay/powerups/powerUps';
import { BrickKind, POWERUP_KIND_COUNT, POWERUP_KINDS, PowerUpKind } from '../src/gameplay/types';
import { RecordingWorld, ReplayWorld } from '../src/gameplay/Replay';
import { World } from '../src/gameplay/World';
import type { Campaign } from '../src/content/campaign';
import { defaultPicks, picksOf } from '../src/content/levels';
import { CLASSIC, SHIPPED_CAMPAIGN } from './support/worlds';

describe('power-up table', () => {
  it('derives the kind list from the enum, numbered 0..n-1 (timers and loadouts index by kind)', () => {
    expect(POWERUP_KINDS).toEqual(POWERUP_KINDS.map((_, i) => i));
    expect(POWERUP_KIND_COUNT).toBe(Object.keys(POWERUPS).length);
  });

  it('gives every lasting kind an effect and every instant kind a pickup action', () => {
    for (const kind of POWERUP_KINDS) {
      const def = POWERUPS[kind];
      // The barrier's effect is the ball physics' own: it asks for the time left (World.shieldTime).
      if (kind === PowerUpKind.Shield) expect(def.duration).toBe(SHIELD.seconds);
      else if (def.duration > 0 || def.pierceHp) expect(def.modifiers ?? def.onExpire, def.name).toBeDefined();
      else expect(def.onCollect, def.name).toBeDefined();
      expect(def.weight).toBeGreaterThan(0);
      expect(def.description.length).toBeGreaterThan(0);
    }
  });

  it('applies modifiers only while they run', () => {
    const world = new World(CLASSIC);
    world.newGame(1);
    const base = world.ballSpeed;
    expect(world.powerUps.grants('pierce')).toBe(false);
    world.powerUps.collect(PowerUpKind.Slow, 0, 0);
    world.powerUps.collect(PowerUpKind.Fire, 0, 0);
    expect(world.ballSpeed).toBeCloseTo(base * BALL.slowFactor, 9);
    expect(world.powerUps.grants('pierce')).toBe(true);
    expect(world.powerUps.grants('catchBall')).toBe(false);
    world.effectTime[PowerUpKind.Slow] = SIM.step / 2;
    world.step(SIM.step, { targetX: null, axis: 0, action: false });
    expect(world.ballSpeed).toBeCloseTo(base, 9);
    expect(world.powerUps.grants('pierce')).toBe(true);
  });
});

describe('catching', () => {
  it('takes a drop whose bubble touches the end of the paddle, and misses one clear of it', () => {
    for (const [past, caught] of [
      [0.7, true],
      [0.9, false],
    ] as const) {
      const world = new World(CLASSIC);
      world.newGame(1);
      const drop = world.drops.acquire()!;
      drop.kind = PowerUpKind.Magnet;
      drop.x = world.paddle.x + world.paddle.width / 2 + past;
      drop.y = drop.py = world.paddle.y + PADDLE.halfH + DROP.halfH;
      world.powerUps.updateDrops(SIM.step);
      expect(world.hasEffect(PowerUpKind.Magnet), `${past} past the end`).toBe(caught);
    }
  });
});

describe('slow', () => {
  it('holds the ball slow, then eases it back to full speed over its last moments', () => {
    const world = new World(CLASSIC);
    world.newGame(1);
    const base = world.ballSpeed;
    world.powerUps.collect(PowerUpKind.Slow, 0, 0);
    let last = world.ballSpeed;
    let biggest = 0;
    while (world.hasEffect(PowerUpKind.Slow)) {
      if (world.effectTime[PowerUpKind.Slow] >= BALL.slowEase)
        expect(world.ballSpeed).toBeCloseTo(base * BALL.slowFactor, 9);
      world.powerUps.updateEffects(SIM.step);
      expect(world.ballSpeed).toBeGreaterThanOrEqual(last);
      biggest = Math.max(biggest, world.ballSpeed - last);
      last = world.ballSpeed;
    }
    expect(world.ballSpeed).toBeCloseTo(base, 9);
    expect(biggest).toBeLessThan(base * 0.01); // no jump
  });
});

describe("a level's own drops", () => {
  const OWN = [PowerUpKind.Life, PowerUpKind.Slow];
  /** Breaks every ordinary brick of `level` one by one; returns what came from the top, and the share broken by then. */
  function play(campaign: Campaign, level: number, seed: number) {
    const world = new World(campaign);
    world.setLoadout([PowerUpKind.Multi, PowerUpKind.Fire, PowerUpKind.Shield]);
    world.newGame(seed, level);
    const bricks = world.bricks.filter(
      (b) => b.alive && ![BrickKind.Steel, BrickKind.Prism, BrickKind.Explosive].includes(b.kind),
    );
    const came: { kind: PowerUpKind; share: number }[] = [];
    bricks.forEach((brick, i) => {
      world.brickField.destroy(brick, 'ball');
      for (const { active, kind, x, y } of world.drops.items) {
        if (!active || !OWN.includes(kind)) continue;
        came.push({ kind, share: (i + 1) / bricks.length });
        // Inside the walls, high up, and over the lane the paddle can reach.
        expect(world.boundary.contains(x, y)).toBe(true);
        expect(y - world.paddle.y).toBeGreaterThan(8);
        expect(x).toBeGreaterThan(world.shieldLeft);
        expect(x).toBeLessThan(world.shieldRight);
        // To one side, never in the middle.
        const across = (x - world.shieldLeft) / (world.shieldRight - world.shieldLeft);
        expect(Math.abs(across - 0.5)).toBeGreaterThanOrEqual(0.2);
      }
      world.drops.releaseAll();
    });
    return came;
  }

  it('do not come again on a retry, once they have come, but do in a new game', () => {
    const world = new RecordingWorld(CLASSIC);
    world.newGame(3, 4);
    /** Breaks the level's bricks up to `share` of them; true if a heart came. */
    const heart = (on: World, share = 1) => {
      let came = false;
      const bricks = on.bricks.filter((b) => b.alive && b.kind !== BrickKind.Steel);
      for (const brick of bricks.slice(0, Math.floor(bricks.length * share))) {
        on.brickField.destroy(brick, 'ball');
        came ||= on.drops.items.some((d) => d.active && d.kind === PowerUpKind.Life);
        on.drops.releaseAll();
      }
      return came;
    };
    // Not there yet when the time ran out: it is still to come.
    expect(heart(world, 0.1)).toBe(false);
    world.restartLevel();
    expect(heart(world)).toBe(true);
    for (let retry = 0; retry < 2; retry++) {
      world.restartLevel();
      expect(heart(world)).toBe(false);
    }
    // A recording of the retry plays back without it too.
    const replay = new ReplayWorld(CLASSIC);
    const input = { targetX: null, axis: 0, action: false };
    world.step(SIM.step, input);
    replay.begin(JSON.parse(JSON.stringify(world.recording)));
    expect(heart(replay)).toBe(false);
    world.newGame(3, 4);
    expect(heart(world)).toBe(true);
  });

  it('fall a little faster than pickups from bricks', () => {
    const world = new World(CLASSIC);
    world.setLoadout([PowerUpKind.Multi]);
    world.newGame(3, 4);
    const speeds = new Map<PowerUpKind, number>();
    for (const brick of world.bricks) {
      if (brick.alive && brick.kind !== BrickKind.Steel) world.brickField.destroy(brick, 'ball');
      const falling = world.drops.items.filter((d) => d.active).map((d) => ({ d, y: d.y }));
      world.powerUps.updateDrops(SIM.step);
      for (const { d, y } of falling) speeds.set(d.kind, (y - d.y) / SIM.step);
    }
    expect(speeds.get(PowerUpKind.Life)).toBeCloseTo(DROP.levelSpeed, 6);
    expect(speeds.get(PowerUpKind.Multi) ?? DROP.speed).toBeCloseTo(DROP.speed, 6);
    expect(DROP.levelSpeed).toBeGreaterThan(DROP.speed);
  });

  it('cannot be picked', () => {
    expect(PICKABLE_KINDS).toEqual(POWERUP_KINDS.filter((k) => !OWN.includes(k)));
  });

  it('come once, partway through their levels in every shipped world, whatever the loadout', () => {
    for (let level = 0; level < SHIPPED_CAMPAIGN.levelCount; level++) {
      const number = SHIPPED_CAMPAIGN.stageOf(level) + 1;
      const expected = [5, 10].includes(number)
        ? [PowerUpKind.Life]
        : [3, 8, 13].includes(number)
          ? [PowerUpKind.Slow]
          : [];
      const shares = new Set<number>();
      for (const seed of [1, 2, 3, 4]) {
        const came = play(SHIPPED_CAMPAIGN, level, seed);
        expect(
          came.map((drop) => drop.kind),
          SHIPPED_CAMPAIGN.stageLabel(level),
        ).toEqual(expected);
        for (const { share } of came) {
          expect(share).toBeGreaterThan(0.2);
          expect(share).toBeLessThan(0.8);
          shares.add(share);
        }
      }
      if (expected.length) expect(shares.size).toBeGreaterThan(1);
    }
  });
});

describe('limits on what bricks drop', () => {
  const PICKS = [PowerUpKind.Multi, PowerUpKind.Fire, PowerUpKind.Shield];
  const verdant = SHIPPED_CAMPAIGN.firstLevel(
    SHIPPED_CAMPAIGN.worlds.findIndex((world) => world.def.name === 'Verdant Hollow'),
  );
  /** Breaks the whole level; returns the kinds its bricks dropped. */
  function clear(world: World): PowerUpKind[] {
    const kinds: PowerUpKind[] = [];
    for (const brick of world.bricks) {
      if (!brick.alive || brick.kind === BrickKind.Steel) continue;
      world.brickField.destroy(brick, 'ball');
      for (const { active, kind } of world.drops.items) if (active && PICKABLE_KINDS.includes(kind)) kinds.push(kind);
      world.drops.releaseAll();
    }
    return kinds;
  }

  it('never drop a kind twice in a level, nor past its limit in a run, and start afresh with the next run', () => {
    const world = new World(SHIPPED_CAMPAIGN);
    for (const seed of [1, 2, 3]) {
      world.newGame(seed, verdant);
      const total = new Map<PowerUpKind, number>();
      for (let stage = 0; stage < 15; stage++) {
        if (stage > 0) world.loadLevel(verdant + stage);
        world.setLoadout(PICKS);
        const kinds = clear(world);
        expect(new Set(kinds).size).toBe(kinds.length);
        for (const kind of kinds) total.set(kind, (total.get(kind) ?? 0) + 1);
      }
      // Always the same three: they run out before the end.
      for (const kind of PICKS) {
        expect(total.get(kind)).toBe(POWERUPS[kind].perRun);
        expect(world.powerUps.dropsLeft(kind)).toBe(0);
      }
      expect(world.powerUps.dropsLeft(PowerUpKind.Time)).toBe(POWERUPS[PowerUpKind.Time].perRun);
    }
  });

  it('have enough for every pick of a run', () => {
    for (const world of SHIPPED_CAMPAIGN.worlds) {
      const levels = world.levels.length;
      const picks = world.levels.reduce((sum, level, stage) => sum + picksOf(level, stage), 0);
      expect(PICKABLE_KINDS.reduce((sum, kind) => sum + runLimit(kind, levels), 0)).toBeGreaterThanOrEqual(picks);
    }
    for (const kind of PICKABLE_KINDS) expect(runLimit(kind, 10)).toBeLessThan(runLimit(kind, 15));
  });

  it('differ for every kind, and come to just what a 15-level run can drop', () => {
    const limits = PICKABLE_KINDS.map((kind) => runLimit(kind, 15));
    expect(new Set(limits).size).toBe(limits.length);
    const picks = Array.from({ length: 15 }, (_, stage) => defaultPicks(stage));
    const sum = (of: number[]) => of.reduce((a, b) => a + b, 0);
    expect(sum(limits)).toBe(sum(picks));
  });

  it('let every pick drop exactly once', () => {
    const world = new World(SHIPPED_CAMPAIGN);
    for (const stage of [0, 5, 10, 14]) {
      world.newGame(9, verdant + stage);
      const picks = [PowerUpKind.Time, PowerUpKind.Magnet, PowerUpKind.Multi].slice(0, world.picks);
      world.setLoadout(picks);
      const kinds = clear(world);
      expect(kinds).toHaveLength(picks.length);
      expect(new Set(kinds)).toEqual(new Set(picks));
    }
  });

  it('count a level tried again once, and play back the same', () => {
    const world = new RecordingWorld(SHIPPED_CAMPAIGN);
    world.newGame(5, verdant);
    world.loadLevel(verdant + 13);
    world.setLoadout(PICKS);
    expect(clear(world)).toHaveLength(3);
    expect(world.powerUps.dropsLeft(PowerUpKind.Fire)).toBe(3);
    world.loadLevel(verdant + 14);
    clear(world);
    expect(world.powerUps.dropsLeft(PowerUpKind.Fire)).toBe(2);
    world.restartLevel();
    expect(world.powerUps.dropsLeft(PowerUpKind.Fire)).toBe(3);
    world.setLoadout(PICKS);
    world.step(SIM.step, { targetX: null, axis: 0, action: false });
    const tape = JSON.parse(JSON.stringify(world.recording));
    const kinds = clear(world);
    const replay = new ReplayWorld(SHIPPED_CAMPAIGN);
    replay.begin(tape);
    expect(replay.powerUps.dropsLeft(PowerUpKind.Fire)).toBe(3);
    expect(clear(replay)).toEqual(kinds);
    // One from before the limits plays by the old rules.
    replay.begin({ ...tape, dropped: undefined, loadout: [PowerUpKind.Fire] });
    expect(clear(replay)).toEqual(Array(3).fill(PowerUpKind.Fire));
  });
});

describe('bonus time', () => {
  it('adds exactly 10 seconds on every level, and again for each one caught', () => {
    const world = new World(CLASSIC);
    for (const level of [0, 5, 9]) {
      world.newGame(1, level);
      world.levelTime = 20;
      const left = world.timeLeft;
      world.powerUps.collect(PowerUpKind.Time, 0, 0);
      expect(world.timeLeft).toBe(left + 10);
      world.powerUps.collect(PowerUpKind.Time, 0, 0);
      expect(world.timeLeft).toBe(left + 20);
      world.restartLevel();
      expect(world.timeLimit).toBe(CLASSIC.timeLimit(level));
    }
  });

  it('leaves the clock alone once the level is cleared', () => {
    const world = new World(CLASSIC);
    world.newGame(1);
    world.phase = 'cleared';
    const left = world.timeLeft;
    world.powerUps.collect(PowerUpKind.Time, 0, 0);
    expect(world.timeLeft).toBe(left);
  });
});

describe('fireball', () => {
  /** A column of bricks above a ball fired straight up at them, `kinds` from the nearest up, with a fireball running. */
  function setup(kinds: readonly BrickKind[]) {
    const world = new World(CLASSIC);
    world.newGame(5);
    world.step(SIM.step, { targetX: null, axis: 0, action: true }); // launch
    for (const b of world.bricks) b.alive = false;
    const col = Math.floor(GRID.cols / 2);
    const bricks = kinds.map((kind, i) => {
      const hp = BRICK_HP[kind];
      const brick = world.bricks[(kinds.length - 1 - i) * GRID.cols + col];
      return Object.assign(brick, { alive: true, solid: true, kind, hp, maxHp: hp, fuse: 0 });
    });
    // A far-off brick keeps the level from clearing.
    Object.assign(world.bricks[0], { alive: true, solid: true, kind: BrickKind.Glass, hp: 1, maxHp: 1, fuse: 0 });
    const ball = world.balls.items.find((b) => b.active)!;
    const y = bricks[0].y - world.grid.halfH - BALL.radius - 0.1;
    Object.assign(ball, { x: bricks[0].x, y, px: bricks[0].x, py: y, dx: 0, dy: 1, stuck: false });
    world.powerUps.start(PowerUpKind.Fire);
    let expired = 0;
    world.events.on('powerUpExpired', () => expired++);
    const run = (seconds: number) => {
      for (let t = 0; t < seconds && ball.dy > 0; t += SIM.step)
        world.step(SIM.step, { targetX: null, axis: 0, action: false });
    };
    return { world, bricks, ball, run, expired: () => expired };
  }
  const { Armoured, Ceramic, Glass, Steel } = BrickKind;

  it('does not run out with time', () => {
    const { world, ball, expired } = setup([Glass]);
    ball.stuck = true;
    for (let t = 0; t < 20; t += SIM.step) world.powerUps.updateEffects(SIM.step);
    expect(world.hasEffect(PowerUpKind.Fire)).toBe(true);
    expect(expired()).toBe(0);
  });

  it('smashes through exactly 8 HP of bricks, then bounces like a plain ball', () => {
    const { world, bricks, ball, run, expired } = setup([Armoured, Armoured, Ceramic, Ceramic]);
    run(2);
    expect(bricks.map((b) => b.alive)).toEqual([false, false, false, true]);
    expect(bricks[3].hp).toBe(1); // a plain hit
    expect(ball.dy).toBeLessThan(0);
    expect(world.hasEffect(PowerUpKind.Fire)).toBe(false);
    expect(expired()).toBe(1);
  });

  it('spends its last HP on a tougher brick and bounces off it', () => {
    const { world, bricks, ball, run } = setup([Armoured, Armoured, Armoured]);
    run(2);
    expect(bricks.map((b) => b.alive)).toEqual([false, false, true]);
    expect(bricks[2].hp).toBe(1);
    expect(ball.dy).toBeLessThan(0);
    expect(world.hasEffect(PowerUpKind.Fire)).toBe(false);
  });

  it('spends nothing on steel, and another pickup fills it back up', () => {
    const { world, bricks, ball, run } = setup([Glass, Steel]);
    run(2);
    expect(bricks.map((b) => b.alive)).toEqual([false, true]);
    expect(ball.dy).toBeLessThan(0);
    expect(world.powerUps.pierceHp[PowerUpKind.Fire]).toBe(7);
    world.powerUps.collect(PowerUpKind.Fire, 0, 0);
    expect(world.powerUps.pierceHp[PowerUpKind.Fire]).toBe(8);
    world.powerUps.clear();
    expect(world.hasEffect(PowerUpKind.Fire)).toBe(false);
  });
});
