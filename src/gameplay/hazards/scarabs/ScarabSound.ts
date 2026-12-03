import type { EventBus } from '../../../engine/core/EventBus';
import type { GameEvents } from '../../events';
import type { HazardSound, SoundKit } from '../hazardSounds';
import scarabCrunch from './sfx/scarab-crunch.wav';

/**
 * Scarabs' sound (gameplay/hazards/scarabs/scarabs.ts): dry chitinous clicks and skitters, synthesised, and a recorded
 * crunch when one is crushed (falling back to a synthesised one until it has loaded).
 */
export class ScarabSound implements HazardSound {
  static readonly samples = { scarabCrunch };

  constructor(kit: SoundKit, events: EventBus<GameEvents>) {
    const audio = kit.audio;
    const skitter = (pan: number, count: number, vol: number, gap: number): void => {
      const t = audio.context!.currentTime;
      for (let i = 0; i < count; i++) {
        audio.noise({
          dur: 0.012,
          vol: vol * (0.6 + Math.random() * 0.4),
          filterType: 'bandpass',
          filter: 3200 + Math.random() * 2600,
          pan,
          when: t + i * gap * (0.6 + Math.random() * 0.8),
        });
      }
    };
    events.on('scarabWarn', ({ x }) => {
      if (!kit.gate('scarabWarn', 0.3)) return;
      const pan = kit.pan(x);
      // Clicking from behind the stone, and a soft hiss of sand.
      skitter(pan, 14, 0.07, 0.05);
      audio.noise({ dur: 0.8, vol: 0.04, filterType: 'bandpass', filter: 5000, endFilter: 2500, pan });
    });
    events.on('scarabEmerge', ({ x }) => {
      if (kit.gate('scarabEmerge', 0.08)) skitter(kit.pan(x), 5, 0.06, 0.03);
    });
    events.on('scarabCling', ({ x }) => {
      if (!kit.gate('scarabCling', 0.06)) return;
      const pan = kit.pan(x);
      audio.noise({ dur: 0.03, vol: 0.14, filterType: 'bandpass', filter: 1800, pan });
      audio.tone({ freq: 340, endFreq: 260, dur: 0.12, vol: 0.06, type: 'triangle', pan });
      skitter(pan, 4, 0.05, 0.025);
    });
    events.on('scarabCrushed', ({ x }) => {
      if (!kit.gate('scarabCrushed', 0.05)) return;
      const pan = kit.pan(x);
      // The shell cracking and giving way (recorded; pitched a little differently each time), with a soft
      // whump of dust bursting out under it.
      audio.noise({ dur: 0.4, vol: 0.05, filterType: 'lowpass', filter: 900, endFilter: 250, pan });
      if (audio.sample('scarabCrunch', { vol: 0.8, pan, rate: 0.92 + Math.random() * 0.16 })) return;
      // Synthesised fallback: a sharp crunch over a short dull thud.
      audio.noise({ dur: 0.06, vol: 0.18, filterType: 'bandpass', filter: 2600, endFilter: 900, pan });
      audio.tone({ freq: 180, endFreq: 70, dur: 0.12, vol: 0.08, type: 'triangle', pan });
    });
    events.on('scarabLeap', ({ x, fly, time }) => {
      if (!kit.gate('scarabLeap', 0.05)) return;
      const pan = kit.pan(x);
      if (!fly) {
        // A scrabble of feet and a quick flick off the floor.
        skitter(pan, 3, 0.05, 0.015);
        audio.noise({ dur: 0.09, vol: 0.05, filterType: 'bandpass', filter: 2400, endFilter: 4200, pan });
        return;
      }
      // The wing cases click open, then the low drone of the wings, two close tones beating against each other
      // and swelling as it comes closer.
      audio.noise({ dur: 0.02, vol: 0.12, filterType: 'bandpass', filter: 3800, pan });
      const t = audio.context!.currentTime + 0.12;
      const dur = time + 0.35;
      audio.tone({
        freq: 118,
        endFreq: 132,
        dur,
        vol: 0.035,
        type: 'sawtooth',
        attack: 0.08,
        filter: 900,
        pan,
        when: t,
      });
      audio.tone({
        freq: 123,
        endFreq: 128,
        dur,
        vol: 0.03,
        type: 'sawtooth',
        attack: 0.1,
        filter: 1300,
        pan,
        when: t,
      });
      audio.noise({ dur, vol: 0.025, filterType: 'bandpass', filter: 260, pan, when: t });
    });
    events.on('scarabLand', ({ x, fly }) => {
      if (!kit.gate('scarabLand', 0.05)) return;
      const pan = kit.pan(x);
      // A light thump of shell on sand, then feet finding their grip.
      audio.tone({ freq: 210, endFreq: 120, dur: 0.07, vol: 0.05, type: 'triangle', pan });
      audio.noise({ dur: 0.12, vol: 0.05, filterType: 'bandpass', filter: 1600, endFilter: 700, pan });
      skitter(pan, fly ? 5 : 3, 0.04, 0.03);
    });
    events.on('scarabBuzz', ({ x, time, depth }) => {
      if (!kit.gate('scarabBuzz', 0.05)) return;
      // A droning buzz that swoops in pitch with each turn, faint out in the distance.
      const pan = kit.pan(x);
      const near = 1 - 0.75 * depth;
      const dur = time + 0.12;
      const f = 125 + Math.random() * 45;
      const to = f * (0.85 + Math.random() * 0.35);
      audio.tone({ freq: f, endFreq: to, dur, vol: 0.03 * near, type: 'sawtooth', attack: 0.04, filter: 1100, pan });
      audio.tone({
        freq: f * 1.04,
        endFreq: to * 1.03,
        dur,
        vol: 0.025 * near,
        type: 'sawtooth',
        attack: 0.05,
        filter: 1500,
        pan,
      });
    });
    events.on('scarabSwatted', ({ x }) => {
      if (!kit.gate('scarabSwatted', 0.05)) return;
      const pan = kit.pan(x);
      audio.noise({ dur: 0.04, vol: 0.16, filterType: 'bandpass', filter: 2600, pan });
      audio.tone({ freq: 240, endFreq: 90, dur: 0.35, vol: 0.05, type: 'sawtooth', filter: 900, pan });
    });
    events.on('scarabBump', ({ x }) => {
      if (kit.gate('scarabBump', 0.05))
        audio.noise({ dur: 0.025, vol: 0.1, filterType: 'bandpass', filter: 3000, pan: kit.pan(x) });
    });
    events.on('scarabScared', ({ x }) => {
      if (!kit.gate('scarabScared', 0.1)) return;
      const pan = kit.pan(x);
      skitter(pan, 10, 0.08, 0.02);
      audio.noise({ dur: 0.35, vol: 0.08, filterType: 'bandpass', filter: 1200, endFilter: 400, pan });
      audio.tone({ freq: 660, endFreq: 990, dur: 0.18, vol: 0.05, type: 'triangle', pan });
    });
  }
}
