import { authoredEntry, validateWorld, type AuthoredWorld } from '../../src/content/authoredWorlds';
import { Campaign } from '../../src/content/campaign';
import { RecordingWorld, type Recording } from '../../src/gameplay/Replay';
import { STANDARD, type Condition, type Timing } from '../../tools/difficulty/player';
import { simulate, trial, type Batch } from '../../tools/difficulty/simulate';
import { traceRecording, traceRun, type Trace } from './runTrace';

export type Request =
  | {
      file: AuthoredWorld;
      condition: Condition;
      rounds: number;
      /** The first attempt's number, for a run made in parts. */
      first?: number;
      timing?: Timing;
      /** The levels to simulate, or the one level to record every attempt at. */
      stages?: number[];
      record?: number;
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
    const { file, condition, rounds, first, stages, timing, record } = data;
    if (record !== undefined) {
      // Archived outcomes can differ across JS engines. Label and play the very same browser trial.
      const campaign = new Campaign([authoredEntry(validateWorld(file))]);
      for (let index = 0; index < rounds; index++) {
        const world = new RecordingWorld(campaign);
        let attempt: ReturnType<typeof traceRun> | undefined;
        world.events.on('levelLoaded', () => (attempt = traceRun(world, () => world.recording.ticks)));
        trial(world, record, condition, STANDARD, index, timing, () => attempt?.step());
        self.postMessage({ tape: world.recording, trace: attempt!.finish() } satisfies ReplaySeed);
      }
      return;
    }
    const batch = simulate(file, condition, rounds, stages, timing, [STANDARD], first);
    self.postMessage({ batch });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
