/** An audio engine that records what it is asked to play, on a clock the test moves. */
export class FakeAudio {
  readonly context = { currentTime: 0, state: 'running' };
  /** One entry per one-shot sound (tone, noise, sample, swell), by method; `samples` names each recording played. */
  readonly played: string[] = [];
  readonly samples: string[] = [];
  /** The options each sample and swell was played with, in order (start time, length, envelope). */
  readonly sampleOptions: { when?: number; dur?: number }[] = [];
  readonly swells: { freq?: number; source?: string; when?: number; attack: number; hold: number; release: number }[] =
    [];
  readonly loops = new Map<string, number>();
  /** Recordings registered (addSamples) and asked to load (want). */
  readonly registered = new Set<string>();
  readonly wanted = new Set<string>();
  duck = 1;
  /** The pitch of each tone played, in order, and when each starts (undefined: at once). */
  readonly tones: number[] = [];
  readonly toneTimes: (number | undefined)[] = [];
  tone(o: { freq: number; when?: number }): void {
    this.played.push('tone');
    this.tones.push(o.freq);
    this.toneTimes.push(o.when);
  }
  noise(): void {
    this.played.push('noise');
  }
  sample(name: string, o: { when?: number; dur?: number } = {}): boolean {
    this.played.push('sample');
    this.samples.push(name);
    this.sampleOptions.push(o);
    return true;
  }
  swell(o: { when?: number; attack: number; hold: number; release: number }): void {
    this.played.push('swell');
    this.swells.push(o);
  }
  noiseBed(): null {
    return null;
  }
  setLoop(name: string, vol: number): void {
    this.loops.set(name, vol);
  }
  /** Each loop's stereo position (setLoopPan). */
  readonly pans = new Map<string, number>();
  setLoopPan(name: string, pan: number): void {
    this.pans.set(name, pan);
  }
  setAmbienceDuck(level: number): void {
    this.duck = level;
  }
  duckMusic(): void {}
  muffleMusic(): void {}
  addSamples(urls: Record<string, string>): void {
    for (const name of Object.keys(urls)) this.registered.add(name);
  }
  want(names: Iterable<string>): void {
    for (const name of names) this.wanted.add(name);
  }
}
