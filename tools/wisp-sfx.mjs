#!/usr/bin/env node
/**
 * Synthesises the will-o'-the-wisps' sounds (src/gameplay/hazards/wisps/sfx/) and encodes them with ffmpeg:
 *
 *   wisp-arrive.mp3   a wave arrives: a breath of air blooming into a shimmering glass chord, with glints
 *   wisp-pull.mp3     a wisp takes hold of the ball: a singing-glass tone drawn upwards
 *   wisp-dissolve.mp3 a wisp goes: falling glass notes over a sighing breath
 *   wisp-hover.mp3    while any are out: a soft, slowly beating pad of air and glass (made to loop)
 *
 * Deterministic (seeded noise), so re-running it gives the same files.
 *
 *   node tools/wisp-sfx.mjs
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 44100;
const OUT = fileURLToPath(new URL('../src/gameplay/hazards/wisps/sfx/', import.meta.url));

// ------------------------------------------------------------------ building blocks

let seed = 0x5eed;
function random() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}

/** A stereo buffer `seconds` long. */
const buffer = (seconds) => [new Float32Array(Math.ceil(seconds * RATE)), new Float32Array(Math.ceil(seconds * RATE))];

/** Attack-decay envelope: rises over `attack` (sine-shaped), then falls exponentially with time constant `decay`. */
function envelope(t, attack, decay) {
  if (t < 0) return 0;
  if (t < attack) return Math.sin(((t / attack) * Math.PI) / 2);
  return Math.exp(-(t - attack) / decay);
}

/** Equal-power pan gains for p in [-1, 1]. */
const pan = (p) => [Math.cos(((p + 1) * Math.PI) / 4), Math.sin(((p + 1) * Math.PI) / 4)];

/**
 * A glassy voice: a sine with a soft second and third partial, two copies a few cents apart beating slowly, a
 * gentle vibrato, added into `out` from `start` seconds.
 */
function glass(
  out,
  {
    start,
    freq,
    dur,
    vol,
    attack,
    decay,
    p = 0,
    glide = 0,
    glideTime = 0.4,
    vibrato = 0.004,
    partials = [1, 0.28, 0.1],
  },
) {
  const [l, r] = pan(p);
  const from = Math.floor(start * RATE);
  const n = Math.min(out[0].length - from, Math.floor(dur * RATE));
  let ph1 = random() * 6.28;
  let ph2 = random() * 6.28;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const bend = 1 + glide * Math.min(1, t / glideTime) ** 0.7;
    const f = freq * bend * (1 + vibrato * Math.sin(2 * Math.PI * 5.1 * t) * Math.min(1, t / 0.6));
    ph1 += (2 * Math.PI * f * 1.0017) / RATE;
    ph2 += (2 * Math.PI * f * 0.9983) / RATE;
    let s = 0;
    for (let k = 0; k < partials.length; k++)
      s += partials[k] * (Math.sin(ph1 * (k + 1)) + Math.sin(ph2 * (k + 1) + k)) * 0.5;
    s *= vol * envelope(t, attack, decay) * Math.min(1, (n - i) / (RATE * 0.05));
    out[0][from + i] += s * l;
    out[1][from + i] += s * r;
  }
}

/** A tiny bright glint: a high sine pinging and dying away fast. */
function glint(out, start, freq, vol, p) {
  glass(out, { start, freq, dur: 0.6, vol, attack: 0.004, decay: 0.09, p, vibrato: 0, partials: [1, 0.15] });
}

/**
 * Breath: noise through a band-pass whose centre moves from `from` to `to` Hz, shaped by `shape(t)` (0-1 over the
 * span), panned from `p` to `pTo`.
 */
function breath(out, { start, dur, vol, from, to, q = 1.2, shape, p = 0, pTo = p }) {
  const begin = Math.floor(start * RATE);
  const n = Math.min(out[0].length - begin, Math.floor(dur * RATE));
  // Two band-pass biquads in series (steep enough that the breath stays a soft band, not a hiss), recomputed every
  // 64 samples as the centre moves.
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  let z1 = 0;
  let z2 = 0;
  let b0 = 0;
  let b2 = 0;
  let a1 = 0;
  let a2 = 0;
  for (let i = 0; i < n; i++) {
    const u = i / n;
    if (i % 64 === 0) {
      const f = from * (to / from) ** u;
      const w = (2 * Math.PI * f) / RATE;
      const alpha = Math.sin(w) / (2 * q);
      const a0 = 1 + alpha;
      b0 = alpha / a0;
      b2 = -alpha / a0;
      a1 = (-2 * Math.cos(w)) / a0;
      a2 = (1 - alpha) / a0;
    }
    const x = random() * 2 - 1;
    const y = b0 * x + b2 * x2 - a1 * y1 - a2 * y2;
    // The second stage's input history is the first stage's output (y1, y2 before this sample's update).
    const z = b0 * y + b2 * y2 - a1 * z1 - a2 * z2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    z2 = z1;
    z1 = z;
    const [l, r] = pan(p + (pTo - p) * u);
    const s = z * vol * shape(u);
    out[0][begin + i] += s * l;
    out[1][begin + i] += s * r;
  }
}

