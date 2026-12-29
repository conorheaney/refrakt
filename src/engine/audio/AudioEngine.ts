export type Bus = 'sfx' | 'music' | 'echo' | 'ambience';

export interface ToneOptions {
  freq: number;
  /** Glide target; omitted for a steady pitch. */
  endFreq?: number;
  type?: OscillatorType;
  dur: number;
  vol: number;
  attack?: number;
  pan?: number;
  /** Absolute AudioContext start time; defaults to now. */
  when?: number;
  /** Low-pass cutoff in Hz. */
  filter?: number;
  bus?: Bus;
}

export interface NoiseOptions {
  dur: number;
  vol: number;
  filterType?: BiquadFilterType;
  filter?: number;
  endFilter?: number;
  pan?: number;
  when?: number;
  bus?: Bus;
}

export interface SampleOptions {
  vol: number;
  pan?: number;
  /** Absolute AudioContext start time; defaults to now. */
  when?: number;
  /** Playback rate: below 1 is slower and deeper. */
  rate?: number;
  /** Seconds into the clip to start from. */
  offset?: number;
  /** Stop (with a short fade) after this many seconds of the clip. */
  dur?: number;
  /** Fade in and out over these many seconds instead of starting at full volume (with `dur`, for fadeOut). */
  fadeIn?: number;
  fadeOut?: number;
  /** Low-pass cutoff in Hz. */
  filter?: number;
  /**
   * Movement over the clip (or over `dur` when given): the pan glides from `pan` to `panTo`, and the low-pass
   * cutoff glides from `filter` up to `filterPeak` at the middle and back down. Used for gusts of wind.
   */
  panTo?: number;
  filterPeak?: number;
  /** 'sfx' (default) or 'ambience' (rain, snow, dust, fog and other background sound). */
  bus?: 'sfx' | 'ambience';
}

/** A running noise band from `AudioEngine.noiseBed`. */
export interface NoiseBed {
  /** Glide to `vol` over about `ramp` seconds. */
  setLevel(vol: number, ramp?: number): void;
  /** Fade out over `fade` seconds and release it. */
  stop(fade?: number): void;
}

/** Crossfade length when a recording is turned into a seamless loop (see `setLoop`). */
const LOOP_CROSSFADE = 1.5;
/** The music's low-pass when nothing muffles it (Hz): above hearing, so it changes nothing. */
const MUSIC_OPEN = 20000;

/** A looped sample, blended so that its stretch from `start` to `end` (seconds) repeats with no seam. */
interface LoopRegion {
  buffer: AudioBuffer;
  start: number;
  end: number;
}

interface LoopState {
  /** Volume wanted; 0 means stopped (or stopping). */
  vol: number;
  fade: number;
  bus: 'sfx' | 'ambience';
  /** Stereo position, -1 (left) to 1 (right). */
  pan: number;
  src: AudioBufferSourceNode | null;
  gain: GainNode | null;
  panner: StereoPannerNode | null;
}

