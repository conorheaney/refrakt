import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../src/engine/audio/AudioEngine';

/** Any audio node or param: every property is another stand-in, every call returns one. */
function anything(): unknown {
  const own: Record<PropertyKey, unknown> = {};
  return new Proxy(() => {}, {
    // Read as a number (a param's value), it is 0.
    get: (_t, p) => (p === Symbol.toPrimitive ? () => 0 : p in own ? own[p] : (own[p] = anything())),
    set: (_t, p, v) => {
      own[p] = v;
      return true;
    },
    apply: () => anything(),
  });
}

interface FakeBuffer {
  numberOfChannels: number;
  length: number;
  sampleRate: number;
  duration: number;
  getChannelData(c: number): Float32Array;
}

function buffer(seconds: number, sampleRate = 8000): FakeBuffer {
  const length = Math.round(seconds * sampleRate);
  const data = [new Float32Array(length), new Float32Array(length)];
  return { numberOfChannels: 2, length, sampleRate, duration: seconds, getChannelData: (c) => data[c] };
}

/** A context just real enough for the engine: buffers are real arrays, sources record start and stop. */
function fakeContext() {
  const sources: { buffer: FakeBuffer | null; loop: boolean; stopped: boolean }[] = [];
  const ctx = {
    currentTime: 0,
    sampleRate: 8000,
    state: 'running',
    destination: anything(),
    createBuffer: (channels: number, length: number, sampleRate: number) => {
      const b = buffer(length / sampleRate, sampleRate);
      b.numberOfChannels = channels;
      return b;
    },
    createBufferSource: () => {
      const node = anything() as Record<string, unknown>;
      const record = { buffer: null as FakeBuffer | null, loop: false, stopped: false };
      sources.push(record);
      return new Proxy(node, {
        get: (t, p) =>
          p === 'stop' ? () => (record.stopped = true) : p in record ? record[p as 'loop'] : t[p as string],
        set: (t, p, v) => {
          if (p in record) (record as Record<string, unknown>)[p as string] = v;
          else t[p as string] = v;
          return true;
        },
      });
    },
    decodeAudioData: () => Promise.resolve(buffer(10)),
  };
  for (const kind of ['Gain', 'DynamicsCompressor', 'Delay', 'BiquadFilter', 'StereoPanner', 'Oscillator'])
    (ctx as Record<string, unknown>)[`create${kind}`] = () => anything();
  return { ctx, sources };
}

/** fetch, answering each url only when `respond` is called, so a test can release a clip mid-load. */
function fakeFetch() {
  const pending: { url: string; resolve: () => void }[] = [];
  const fetched: string[] = [];
  vi.stubGlobal(
    'fetch',
    (url: string) =>
      new Promise((resolve) => {
        fetched.push(url);
        pending.push({
          url,
          resolve: () => resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }),
        });
      }),
  );
  const flush = async () => {
    for (const p of pending.splice(0)) p.resolve();
    await new Promise((done) => setTimeout(done, 0));
  };
  return { fetched, flush, pending };
}

describe('AudioEngine recordings', () => {
  let audio: AudioEngine;
  let net: ReturnType<typeof fakeFetch>;
  let sources: ReturnType<typeof fakeContext>['sources'];

  beforeEach(() => {
    net = fakeFetch();
    const fake = fakeContext();
    sources = fake.sources;
    audio = new AudioEngine();
    audio.addSamples({ core: 'core.mp3', drone: 'drone.mp3', hiss: 'hiss.mp3' });
    audio.attach(fake.ctx as unknown as BaseAudioContext);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lets go of the recordings another world used, keeping the ones still wanted', async () => {
    audio.want(['core', 'drone', 'hiss']);
    await net.flush();
    expect(['core', 'drone', 'hiss'].map((n) => audio.hasSample(n))).toEqual([true, true, true]);
    audio.retain(['core', 'hiss']);
    expect(['core', 'drone', 'hiss'].map((n) => audio.hasSample(n))).toEqual([true, false, true]);
    // Wanted again (back in its world), it is fetched again.
    audio.want(['drone']);
    await net.flush();
    expect(audio.hasSample('drone')).toBe(true);
    expect(net.fetched.filter((u) => u === 'drone.mp3').length).toBe(2);
  });

  it('stops a loop of a released recording, and drops its seamless copy', async () => {
    audio.want(['drone']);
    await net.flush();
    audio.setLoop('drone', 0.5);
    const loop = sources.find((s) => s.loop)!;
    expect(loop.stopped).toBe(false);
    const copy = loop.buffer;
    audio.retain([]);
    expect(loop.stopped).toBe(true);
    // Back again: the loop (still asked for) restarts on a fresh copy.
    audio.want(['drone']);
    await net.flush();
    const again = sources.filter((s) => s.loop).at(-1)!;
    expect(again).not.toBe(loop);
    expect(again.stopped).toBe(false);
    expect(again.buffer).not.toBe(copy);
  });

  it('drops a recording that arrives after it was let go', async () => {
    audio.want(['drone']);
    audio.retain([]);
    await net.flush();
    expect(audio.hasSample('drone')).toBe(false);
  });

  it('fetches nothing while muted, and what was wanted once sound is back on', async () => {
    audio.toggleMute();
    audio.want(['core', 'drone']);
    await net.flush();
    expect(net.fetched).toEqual([]);
    audio.retain(['core']);
    audio.toggleMute();
    await net.flush();
    expect(net.fetched).toEqual(['core.mp3']);
    expect(audio.hasSample('core')).toBe(true);
  });
});
