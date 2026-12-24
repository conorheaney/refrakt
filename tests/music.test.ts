import { expect, it } from 'vitest';
import type { AudioEngine, NoiseOptions, ToneOptions } from '../src/engine/audio/AudioEngine';
import { Music } from '../src/app/audio/Music';
import { MUSIC_TRACKS, type MusicTrackId } from '../src/content/musicTracks';
import verdantHollow from '../public/worlds/verdant-hollow.json';
import jungleRuins from '../public/worlds/jungle-ruins.json';
import pharoughsTomb from '../public/worlds/pharoughs-tomb.json';
import sunkenCitadel from '../public/worlds/sunken-citadel.json';
import { createWorld, validateWorld } from '../src/content/authoredWorlds';

/** Runs `seconds` of a track at full intensity against a fake engine and returns what it scheduled. */
function render(track: MusicTrackId, seconds = 8): { tones: ToneOptions[]; noises: NoiseOptions[] } {
  const tones: ToneOptions[] = [];
  const noises: NoiseOptions[] = [];
  const context = { state: 'running', currentTime: 0 };
  const audio = {
    context,
    tone: (o: ToneOptions) => tones.push(o),
    noise: (o: NoiseOptions) => noises.push(o),
  } as unknown as AudioEngine;
  const music = new Music(audio);
  music.track = track;
  music.mode = 'game';
  music.setIntensity(1);
  for (let t = 0; t < seconds; t += 1 / 60) {
    context.currentTime = t;
    music.update();
  }
  return { tones, noises };
}

it('plays distinct, well-formed forest, jungle, crystal and desert tracks', () => {
  const forest = render('forest');
  const space = render('space');
  const jungle = render('jungle');
  const crystal = render('crystal');
  const desert = render('desert');
  const abyss = render('abyss');
  for (const result of [forest, space, jungle, crystal, desert, abyss]) {
    expect(result.tones.length).toBeGreaterThan(50);
    for (const o of result.tones) {
      expect(Number.isFinite(o.freq) && o.freq > 20 && o.freq < 8000).toBe(true);
      expect(o.vol).toBeLessThanOrEqual(0.5);
      expect(o.bus === 'music' || o.bus === 'echo').toBe(true);
    }
  }
  // Each track has its own sound, not a re-skin of another.
  const signature = (r: typeof space) => JSON.stringify(r.tones.slice(0, 40).map((o) => [o.type, Math.round(o.freq)]));
  expect(
    new Set([
      signature(space),
      signature(forest),
      signature(jungle),
      signature(crystal),
      signature(desert),
      signature(abyss),
    ]).size,
  ).toBe(6);
  // Crystal keeps time with ice chimes: a ringing bell on every beat at 132 BPM.
  const chimes = crystal.tones.filter((o) => o.type === 'sine' && o.dur === 0.6);
  expect(chimes.length).toBeGreaterThan(8);
  for (let i = 1; i < chimes.length; i++) expect(chimes[i].when! - chimes[i - 1].when!).toBeCloseTo(60 / 132, 2);
  // Forest stays soft (sine/triangle only); jungle carries a sawtooth brass lead.
  expect(forest.tones.every((o) => o.type === undefined || o.type === 'sine' || o.type === 'triangle')).toBe(true);
  expect(
    jungle.tones.some((o) => o.type === 'sawtooth' && o.bus === 'music' && (o.attack ?? 0) > 0.03 && o.dur < 2),
  ).toBe(true);
});

it('stores the chosen track in a world and keeps it through validation', () => {
  const data = createWorld('music-test');
  expect(data.world.music).toBeUndefined();
  data.world = { ...data.world, music: 'forest' };
  expect(validateWorld(data).world.music).toBe('forest');
  expect(() => validateWorld({ ...data, world: { ...data.world, music: 'disco' } })).toThrow('Unsupported music track');
  expect(MUSIC_TRACKS.map((track) => track.id)).toEqual(['space', 'forest', 'jungle', 'crystal', 'desert', 'abyss']);
});

it('gives the forest, jungle, tomb and citadel campaigns their own tracks', () => {
  expect(validateWorld(verdantHollow).world.music).toBe('forest');
  expect(validateWorld(jungleRuins).world.music).toBe('jungle');
  expect(validateWorld(pharoughsTomb).world.music).toBe('desert');
  expect(validateWorld(sunkenCitadel).world.music).toBe('abyss');
});

it('plays the abyss in threes, its sixteen-bar song coming round again only after both halves', () => {
  const step = 60 / 136 / 3;
  const { tones } = render('abyss', step * 12 * 33);
  const start = tones[0].when!;
  const at = (o: ToneOptions) => Math.round((o.when! - start) / step);
  // The great drum falls on the first and third beats of every bar of twelve.
  const drums = tones.filter((o) => o.freq === 128 && o.vol > 0.3).map(at);
  expect(drums.slice(0, 6)).toEqual([...drums.slice(0, 6).keys()].map((i) => drums[0] + i * 6));
  // The harp's notes, bar by bar: the second time through is the first again, and its halves differ.
  const harp = tones.filter((o) => o.type === 'triangle' && o.dur === 0.75);
  const notes = (from: number, bars: number) =>
    harp.filter((o) => at(o) >= from * 12 && at(o) < (from + bars) * 12).map((o) => Math.round(o.freq));
  expect(notes(1, 8)).toEqual(notes(17, 8));
  expect(notes(1, 8)).not.toEqual(notes(9, 8));
});
