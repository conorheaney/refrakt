import { authoredEntry, validateWorld, type AuthoredWorld } from '../../src/content/authoredWorlds';
import { Campaign } from '../../src/content/campaign';
import { RecordingWorld, type Recording } from '../../src/gameplay/Replay';
import type { Condition, Skill, Timing } from '../../tools/difficulty/player';
import { simulate, trial, type Batch } from '../../tools/difficulty/simulate';

export type Request = {
  file: AuthoredWorld;
  condition: Condition;
  rounds: number;
  timing?: Timing;
  selection?: { stage: number; skill: Skill };
};
export type Reply = { batch: Batch } | { error: string } | { progress: true };
export type ReplaySeed = { tape: Recording; cleared: boolean };
export type ReplayReply = ReplaySeed | { error: string };

self.onmessage = ({ data }: MessageEvent<Request>) => {
  const { file, condition, rounds, timing, selection } = data;
  try {
    if (selection) {
      // Archived outcomes can differ across JS engines. Label and play the very same browser trial.
      const campaign = new Campaign([authoredEntry(validateWorld(file))]);
      for (let index = 0; index < rounds; index++) {
        const world = new RecordingWorld(campaign);
        trial(world, selection.stage, condition, selection.skill, index, timing);
        self.postMessage({ tape: world.recording, cleared: world.phase === 'cleared' } satisfies ReplaySeed);
      }
      return;
    }
    const batch = simulate(file, condition, rounds, undefined, timing, () => self.postMessage({ progress: true }));
    self.postMessage({ batch });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
