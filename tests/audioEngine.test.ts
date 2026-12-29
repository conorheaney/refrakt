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
  const sources: {
    buffer: FakeBuffer | null;
    loop: boolean;
    loopStart: number;
    loopEnd: number;
    offset: number;
    stopped: boolean;
  }[] = [];
  const decoded: FakeBuffer[] = [];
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
      const record = {
        buffer: null as FakeBuffer | null,
        loop: false,
        loopStart: 0,
        loopEnd: 0,
        offset: 0,
        stopped: false,
      };
      sources.push(record);
      const start = (_when: number, offset = 0) => (record.offset = offset);
      return new Proxy(node, {
        get: (t, p) =>
          p === 'stop'
            ? () => (record.stopped = true)
            : p === 'start'
              ? start
              : p in record
                ? record[p as 'loop']
                : t[p as string],
        set: (t, p, v) => {
          if (p in record) (record as Record<string, unknown>)[p as string] = v;
          else t[p as string] = v;
          return true;
        },
      });
    },
    // Each decoded clip is 10 s whose every frame holds its own index, so a blend can be traced.
    decodeAudioData: () => {
      const b = buffer(10);
      for (let c = 0; c < 2; c++) b.getChannelData(c).forEach((_, i, d) => (d[i] = i));
      decoded.push(b);
      return Promise.resolve(b);
    },
  };
  for (const kind of ['Gain', 'DynamicsCompressor', 'Delay', 'BiquadFilter', 'StereoPanner', 'Oscillator'])
    (ctx as Record<string, unknown>)[`create${kind}`] = () => anything();
  return { ctx, sources, decoded };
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

describe('AudioEngine start', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** The page's AudioContext, counting those made and noting what each is told to do. */
  function stubContext(state: 'running' | 'suspended') {
    const calls: string[] = [];
    vi.stubGlobal('AudioContext', function () {
      calls.push('create');
      return Object.assign(fakeContext().ctx, {
        state,
        suspend: () => Promise.resolve(calls.push('suspend')),
        resume: () => Promise.resolve(calls.push('resume')),
      });
    });
    return calls;
  }

  it('is made ready while the game loads, and stays silent until the first gesture', () => {
    // As in the desktop app, where a new context runs at once.
    const calls = stubContext('running');
    const audio = new AudioEngine();
    audio.prepare();
    expect(calls).toEqual(['create', 'suspend']);
    audio.unlock();
    expect(calls).toEqual(['create', 'suspend', 'resume']);
  });

  it('does not start sounding because the page was hidden and shown before any gesture', () => {
    const calls = stubContext('suspended');
    const audio = new AudioEngine();
    audio.prepare();
    audio.setSuspended(true);
    audio.setSuspended(false);
    expect(calls).not.toContain('resume');
    audio.unlock();
    audio.setSuspended(false);
    expect(calls.filter((c) => c === 'resume')).toHaveLength(2);
  });

  it('is made by the gesture itself if it was not made ready', () => {
    const calls = stubContext('suspended');
    new AudioEngine().unlock();
    expect(calls).toEqual(['create', 'resume']);
  });
});

describe('AudioEngine recordings', () => {
  let audio: AudioEngine;
  let net: ReturnType<typeof fakeFetch>;
  let sources: ReturnType<typeof fakeContext>['sources'];
  let decoded: ReturnType<typeof fakeContext>['decoded'];
  let ctx: Record<string, unknown>;

  beforeEach(() => {
    net = fakeFetch();
    const fake = fakeContext();
    ctx = fake.ctx as unknown as Record<string, unknown>;
    sources = fake.sources;
    decoded = fake.decoded;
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

  it('loops a recording seamlessly without copying it: blended in place, between loop points', async () => {
    audio.want(['drone']);
    await net.flush();
    audio.setLoop('drone', 0.5);
    const loop = sources.find((s) => s.loop)!;
    const clip = decoded[0];
    // No second buffer: the loop plays the decoded clip itself.
    expect(loop.buffer).toBe(clip);
    const sr = clip.sampleRate;
    const trim = Math.floor(0.06 * sr);
    const xf = Math.floor(1.5 * sr);
    const length = clip.length - 2 * trim - xf;
    expect(loop.loopStart).toBeCloseTo(trim / sr, 9);
    expect(loop.loopEnd).toBeCloseTo((trim + length) / sr, 9);
    expect(loop.offset).toBeGreaterThanOrEqual(loop.loopStart);
    expect(loop.offset).toBeLessThan(loop.loopEnd);
    // The loop's first frame is wholly the tail it carries on from, the blend is an equal-power mix all the way, and
    // past it the clip is untouched.
    const d = clip.getChannelData(1);
    expect(d[trim]).toBeCloseTo(trim + length, 3);
    let worst = 0;
    for (let i = 0; i < xf; i++) {
      const a = ((i / xf) * Math.PI) / 2;
      const mix = (trim + i) * Math.sin(a) + (trim + length + i) * Math.cos(a);
      worst = Math.max(worst, Math.abs(d[trim + i] / mix - 1));
    }
    // Below what 24-bit audio can hold.
    expect(worst).toBeLessThan(2 ** -23);
    expect(d[trim + xf]).toBe(trim + xf);
    // Played again, it is not blended twice.
    audio.setLoop('drone', 0);
    audio.setLoop('drone', 0.5);
    expect(d[trim]).toBeCloseTo(trim + length, 3);
  });

  it('makes a loop asked for in silence ready as its recording loads, not when it is first heard', async () => {
    audio.setLoop('drone', 0);
    audio.want(['core', 'drone']);
    await net.flush();
    const trim = Math.floor(0.06 * 8000);
    const [core, drone] = decoded.map((clip) => clip.getChannelData(0)[trim]);
    expect(drone).not.toBe(trim);
    expect(sources.some((s) => s.loop)).toBe(false);
    // One never asked to loop is left as it was recorded.
    expect(core).toBe(trim);
  });

  it('fades a loop in from silence, not down from full volume', async () => {
    audio.want(['drone']);
    await net.flush();
    // As in a browser: a value just scheduled cannot be read back yet, so a new gain still reads 1.
    const starts: number[] = [];
    ctx.createGain = () => {
      const gain = {
        value: 1,
        cancelScheduledValues: () => {},
        setValueAtTime: () => {},
        linearRampToValueAtTime: () => starts.push(gain.value),
      };
      return { gain, connect: () => {}, disconnect: () => {} };
    };
    audio.setLoop('drone', 0.5);
    expect(starts.length).toBe(1);
    expect(starts[0]).toBeLessThan(0.001);
  });

  it('stops a loop of a released recording, and restarts it when the recording is back', async () => {
    audio.want(['drone']);
    await net.flush();
    audio.setLoop('drone', 0.5);
    const loop = sources.find((s) => s.loop)!;
    audio.retain([]);
    expect(loop.stopped).toBe(true);
    // Back again: the loop (still asked for) restarts on the newly decoded clip.
    audio.want(['drone']);
    await net.flush();
    const again = sources.filter((s) => s.loop).at(-1)!;
    expect(again).not.toBe(loop);
    expect(again.stopped).toBe(false);
    expect(again.buffer).toBe(decoded.at(-1));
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