/**
 * Thin Web Audio wrapper. Most sound in Refrakt is synthesised at runtime; a few recorded effects
 * (listed in src/app/audio/samples.ts) are registered with `addSamples` and decoded once the context
 * exists. The context is created by `prepare`, or on the first user gesture, and is silent until that
 * gesture (browser autoplay policy); every call is a safe no-op until it exists or when Web Audio is
 * unavailable. `sample` returns false while a clip is still loading (or failed to), so callers can fall back
 * to a synthesised sound.
 */
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  /** Between the music bus and the master, at 1 but for duckMusic. */
  private musicDuck: GainNode | null = null;
  /** ...then a low-pass, wide open but for muffleMusic. */
  private musicFilter: BiquadFilterNode | null = null;
  private sfxBus: GainNode | null = null;
  private echoBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private readonly sampleUrls = new Map<string, string>();
  /** Clips asked for (want), loaded once the context exists and sound is on; each is fetched only once. */
  private readonly wanted = new Set<string>();
  /** Clips fetched or being fetched, each with its request's token (a released clip's late arrival is dropped). */
  private readonly requested = new Map<string, number>();
  private nextRequest = 0;
  private readonly samples = new Map<string, AudioBuffer>();
  /** The stretch of each looped sample that repeats seamlessly, prepared as it loads or on first use (see loopRegion). */
  private readonly loopRegions = new Map<string, LoopRegion>();
  private readonly loops = new Map<string, LoopState>();
  private ambienceVolume = 0.7;
  private musicVolume = 0.6;
  private sfxVolume = 0.8;
  private muted = false;
  private failed = false;
  /** Share of the ambience volume that plays (lowered while the game is paused). */
  private ambienceDuck = 1;
  /** The player has pressed something (unlock): sound may play. */
  private unlocked = false;
  /** True while the page is hidden: the whole context is suspended (silent, and no CPU spent). */
  private suspended = false;

  get context(): AudioContext | null {
    return this.ctx;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  /**
   * Creates the context ahead of the first gesture, silent until `unlock`: connecting to the system's sound can hold
   * the page up for 15-100 ms, which is better spent while the game loads than in the press on Play (review 007 P4).
   */
  prepare(): void {
    this.open(() => {
      // Where a page may play sound unasked (the desktop app), it still waits for a press.
      if (!this.unlocked) void this.ctx?.suspend();
    });
  }

  /** Call from a user gesture. Resumes the context (creating it if need be). */
  unlock(): void {
    this.unlocked = true;
    this.open(() => {
      // Even if it reads as running: prepare's suspend may still be on its way.
      if (!this.suspended) void this.ctx?.resume();
    });
  }

  /** Makes sure there is a context, then does `then`; if either fails, there is no sound from then on. */
  private open(then: () => void): void {
    if (this.failed) return;
    try {
      if (!this.ctx) this.build();
      then();
    } catch (err) {
      this.failed = true;
      console.warn('[Audio] disabled:', err);
    }
  }

  /**
   * Builds the engine on a context you supply instead of the live one: an OfflineAudioContext, to record the
   * music to a file (app/audio/renderMusic.ts, the world editor's "Save recording"). Not used by the game.
   */
  attach(ctx: BaseAudioContext): void {
    this.build(ctx as AudioContext);
  }

  private build(supplied?: AudioContext): void {
    const ctx = supplied ?? new AudioContext({ latencyHint: 'interactive' });
    // Master compressor: catches peaks when many sounds land at once. The threshold sits high enough that
    // ordinary play passes through untouched; a lower one squashed the whole mix, music included.
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -8;
    compressor.knee.value = 6;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.2;
    compressor.connect(ctx.destination);

    const master = ctx.createGain();
    master.connect(compressor);
    const musicBus = ctx.createGain();
    const musicDuck = ctx.createGain();
    const musicFilter = ctx.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = MUSIC_OPEN;
    musicFilter.Q.value = 0.9;
    musicBus.connect(musicDuck);
    musicDuck.connect(musicFilter);
    musicFilter.connect(master);
    const sfxBus = ctx.createGain();
    sfxBus.connect(master);
    const ambienceBus = ctx.createGain();
    ambienceBus.connect(master);

    // Tempo-ish feedback echo for arpeggios.
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.375;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.38;
    const echoBus = ctx.createGain();
    echoBus.connect(musicBus);
    echoBus.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(musicBus);

    const length = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;

    this.ctx = ctx;
    this.master = master;
    this.musicBus = musicBus;
    this.musicDuck = musicDuck;
    this.musicFilter = musicFilter;
    this.sfxBus = sfxBus;
    this.echoBus = echoBus;
    this.ambienceBus = ambienceBus;
    this.noiseBuffer = buffer;
    this.applyVolumes();
    for (const name of this.wanted) this.load(name);
    for (const name of this.loops.keys()) this.applyLoop(name);
  }

  /** Registers recorded clips by name. Nothing is fetched until a clip is wanted (see want). */
  addSamples(urls: Record<string, string>): void {
    for (const [name, url] of Object.entries(urls)) this.sampleUrls.set(name, url);
  }

  /**
   * Asks for registered clips to be fetched and decoded: now if audio has started and sound is on, else as soon
   * as both are. Each clip is fetched once. Until a clip has loaded, sample() returns false (callers fall back to
   * a synthesised sound) and a loop asked for with setLoop starts when it arrives.
   */
  want(names: Iterable<string>): void {
    for (const name of names) {
      this.wanted.add(name);
      this.load(name);
    }
  }

  /**
   * Lets go of every clip not in `keep`: no longer wanted, its decoded audio freed, a
   * loop of it stopped. Wanted again, it is fetched again. Decoded audio is large (a minute of stereo is about
   * 23 MB), so only the sounds of the world being played are kept.
   */
  retain(keep: Iterable<string>): void {
    const kept = new Set(keep);
    const names = new Set([...this.wanted, ...this.requested.keys(), ...this.samples.keys()]);
    for (const name of names) if (!kept.has(name)) this.release(name);
  }

  private release(name: string): void {
    this.wanted.delete(name);
    this.requested.delete(name);
    this.samples.delete(name);
    this.loopRegions.delete(name);
    const loop = this.loops.get(name);
    if (loop?.src && loop.gain && this.ctx) {
      // Out quickly rather than cut off with a click; its wish (vol) stays, for if it is wanted again.
      const t = this.ctx.currentTime;
      loop.gain.gain.cancelScheduledValues(t);
      loop.gain.gain.setTargetAtTime(0.0001, t, 0.05);
      loop.src.stop(t + 0.3);
      loop.src = null;
      loop.gain = null;
      loop.panner = null;
    }
  }

  /** Whether a clip has been fetched and decoded. */
  hasSample(name: string): boolean {
    return this.samples.has(name);
  }

  private load(name: string): void {
    const ctx = this.ctx;
    const url = this.sampleUrls.get(name);
    // Muted, nothing is fetched or decoded: the clips wanted by then load when sound comes back on.
    if (!ctx || !url || this.muted || this.requested.has(name)) return;
    const token = this.nextRequest++;
    this.requested.set(name, token);
    fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => {
        // Released (and perhaps asked for again) while it was on its way: this copy is no longer wanted.
        if (this.requested.get(name) !== token) return;
        this.samples.set(name, buffer);
        // Known to be a loop already (even a silent one): made ready now, not in the middle of play.
        if (this.loops.has(name)) this.loopRegion(name);
        this.applyLoop(name);
      })
      .catch((err) => {
        if (this.requested.get(name) === token) this.requested.delete(name);
        console.warn(`[Audio] sound "${name}" unavailable; using a synthesised fallback.`, err);
      });
  }

  /** Plays a recorded clip on the effects bus. False when it is not loaded (yet), so nothing played. */
  sample(name: string, o: SampleOptions): boolean {
    const ctx = this.ctx;
    const buffer = this.samples.get(name);
    if (!ctx || ctx.state !== 'running' || !buffer) return false;
    const t = Math.max(ctx.currentTime, o.when ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = o.rate ?? 1;
    const gain = ctx.createGain();
    if (o.fadeIn) {
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(o.vol, t + o.fadeIn);
    } else {
      gain.gain.setValueAtTime(o.vol, t);
    }
    const length = o.dur ?? (buffer.duration - (o.offset ?? 0)) / (o.rate ?? 1);
    let tail: AudioNode = src;
    if (o.filter !== undefined) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(o.filter, t);
      if (o.filterPeak !== undefined) {
        filter.frequency.exponentialRampToValueAtTime(o.filterPeak, t + length * 0.5);
        filter.frequency.exponentialRampToValueAtTime(o.filter, t + length);
      }
      tail.connect(filter);
      tail = filter;
    }
    tail.connect(gain);
    if (o.panTo !== undefined) {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, o.pan ?? 0)), t);
      panner.pan.linearRampToValueAtTime(Math.max(-1, Math.min(1, o.panTo)), t + length);
      gain.connect(panner);
      this.output(panner, 0, o.bus ?? 'sfx');
    } else {
      this.output(gain, o.pan, o.bus ?? 'sfx');
    }
    src.start(t, o.offset ?? 0);
    if (o.dur !== undefined) {
      gain.gain.setValueAtTime(o.vol, t + Math.max(o.fadeIn ?? 0, o.dur - (o.fadeOut ?? 0.08)));
      gain.gain.linearRampToValueAtTime(0.0001, t + o.dur);
      src.stop(t + o.dur + 0.02);
    }
    return true;
  }

  /**
   * Fades a looping recording (on the ambience bus unless `bus` says otherwise) to `vol` over `fade` seconds;
   * 0 fades it out and stops it.
   * The wish is remembered, so a loop asked for before audio is unlocked or the clip has loaded starts as
   * soon as it can.
   */
  setLoop(name: string, vol: number, fade = 2, bus: 'sfx' | 'ambience' = 'ambience'): void {
    const state = this.loops.get(name) ?? { vol: 0, fade, bus, pan: 0, src: null, gain: null, panner: null };
    state.vol = vol;
    state.fade = fade;
    state.bus = bus;
    this.loops.set(name, state);
    this.applyLoop(name);
  }

  /** Moves a loop (playing or wished for) to stereo position `pan` (-1 left to 1 right), easing there. */
  setLoopPan(name: string, pan: number, ease = 0.3): void {
    const state = this.loops.get(name);
    if (!state) return;
    state.pan = Math.max(-1, Math.min(1, pan));
    if (state.panner && this.ctx) state.panner.pan.setTargetAtTime(state.pan, this.ctx.currentTime, ease);
  }

  private applyLoop(name: string): void {
    const ctx = this.ctx;
    const state = this.loops.get(name);
    if (!ctx || !state) return;
    const t = ctx.currentTime;
    if (state.vol > 0 && !state.src) {
      const region = this.loopRegion(name);
      if (!region) return;
      const src = ctx.createBufferSource();
      src.buffer = region.buffer;
      src.loop = true;
      src.loopStart = region.start;
      src.loopEnd = region.end;
      const gain = ctx.createGain();
      // Set outright: a scheduled value is not read back below yet, and the fade would start from full volume.
      gain.gain.value = 0.0001;
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(state.pan, t);
      src.connect(gain);
      gain.connect(panner);
      this.output(panner, 0, state.bus);
      state.panner = panner;
      src.start(t, region.start + Math.random() * (region.end - region.start));
      state.src = src;
      state.gain = gain;
    }
    if (!state.src || !state.gain) return;
    const g = state.gain.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(Math.max(0.0001, g.value), t);
    g.linearRampToValueAtTime(Math.max(0.0001, state.vol), t + state.fade);
    if (state.vol <= 0) {
      state.src.stop(t + state.fade + 0.05);
      state.src = null;
      state.gain = null;
      state.panner = null;
    }
  }

  /**
   * Prepares a sample to repeat with no seam, without copying it: its last LOOP_CROSSFADE seconds are blended
   * (equal power) into the start of the stretch that loops, in the decoded audio itself, and the loop then runs
   * over that stretch only (loopStart/loopEnd), skipping the tail it was blended from. Decoded MP3s can carry a
   * few silent padding frames at either end; those are left out too. Done once per load, so a sample played as a
   * loop should not also be played as a one-off (its opening has the tail in it).
   */
  private loopRegion(name: string): LoopRegion | null {
    const cached = this.loopRegions.get(name);
    if (cached) return cached;
    const buffer = this.samples.get(name);
    if (!buffer) return null;
    const sr = buffer.sampleRate;
    const trim = Math.floor(0.06 * sr);
    const xf = Math.floor(LOOP_CROSSFADE * sr);
    const length = buffer.length - 2 * trim - xf;
    let region: LoopRegion;
    if (length <= xf) region = { buffer, start: 0, end: buffer.duration };
    else {
      for (let c = 0; c < buffer.numberOfChannels; c++)
        this.crossfade(buffer.getChannelData(c), trim, trim + length, xf);
      region = { buffer, start: trim / sr, end: (trim + length) / sr };
    }
    this.loopRegions.set(name, region);
    return region;
  }

  /**
   * Blends `count` samples of `data` starting at `from` into those starting at `to`, in place, at equal power: the
   * stretch at `to` begins as wholly the one at `from` and ends as wholly itself.
   *
   * The two gains are a quarter turn's sine and cosine, stepped round by rotation: working them out afresh for each
   * of some 70,000 samples a channel held the game up for 4-20 ms (review 007 P3).
   */
  private crossfade(data: Float32Array, to: number, from: number, count: number): void {
    const step = Math.PI / 2 / count;
    const c = Math.cos(step);
    const s = Math.sin(step);
    let rise = 0;
    let fall = 1;
    for (let i = 0; i < count; i++) {
      data[to + i] = data[to + i] * rise + data[from + i] * fall;
      const next = rise * c + fall * s;
      fall = fall * c - rise * s;
      rise = next;
    }
  }

  setVolumes(music: number, sfx: number, ambience: number): void {
    this.musicVolume = music;
    this.sfxVolume = sfx;
    this.ambienceVolume = ambience;
    this.applyVolumes();
  }

  /**
   * Silences everything while the page is hidden (a background tab): suspends the audio context, and resumes
   * it when the page is shown again. Before audio is unlocked there is nothing to suspend.
   */
  setSuspended(on: boolean): void {
    this.suspended = on;
    const ctx = this.ctx;
    if (!ctx) return;
    if (on && ctx.state === 'running') void ctx.suspend();
    else if (!on && this.unlocked && ctx.state === 'suspended') void ctx.resume();
  }

  /** Plays the ambience bus at `level` (0-1) of its volume, easing there (e.g. quieter while paused). */
  setAmbienceDuck(level: number): void {
    this.ambienceDuck = level;
    this.applyVolumes(0.25);
  }

  /** Drops the music to `level` (0-1) of its volume for `hold` seconds, then eases it back, to let a big moment through. */
  duckMusic(level: number, hold: number): void {
    const gain = this.musicDuck?.gain;
    if (!this.ctx || !gain) return;
    const t = this.ctx.currentTime;
    gain.cancelScheduledValues(t);
    gain.setTargetAtTime(level, t, 0.03);
    gain.setTargetAtTime(1, t + hold, 0.3);
  }

  /**
   * Muffles the music, as if heard through a wall: down to `cutoff` Hz in a moment, held for `hold` seconds, then
   * opened back up over about `release` seconds (short: a drop, the music bursting back in; long: coming round).
   */
  muffleMusic(cutoff: number, hold: number, release: number): void {
    const freq = this.musicFilter?.frequency;
    if (!this.ctx || !freq) return;
    const t = this.ctx.currentTime;
    freq.cancelScheduledValues(t);
    freq.setValueAtTime(freq.value, t);
    freq.setTargetAtTime(cutoff, t, 0.04);
    freq.setTargetAtTime(MUSIC_OPEN, t + hold, Math.max(0.01, release / 3));
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.applyVolumes();
    if (!this.muted) for (const name of this.wanted) this.load(name);
    return this.muted;
  }

  /** `ease`: time constant (seconds) of the change; short for settings, longer for ducking. */
  private applyVolumes(ease = 0.03): void {
    if (!this.ctx || !this.master || !this.musicBus || !this.sfxBus || !this.ambienceBus) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.9, t, 0.03);
    this.musicBus.gain.setTargetAtTime(this.musicVolume * 1.6, t, 0.03);
    this.sfxBus.gain.setTargetAtTime(this.sfxVolume, t, 0.03);
    this.ambienceBus.gain.setTargetAtTime(this.ambienceVolume * this.ambienceDuck, t, ease);
  }

  private busNode(bus: Bus | undefined): GainNode | null {
    if (bus === 'ambience') return this.ambienceBus;
    return bus === 'music' ? this.musicBus : bus === 'echo' ? this.echoBus : this.sfxBus;
  }

  private output(node: AudioNode, pan: number | undefined, bus: Bus | undefined): void {
    const ctx = this.ctx;
    const dest = this.busNode(bus);
    if (!ctx || !dest) return;
    if (pan !== undefined && pan !== 0) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      node.connect(panner);
      panner.connect(dest);
    } else {
      node.connect(dest);
    }
  }

  tone(o: ToneOptions): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = Math.max(ctx.currentTime, o.when ?? 0);
    const osc = ctx.createOscillator();
    osc.type = o.type ?? 'sine';
    osc.frequency.setValueAtTime(o.freq, t);
    if (o.endFreq !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.endFreq), t + o.dur);

    const gain = ctx.createGain();
    const attack = o.attack ?? 0.004;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(o.vol, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack + 0.01, o.dur));

    let tail: AudioNode = osc;
    if (o.filter !== undefined) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = o.filter;
      filter.Q.value = 1.2;
      tail.connect(filter);
      tail = filter;
    }
    tail.connect(gain);
    this.output(gain, o.pan, o.bus);
    osc.start(t);
    osc.stop(t + o.dur + 0.05);
  }

  noise(o: NoiseOptions): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.noiseBuffer) return;
    const t = Math.max(ctx.currentTime, o.when ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = o.filterType ?? 'lowpass';
    filter.frequency.setValueAtTime(o.filter ?? 2000, t);
    if (o.endFilter !== undefined) filter.frequency.exponentialRampToValueAtTime(Math.max(20, o.endFilter), t + o.dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(o.vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);

    src.connect(filter);
    filter.connect(gain);
    this.output(gain, o.pan, o.bus);
    src.start(t, Math.random() * 0.5);
    src.stop(t + o.dur + 0.05);
  }
  /**
   * A long sound that fades in over `attack`, holds for `hold`, then dies away over `release`, so it stays
   * audible for the whole of an event (a tomb rumble). `source` is 'noise' or an oscillator type with `freq`.
   * `tremolo` shakes the level (rate in Hz, depth 0-1) for a grinding, juddering sound.
   */
  swell(o: {
    source: 'noise' | OscillatorType;
    freq?: number;
    endFreq?: number;
    filterType?: BiquadFilterType;
    filter: number;
    endFilter?: number;
    q?: number;
    vol: number;
    attack: number;
    hold: number;
    release: number;
    tremolo?: { rate: number; depth: number };
    pan?: number;
    when?: number;
    bus?: Bus;
  }): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (o.source === 'noise' && !this.noiseBuffer) return;
    const t = Math.max(ctx.currentTime, o.when ?? 0);
    const end = t + o.attack + o.hold + o.release;

    let src: AudioBufferSourceNode | OscillatorNode;
    if (o.source === 'noise') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      noise.loop = true;
      src = noise;
    } else {
      const osc = ctx.createOscillator();
      osc.type = o.source;
      osc.frequency.setValueAtTime(o.freq ?? 60, t);
      if (o.endFreq !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.endFreq), end);
      src = osc;
    }

    const filter = ctx.createBiquadFilter();
    filter.type = o.filterType ?? 'lowpass';
    filter.Q.value = o.q ?? 0.7;
    filter.frequency.setValueAtTime(o.filter, t);
    if (o.endFilter !== undefined) filter.frequency.exponentialRampToValueAtTime(Math.max(20, o.endFilter), end);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(o.vol, t + o.attack);
    gain.gain.setValueAtTime(o.vol, t + o.attack + o.hold);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    src.connect(filter);
    filter.connect(gain);
    let out: AudioNode = gain;
    let lfo: OscillatorNode | null = null;
    if (o.tremolo) {
      // A second gain stage whose level wobbles between 1 - depth and 1.
      const shake = ctx.createGain();
      shake.gain.value = 1 - o.tremolo.depth / 2;
      lfo = ctx.createOscillator();
      lfo.frequency.value = o.tremolo.rate;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = o.tremolo.depth / 2;
      lfo.connect(lfoDepth);
      lfoDepth.connect(shake.gain);
      gain.connect(shake);
      out = shake;
    }
    this.output(out, o.pan, o.bus);
    if (src instanceof AudioBufferSourceNode) src.start(t, Math.random() * 0.5);
    else src.start(t);
    src.stop(end + 0.05);
    lfo?.start(t);
    lfo?.stop(end + 0.05);
  }

  /**
   * A continuous band of filtered noise whose level can be moved smoothly (a hiss or hum under the ambience).
   * Starts silent; null until the context is running. Call `stop` when done with it.
   */
  noiseBed(o: { filterType?: BiquadFilterType; filter: number; q?: number; pan?: number; bus?: Bus }): NoiseBed | null {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.noiseBuffer) return null;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = o.filterType ?? 'lowpass';
    filter.frequency.value = o.filter;
    filter.Q.value = o.q ?? 0.7;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(filter);
    filter.connect(gain);
    this.output(gain, o.pan, o.bus);
    src.start(ctx.currentTime, Math.random() * 0.5);
    return {
      setLevel(vol: number, ramp = 0.25): void {
        gain.gain.setTargetAtTime(vol, ctx.currentTime, ramp / 3);
      },
      stop(fade = 1): void {
        gain.gain.setTargetAtTime(0, ctx.currentTime, fade / 3);
        src.stop(ctx.currentTime + fade + 0.1);
      },
    };
  }
}