/**
 * A soft, wide reverb (Freeverb-style: eight damped combs into four all-passes per side, the sides a little apart),
 * mixed in at `wet`.
 */
function reverb(out, { wet, room = 0.86, damp = 0.35 }) {
  const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617];
  const passes = [556, 441, 341, 225];
  const result = [];
  for (let side = 0; side < 2; side++) {
    const input = out[side];
    const spread = side * 23;
    const acc = new Float32Array(input.length);
    for (const c of combs) {
      const size = c + spread;
      const line = new Float32Array(size);
      let idx = 0;
      let store = 0;
      for (let i = 0; i < input.length; i++) {
        const y = line[idx];
        store = y * (1 - damp) + store * damp;
        line[idx] = input[i] * 0.015 + store * room;
        idx = (idx + 1) % size;
        acc[i] += y;
      }
    }
    for (const a of passes) {
      const size = a + spread;
      const line = new Float32Array(size);
      let idx = 0;
      for (let i = 0; i < acc.length; i++) {
        const b = line[idx];
        line[idx] = acc[i] + b * 0.5;
        acc[i] = b - acc[i];
        idx = (idx + 1) % size;
      }
    }
    result.push(acc);
  }
  for (let side = 0; side < 2; side++)
    for (let i = 0; i < out[side].length; i++) out[side][i] = out[side][i] * (1 - wet * 0.35) + result[side][i] * wet;
}

/** Scales to a peak of `peak` (linear) and fades the last `fade` seconds out. */
function finish(out, peak = 0.85, fade = 0.4) {
  let max = 0;
  for (const ch of out) for (const v of ch) max = Math.max(max, Math.abs(v));
  const g = max > 0 ? peak / max : 1;
  const n = out[0].length;
  const f = Math.floor(fade * RATE);
  for (const ch of out)
    for (let i = 0; i < n; i++) {
      const tail = i > n - f ? (n - i) / f : 1;
      ch[i] *= g * tail;
    }
}

function writeMp3(name, out, kbps = 160) {
  const n = out[0].length;
  const data = Buffer.alloc(44 + n * 4);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + n * 4, 4);
  data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(2, 22);
  data.writeUInt32LE(RATE, 24);
  data.writeUInt32LE(RATE * 4, 28);
  data.writeUInt16LE(4, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[0][i])) * 32767), 44 + i * 4);
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, out[1][i])) * 32767), 46 + i * 4);
  }
  const dir = mkdtempSync(join(tmpdir(), 'wisp-sfx-'));
  const wav = join(dir, `${name}.wav`);
  writeFileSync(wav, data);
  execFileSync('ffmpeg', [
    '-y',
    '-loglevel',
    'error',
    '-i',
    wav,
    '-codec:a',
    'libmp3lame',
    '-b:a',
    `${kbps}k`,
    join(OUT, `${name}.mp3`),
  ]);
  rmSync(dir, { recursive: true, force: true });
  console.log(`${name}.mp3  ${(n / RATE).toFixed(2)} s`);
}

// ------------------------------------------------------------------ the sounds

/** A wave arrives: air breathes in and blooms into a high, open glass chord (A major add 9), glints scattering. */
function arrive() {
  const out = buffer(5.5);
  breath(out, {
    start: 0,
    dur: 2.6,
    vol: 0.3,
    from: 700,
    to: 3200,
    q: 0.9,
    shape: (u) => Math.sin(Math.PI * u) ** 1.5,
    p: -0.4,
    pTo: 0.4,
  });
  const chord = [880, 1318.5, 1661.2, 1975.5, 2637];
  chord.forEach((freq, i) =>
    glass(out, {
      start: 0.35 + i * 0.13,
      freq,
      dur: 4.6,
      vol: 0.16 / (1 + i * 0.25),
      attack: 0.9,
      decay: 1.5,
      p: (i / (chord.length - 1)) * 1.2 - 0.6,
    }),
  );
  for (let i = 0; i < 14; i++)
    glint(out, 0.5 + random() * 1.9, 2800 + random() * 2600, 0.05 + random() * 0.05, random() * 1.6 - 0.8);
  reverb(out, { wet: 0.75, room: 0.88 });
  finish(out, 0.85, 1.0);
  writeMp3('wisp-arrive', out);
}

