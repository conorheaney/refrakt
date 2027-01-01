import type { PowerUpKind } from './types';
import { World, type StepInput } from './World';
import { SIM } from './config';

export type Recording = {
  version: 1;
  stage: number;
  time: number;
  score: number;
  lives: number;
  combos: number;
  paddle: number;
  seeds: number[];
  loadout: readonly PowerUpKind[] | null;
  /** The level's own drops that had already come, on an earlier try. */
  spent?: readonly PowerUpKind[];
  /** How many of each kind had dropped this run as the level began. Absent: from before there were limits. */
  dropped?: number[];
  ticks: number;
  changes: [number, number | null, number, boolean][];
};

/** Used only for editor recordings. Start before level loading consumes any random numbers. */
export class RecordingWorld extends World {
  recording!: Recording;
  override loadLevel(stage: number) {
    this.recording = {
      version: 1,
      stage,
      time: this.time,
      score: this.score,
      lives: this.lives,
      combos: this.combosCompleted,
      paddle: this.paddle.x,
      seeds: [this.rng.snapshot(), this.hazardRng.snapshot(), this.ambienceRng.snapshot()],
      loadout: null,
      spent: this.spentDrops,
      dropped: [...this.powerUps.runDrops],
      ticks: 0,
      changes: [],
    };
    super.loadLevel(stage);
  }
  override setLoadout(kinds: readonly PowerUpKind[] | null) {
    if (this.recording) this.recording.loadout = kinds;
    super.setLoadout(kinds);
  }
  override step(dt: number, input: StepInput) {
    const t = this.recording;
    const prev = t.changes.at(-1);
    if (!prev || input.targetX !== prev[1] || input.axis !== prev[2] || input.action !== prev[3])
      t.changes.push([t.ticks, input.targetX, input.axis, input.action]);
    t.ticks++;
    super.step(dt, input);
  }
}

/** Playback owns its own campaign and advances only with recorded inputs. */
export class ReplayWorld extends World {
  tick = 0;
  private cursor = 0;
  private tape!: Recording;
  private input: StepInput = { targetX: null, axis: 0, action: false };
  begin(t: Recording) {
    if (t.version !== 1 || !this.campaign.levels[t.stage] || !t.changes.length || t.changes[0][0] !== 0)
      throw Error('Incompatible recording');
    this.tick = this.cursor = 0;
    this.tape = t;
    this.rng.seed(t.seeds[0]);
    this.hazardRng.seed(t.seeds[1]);
    this.ambienceRng.seed(t.seeds[2]);
    this.time = t.time;
    this.score = t.score;
    this.lives = t.lives;
    this.combosCompleted = t.combos;
    this.paddle.x = this.paddle.px = t.paddle;
    this.spentDrops = t.spent ?? [];
    this.powerUps.unlimited = !t.dropped;
    this.powerUps.runDrops.set(t.dropped ?? []);
    this.loadLevel(t.stage);
    this.setLoadout(t.loadout);
  }
  advance() {
    if (this.tick >= this.tape.ticks) return;
    const change = this.tape.changes[this.cursor];
    if (change?.[0] === this.tick) {
      this.input = { targetX: change[1], axis: change[2], action: change[3] };
      this.cursor++;
    }
    this.step(SIM.step, this.input);
    this.tick++;
  }
}
