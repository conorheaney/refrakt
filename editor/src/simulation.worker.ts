import { authoredEntry, validateWorld, type AuthoredWorld } from '../../src/content/authoredWorlds';
import { Campaign } from '../../src/content/campaign';
import { RecordingWorld, type Recording } from '../../src/gameplay/Replay';
import type { Condition, Skill, Timing } from '../../tools/difficulty/player';
import { simulate, trial, type Batch } from '../../tools/difficulty/simulate';
import { traceRecording, traceRun, type Trace } from './runTrace';

export type Request =
  | {
      file: AuthoredWorld;
      condition: Condition;
      rounds: number;
      timing?: Timing;
      /** The levels to simulate, or the one level and skill to record every attempt of. */
      stages?: number[];
      selection?: { stage: number; skill: Skill };
    }
  | { file: AuthoredWorld; tape: Recording };
export type Reply = { batch: Batch } | { error: string };
export type ReplaySeed = { tape: Recording; trace: Trace };
export type ReplayReply = ReplaySeed | { error: string };

self.onmessage = ({ data }: MessageEvent<Request>) => {
  try {
    if ('tape' in data) {
      const { file, tape } = data;
      self.postMessage({ tape, trace: traceRecording(validateWorld(file), tape) } satisfies ReplaySeed);
      return;
    }
    const { file, condition, rounds, stages, timing, selection } = data;
    if (selection) {
      // Archived outcomes can differ across JS engines. Label and play the very same browser trial.
      const campaign = new Campaign([authoredEntry(validateWorld(file))]);
      for (let index = 0; index < rounds; index++) {
        const world = new RecordingWorld(campaign);
        let attempt: ReturnType<typeof traceRun> | undefined;
        world.events.on('levelLoaded', () => (attempt = traceRun(world, () => world.recording.ticks)));
        trial(world, selection.stage, condition, selection.skill, index, timing, () => attempt?.step());
        self.postMessage({ tape: world.recording, trace: attempt!.finish() } satisfies ReplaySeed);
      }
      return;
    }
    const batch = simulate(file, condition, rounds, stages, timing);
    self.postMessage({ batch });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
