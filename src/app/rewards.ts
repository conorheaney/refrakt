import type { ClearBonus, LevelTally } from '../gameplay/scoring';

/** Where one share of a level's points came from, as the rewards screen lists it. */
export type RewardSource = 'bricks' | 'combo' | 'pickups' | 'clear' | 'time' | 'perfect';

export interface RewardRow {
  readonly source: RewardSource;
  readonly label: string;
  readonly points: number;
}

/** Everything the rewards screen shows after a level is cleared. */
export interface RewardSummary {
  /** Every source, in the order they count up; one that earned nothing shows 0. */
  readonly rows: readonly RewardRow[];
  /** The level's points: every row added up. */
  readonly total: number;
  /** The clear beat the level's best time (not on its first clear). */
  readonly newBestTime: boolean;
  /** The world's last level: Continue goes on to the victory screen. */
  readonly final: boolean;
}

export interface RewardInput {
  readonly tally: LevelTally;
  readonly parts: ClearBonus;
  readonly newBestTime: boolean;
  readonly final: boolean;
}

/**
 * The rows of a cleared level, in the order they count up: what play earned, then what the clear paid. Every source
 * is listed, those that earned nothing at 0, so the player sees what they missed.
 */
export function buildRewards(input: RewardInput): RewardSummary {
  const { tally, parts } = input;
  const rows: RewardRow[] = [
    { source: 'bricks', label: 'Bricks', points: tally.brickPoints },
    { source: 'combo', label: 'Combo', points: tally.comboPoints },
    { source: 'pickups', label: 'Power-ups', points: tally.pickups },
    { source: 'clear', label: 'Clear', points: parts.clear },
    { source: 'time', label: 'Time', points: parts.time },
    { source: 'perfect', label: 'Flawless', points: parts.perfect },
  ];
  return {
    rows,
    total: rows.reduce((sum, row) => sum + row.points, 0),
    newBestTime: input.newBestTime,
    final: input.final,
  };
}

/** A moment in the count for the sound to mark. */
export type RewardCue =
  | { readonly kind: 'open' }
  /**
   * A row's turn: its colour comes up, ready to count. Its number starts counting `countIn` seconds later and
   * counts for `countFor` (0: it earned nothing, and lands straight away).
   */
  | { readonly kind: 'row'; readonly index: number; readonly countIn: number; readonly countFor: number }
  /** A row's number ticks up; `progress` 0-1 through its count. */
  | { readonly kind: 'tick'; readonly index: number; readonly progress: number }
  /** A row lands on its value (`points` 0: it earned nothing). */
  | { readonly kind: 'rowDone'; readonly index: number; readonly points: number }
  /** The level total slams in. */
  | { readonly kind: 'total'; readonly total: number }
  /** The new-best-time stamp lands. */
  | { readonly kind: 'stamp' };

/** How far the count has got, for drawing it. */
export interface RewardView {
  /** `shown`: the row's turn has come (it is lit); `done`: it has landed on its points. */
  readonly rows: readonly { readonly shown: boolean; readonly value: number; readonly done: boolean }[];
  /** The level total once it has slammed in; 0 until then (it is not counted up with the rows). */
  readonly total: number;
  readonly totalShown: boolean;
  /** The new-best-time stamp has landed. */
  readonly best: boolean;
  /** Everything has landed: the next press continues. */
  readonly finished: boolean;
}

/** Seconds before the first row's turn (the panel opening, every row at 0). */
const OPEN = 0.45;
/** From a row's colour coming up to its number starting to count. */
const LEAD = 0.12;
/** Between one row landing and the next one's turn. */
const GAP = 0.04;
/** From the last row landing to the total's slam, and from the slam to the stamp. */
const SLAM = 0.3;
const STAMP = 0.4;
/** Ticks per second while a row counts. */
const TICK_RATE = 40;

/** Seconds a row of `points` counts for: bigger numbers take a little longer, never long (a quick jingle up). */
export function countTime(points: number): number {
  if (points <= 0) return 0;
  return Math.min(0.28, Math.max(0.12, 0.03 + 0.055 * Math.log10(points)));
}

