import { describe, expect, it } from 'vitest';
import { comboPayoutCue, comboStartCue } from '../src/app/audio/cues/combo';
import { glass, majorNote, panOf } from '../src/app/audio/cues/kit';
import { refraktBurstCue } from '../src/app/audio/cues/refrakt';
import type { AudioEngine } from '../src/engine/audio/AudioEngine';
import { FIELD } from '../src/gameplay/config';
import { COMBO_PAYOUT } from '../src/gameplay/moments';
import { FakeAudio } from './support/fakeAudio';

const engine = (audio: FakeAudio) => audio as unknown as AudioEngine;

describe('sound cues, on their own', () => {
  it('starts a combo with a thud, a drop, a hiss, a twelve-voice stab and three glass notes', () => {
    const audio = new FakeAudio();
    comboStartCue(engine(audio), 0);
    const count = (kind: string) => audio.played.filter((p) => p === kind).length;
    expect(count('sample')).toBe(1);
    expect(count('noise')).toBe(1);
    expect(count('swell')).toBe(12);
    expect(count('tone')).toBe(1 + 3 * 2); // the drop, then each glass note with its partial
  });

  it('lands the payout as its number lands, and says when it has rung out', () => {
    const audio = new FakeAudio();
    audio.context.currentTime = 3;
    expect(comboPayoutCue(engine(audio), 6)).toBeCloseTo(3 + COMBO_PAYOUT.countUp + 0.24);
  });

  it("climbs Refrakt's chimes a step with each brick, and holds at the top", () => {
    const pitch = (streak: number) => {
      const audio = new FakeAudio();
      refraktBurstCue(engine(audio), streak, 0);
      return audio.tones[0];
    };
    expect(pitch(1)).toBeGreaterThan(pitch(0));
    expect(pitch(5)).toBeCloseTo(pitch(0) * 2); // five steps: an octave
    expect(pitch(20)).toBe(pitch(14));
  });

  it('places the field in stereo, and strikes glass with its upper partial', () => {
    expect(panOf(0)).toBe(0);
    expect(panOf(FIELD.halfWidth)).toBeCloseTo(0.6);
    expect(panOf(-3 * FIELD.halfWidth)).toBe(-0.6);
    expect(majorNote(5, 440)).toBeCloseTo(880);
    const audio = new FakeAudio();
    glass(engine(audio), 440, 0.1, 2, 0);
    expect(audio.tones).toEqual([440, 440 * 2.01]);
    expect(audio.toneTimes).toEqual([2, 2]);
  });
});