/** It takes hold of the ball: a singing glass tone drawn up a little, with a brief rush of air into it. */
function pull() {
  const out = buffer(3.2);
  breath(out, { start: 0, dur: 0.5, vol: 0.2, from: 1500, to: 4200, q: 1.5, shape: (u) => u ** 2 * (1 - u) * 6.75 });
  glass(out, {
    start: 0.04,
    freq: 1046.5,
    dur: 3,
    vol: 0.32,
    attack: 0.07,
    decay: 0.75,
    glide: 0.06,
    glideTime: 0.35,
    vibrato: 0.006,
    partials: [1, 0.35, 0.14, 0.05],
  });
  glass(out, {
    start: 0.09,
    freq: 1568,
    dur: 2.4,
    vol: 0.12,
    attack: 0.1,
    decay: 0.55,
    glide: 0.06,
    glideTime: 0.35,
    p: 0.25,
    partials: [1, 0.2],
  });
  reverb(out, { wet: 0.6, room: 0.84 });
  finish(out, 0.85, 0.8);
  writeMp3('wisp-pull', out);
}

/** It goes: four glass notes falling away over a sighing breath that sinks as it fades. */
function dissolve() {
  const out = buffer(4);
  breath(out, {
    start: 0,
    dur: 2.4,
    vol: 0.26,
    from: 3400,
    to: 500,
    q: 0.9,
    shape: (u) => Math.min(1, u * 6) * (1 - u) ** 1.6,
    p: 0.3,
    pTo: -0.3,
  });
  [1760, 1318.5, 1108.7, 880].forEach((freq, i) =>
    glass(out, {
      start: i * 0.16,
      freq,
      dur: 2.6,
      vol: 0.14,
      attack: 0.02,
      decay: 0.55 + i * 0.12,
      glide: -0.03,
      glideTime: 1.2,
      p: 0.45 - i * 0.3,
      partials: [1, 0.22, 0.08],
    }),
  );
  reverb(out, { wet: 0.8, room: 0.9 });
  finish(out, 0.8, 1.2);
  writeMp3('wisp-dissolve', out);
}

/**
 * While wisps are out: an airy pad (A, E, A an octave up, and a high B) whose voices swell and ebb out of step, over
 * a slowly wandering breath. Every frequency is a whole multiple of 1/8 Hz, so the tones repeat exactly every 8 s;
 * the engine cross-fades the rest of the loop's seam.
 */
function hover() {
  const seconds = 16;
  const out = buffer(seconds);
  const voices = [
    { f: 220, v: 0.2, lfo: 0.125, p: -0.3 },
    { f: 330, v: 0.16, lfo: 0.25, p: 0.3 },
    { f: 440.25, v: 0.12, lfo: 0.375, p: -0.1 },
    { f: 987.75, v: 0.035, lfo: 0.125, p: 0.5 },
  ];
  for (const { f, v, lfo, p } of voices) {
    const [l, r] = pan(p);
    const phase = random() * 6.28;
    for (let i = 0; i < out[0].length; i++) {
      const t = i / RATE;
      const swell = 0.55 + 0.45 * Math.sin(2 * Math.PI * lfo * t + phase);
      const s =
        v *
        swell *
        (Math.sin(2 * Math.PI * f * t) +
          0.3 * Math.sin(2 * Math.PI * (f + 0.25) * t + 1.3) +
          0.12 * Math.sin(4 * Math.PI * f * t));
      out[0][i] += s * l;
      out[1][i] += s * r;
    }
  }
  breath(out, {
    start: 0,
    dur: seconds,
    vol: 0.07,
    from: 700,
    to: 700,
    q: 1.4,
    shape: (u) => 0.6 + 0.4 * Math.sin(2 * Math.PI * u * 2),
  });
  reverb(out, { wet: 0.55, room: 0.85 });
  finish(out, 0.7, 0.001);
  writeMp3('wisp-hover', out, 128);
}

arrive();
pull();
dissolve();
hover();