function easeOut(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

/**
 * The rewards count as a timeline: every row shows 0 from the start, then each lights up and counts up in turn, then the total slams in and a new best
 * time stamps down. Advanced by the flow every frame; `skip` lands everything at once. Rendering and sound only follow it, so it
 * runs (and is tested) without a browser.
 */
export class RewardTimeline {
  private time = 0;
  private readonly starts: number[] = [];
  private readonly ends: number[] = [];
  private readonly slamAt: number;
  /** When the new-best-time stamp lands (Infinity: there is none). */
  private readonly stampAt: number;
  private readonly endAt: number;
  /** The row that last ticked, and its last tick (TICK_RATE a second). */
  private tickRow = -1;
  private lastTick = -1;
  private skipped = false;

  constructor(readonly summary: RewardSummary) {
    let t = OPEN;
    for (const row of summary.rows) {
      this.starts.push(t);
      const end = t + LEAD + countTime(row.points);
      this.ends.push(end);
      t = end + GAP;
    }
    this.slamAt = t - GAP + SLAM;
    this.stampAt = summary.newBestTime ? this.slamAt + STAMP : Infinity;
    this.endAt = (summary.newBestTime ? this.stampAt : this.slamAt) + 0.25;
  }

  get finished(): boolean {
    return this.skipped || this.time >= this.endAt;
  }

  /** Moves the count on by `dt` seconds; returns the moments it passed, in order. */
  advance(dt: number): RewardCue[] {
    if (this.finished) return [];
    const from = this.time;
    const to = (this.time += dt);
    const cues: RewardCue[] = [];
    const passed = (at: number): boolean => at > from && at <= to;
    if (from === 0) cues.push({ kind: 'open' });
    this.summary.rows.forEach((row, index) => {
      if (passed(this.starts[index]))
        cues.push({ kind: 'row', index, countIn: LEAD, countFor: this.ends[index] - this.starts[index] - LEAD });
      const countFrom = this.starts[index] + LEAD;
      const end = this.ends[index];
      if (row.points > 0 && to > countFrom && from < end) {
        const tick = Math.floor((Math.min(to, end) - countFrom) * TICK_RATE);
        if (tick > this.lastTick || index !== this.tickRow) {
          this.tickRow = index;
          this.lastTick = tick;
          cues.push({ kind: 'tick', index, progress: Math.min(1, (to - countFrom) / (end - countFrom)) });
        }
      }
      if (passed(end)) cues.push({ kind: 'rowDone', index, points: row.points });
    });
    if (passed(this.slamAt)) cues.push({ kind: 'total', total: this.summary.total });
    if (passed(this.stampAt)) cues.push({ kind: 'stamp' });
    return cues;
  }

  /** Lands everything now (the player is in a hurry); returns the total's cue if it had not landed yet. */
  skip(): RewardCue[] {
    if (this.finished) return [];
    const slammed = this.time >= this.slamAt;
    this.skipped = true;
    return slammed ? [] : [{ kind: 'total', total: this.summary.total }];
  }

  view(): RewardView {
    const all = this.skipped;
    const rows = this.summary.rows.map((row, i) => {
      const countFrom = this.starts[i] + LEAD;
      const span = this.ends[i] - countFrom;
      const p = all
        ? 1
        : span > 0
          ? Math.min(1, Math.max(0, (this.time - countFrom) / span))
          : this.time >= countFrom
            ? 1
            : 0;
      return {
        shown: all || this.time >= this.starts[i],
        value: Math.round(row.points * easeOut(p)),
        done: all || this.time >= this.ends[i],
      };
    });
    const totalShown = all || this.time >= this.slamAt;
    return {
      rows,
      total: totalShown ? this.summary.total : 0,
      totalShown,
      best: this.summary.newBestTime && (all || this.time >= this.stampAt),
      finished: this.finished,
    };
  }
}
