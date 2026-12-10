import { describe, expect, it } from 'vitest';
import { buildRewards, countTime, RewardTimeline, type RewardCue, type RewardInput } from '../src/app/rewards';
import { clearBonus, emptyTally } from '../src/gameplay/scoring';

function input(overrides: Partial<RewardInput> = {}): RewardInput {
  return {
    tally: { ...emptyTally(), bricks: 41, brickPoints: 2650, comboPoints: 4100 },
    parts: clearBonus(41, 50, false),
    newBestTime: false,
    final: false,
    ...overrides,
  };
}

/** Runs a timeline to its end in display frames, returning every cue it gave. */
function play(timeline: RewardTimeline, dt = 1 / 60): RewardCue[] {
  const cues: RewardCue[] = [];
  for (let i = 0; i < 2000 && !timeline.finished; i++) cues.push(...timeline.advance(dt));
  return cues;
}

describe('the rewards summary', () => {
  it('lists what play earned, then what the clear paid, adding up to the level total', () => {
    const summary = buildRewards(input());
    expect(summary.rows.map((r) => r.source)).toEqual(['bricks', 'combo', 'pickups', 'clear', 'time', 'perfect']);
    expect(summary.rows[0]).toEqual({ source: 'bricks', label: 'Bricks', points: 2650 });
    expect(summary.rows[1]).toEqual({ source: 'combo', label: 'Combo', points: 4100 });
    expect(summary.total).toBe(summary.rows.reduce((sum, r) => sum + r.points, 0));
  });

  it('lists every source, those that earned nothing at 0', () => {
    const summary = buildRewards(
      input({ tally: { ...emptyTally(), brickPoints: 900, pickups: 300 }, parts: clearBonus(41, 150, true) }),
    );
    expect(summary.rows.map((r) => [r.source, r.points > 0])).toEqual([
      ['bricks', true],
      ['combo', false],
      ['pickups', true],
      ['clear', true],
      ['time', false],
      ['perfect', false],
    ]);
  });
});

describe('the rewards count', () => {
  it('opens, slides each row in, ticks it up and lands it, in order, then slams the total and stamps the best time', () => {
    const summary = buildRewards(input({ newBestTime: true }));
    const cues = play(new RewardTimeline(summary));
    const kinds = cues
      .filter((c) => c.kind !== 'tick')
      .map((c) => (c.kind === 'row' || c.kind === 'rowDone' ? `${c.kind}${c.index}` : c.kind));
    expect(kinds).toEqual([
      'open',
      'row0',
      'rowDone0',
      'row1',
      'rowDone1',
      'row2',
      'rowDone2',
      'row3',
      'rowDone3',
      'row4',
      'rowDone4',
      'row5',
      'rowDone5',
      'total',
      'stamp',
    ]);
    expect(cues.some((c) => c.kind === 'tick')).toBe(true);
  });

  it('counts each row up to its points, and holds the total at 0 until it slams in at the level total', () => {
    const summary = buildRewards(input());
    const timeline = new RewardTimeline(summary);
    timeline.advance(0.45 + 0.12 + countTime(summary.rows[0].points) / 2);
    const halfway = timeline.view();
    expect(halfway.rows[0].shown).toBe(true);
    expect(halfway.rows[0].value).toBeGreaterThan(0);
    expect(halfway.rows[0].value).toBeLessThan(summary.rows[0].points);
    expect(halfway.rows[1].shown).toBe(false);
    expect(halfway.total).toBe(0);
    play(timeline);
    const done = timeline.view();
    expect(done.rows.map((r) => r.value)).toEqual(summary.rows.map((r) => r.points));
    expect(done.total).toBe(summary.total);
    expect(done.totalShown).toBe(true);
    expect(done.finished).toBe(true);
  });

  it('lands everything at once when skipped, with the total cue only if it had not slammed yet', () => {
    const timeline = new RewardTimeline(buildRewards(input()));
    timeline.advance(0.7);
    expect(timeline.skip()).toEqual([{ kind: 'total', total: timeline.summary.total }]);
    expect(timeline.finished).toBe(true);
    expect(timeline.view().total).toBe(timeline.summary.total);
    expect(timeline.skip()).toEqual([]);
    const late = new RewardTimeline(buildRewards(input({ parts: clearBonus(41, 150, true) })));
    for (let i = 0; i < 2000; i++) {
      late.advance(1 / 60);
      if (late.view().totalShown) break;
    }
    expect(late.skip()).toEqual([]);
  });

  it('gives a row that earned nothing no ticks, landing straight away', () => {
    const summary = buildRewards(input());
    const cues = play(new RewardTimeline(summary));
    const pickups = summary.rows.findIndex((r) => r.source === 'pickups');
    expect(cues.some((c) => c.kind === 'tick' && c.index === pickups)).toBe(false);
    expect(cues).toContainEqual({ kind: 'rowDone', index: pickups, points: 0 });
  });

  it('takes a few seconds, whatever the level', () => {
    for (const points of [0, 500, 50_000]) {
      const timeline = new RewardTimeline(
        buildRewards(input({ tally: { ...emptyTally(), brickPoints: points, comboPoints: points * 3 } })),
      );
      let t = 0;
      while (!timeline.finished) {
        timeline.advance(1 / 60);
        t += 1 / 60;
      }
      expect(t).toBeGreaterThan(2.5);
      expect(t).toBeLessThan(8);
    }
  });
});
