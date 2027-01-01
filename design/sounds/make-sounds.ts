#!/usr/bin/env node
/**
 * Makes poe2filters.com's own alert sounds (cloud/src/filter/sound-library.ts) from scratch:
 * every sound is synthesized here from sine waves, noise and simple filters. No samples, no
 * recordings, nothing from anyone else, so they're ours to share (MIT, like the rest of the repo).
 *
 *   node design/sounds/make-sounds.ts [pack ...] [--out <folder>]
 *
 * Writes cloud/public/sounds/*.mp3 and a zip per pack. Needs ffmpeg. The output is the same every
 * time (fixed random seeds). The published forge, drums and starfall sounds were made with other
 * seeds, so making those packs again gives slightly different ones.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { SeededRandom, seedFrom } from "../random.ts";
import { zip } from "./zip.ts";

const SR = 44100;
const TAU = 2 * Math.PI;

type Signal = Float64Array;
type Instrument = (freq: number, seconds: number, rng: SeededRandom) => Signal;
/** One note of a motif: semitones above the pack's base pitch, start and length in seconds. */
type Note = [semitone: number, start: number, length: number];

const SLOTS = ["jackpot", "great", "good", "currency", "unique", "map", "fragment", "gem", "unknown"] as const;
type Slot = (typeof SLOTS)[number];
const VARIATIONS: Record<string, Partial<Record<Slot, number>> | undefined> = { resonance: { jackpot: 3, great: 3, unique: 2, currency: 2 } };

// ---- building blocks -----------------------------------------------------------------------------
/** A signal of this length, one sample at a time: `f` gets the time in seconds. */
function wave(seconds: number, f: (t: number) => number): Signal {
  return Float64Array.from({ length: Math.trunc(SR * seconds) }, (_, i) => f(i / SR));
}
/** Loudness over time: a short rise, then a fade. */
const env = (t: number, attack = 0.005, decay = 1) => Math.min(1, t / Math.max(attack, 1e-4)) * Math.exp(-t / Math.max(decay, 1e-4));
const note = (semitone: number, base: number) => base * 2 ** (semitone / 12);
const sum = <T>(list: readonly T[], f: (item: T) => number) => list.reduce((n, item) => n + f(item), 0);

/** Turns a changing pitch into a phase, sample by sample. */
function phase(pitch: (t: number) => number): (t: number) => number {
  let total = 0;
  return (t) => TAU * (total += pitch(t)) / SR;
}

function mixInto(buf: Signal, sig: Signal, at: number, gain = 1) {
  const start = Math.trunc(at * SR);
  const n = Math.min(buf.length - start, sig.length);
  for (let i = 0; i < n; i++) buf[start + i] += sig[i] * gain;
}

/** A few feedback combs: a small, soft room. */
function reverb(x: Signal, wet: number): Signal {
  const out = Float64Array.from(x);
  for (const [delay, feedback] of [[0.0297, 0.77], [0.0371, 0.74], [0.0411, 0.72], [0.0437, 0.7]]) {
    const n = Math.trunc(delay * SR);
    const y = Float64Array.from(x);
    for (let k = n; k < y.length; k++) y[k] += feedback * y[k - n];
    for (let k = 0; k < y.length; k++) out[k] += wet * 0.25 * y[k];
  }
  return out;
}

function lowpass(x: Signal, cut: number): Signal {
  const a = Math.exp((-TAU * cut) / SR);
  let s = 0;
  return x.map((v) => (s = (1 - a) * v + a * s));
}

// ---- instruments ---------------------------------------------------------------------------------
/** Sine partials: [ratio to the note, loudness, fade as a part of the length, phase]. */
const partials = (f: number, dur: number, attack: number, list: number[][]) => (t: number) =>
  sum(list, ([ratio, loud, fade, shift = 0]) => loud * Math.sin(TAU * f * ratio * t + shift) * env(t, attack, dur * fade));

const anvil: Instrument = (f, dur, rng) => {
  const body = partials(f, dur, 0.001, [[1, 1, 0.45], [2.76, 0.5, 0.25], [5.4, 0.3, 0.12], [8.93, 0.18, 0.06]]);
  return wave(dur, (t) => body(t) + rng.normal() * env(t, 0.0005, 0.004) * 0.6);
};
const glass: Instrument = (f, dur) =>
  wave(dur, partials(f, dur, 0.002, [[1, 1, 0.5, 0], [1.003, 0.6, 0.5, 1], [2, 0.35, 0.3, 0], [3.01, 0.2, 0.18, 0], [4.2, 0.12, 0.1, 0]]));
const sparkle: Instrument = (f, dur, rng) => {
  const ph = phase((t) => f * (1 + 0.06 * (1 - Math.exp(-t / 0.05))));
  const s = wave(dur, (t) => {
    const p = ph(t);
    return Math.sin(p) * env(t, 0.004, dur * 0.4) + 0.4 * Math.sin(2 * p) * env(t, 0.004, dur * 0.2);
  });
  for (let i = 0; i < 6; i++) {
    const at = rng.uniform(0, dur * 0.5), ping = f * rng.choice([2, 3, 4, 5, 6]);
    mixInto(s, wave(dur, (t) => Math.sin(TAU * ping * t) * env(t, 0.001, 0.08)), at, 0.12);
  }
  return s;
};
const brass: Instrument = (f, dur) => {
  const ph = phase((t) => f * (1 + 0.004 * Math.sin(TAU * 5.5 * t) * Math.min(1, t / 0.15)));
  const harmonics = [1, 2, 3, 4, 5, 6, 7, 8];
  return lowpass(wave(dur, (t) => {
    const p = ph(t);
    const loud = Math.min(1, t / 0.03) * (t < dur * 0.7 ? 1 : Math.exp(-(t - dur * 0.7) / (dur * 0.12)));
    return sum(harmonics, (k) => Math.sin(k * p) / k ** 1.1) * loud;
  }), 2600);
};
const drop: Instrument = (f, dur) => {
  const ph = phase((t) => f * (1 + 0.9 * Math.exp(-t / 0.025)));
  return wave(dur, (t) => Math.sin(ph(t)) * env(t, 0.002, dur * 0.3) + Math.sin((TAU * f / 2) * t) * Math.sin(Math.PI * Math.min(1, t / dur)) * 0.35);
};
const bowl: Instrument = (f, dur) =>
  wave(dur, (t) => sum([[1, 1, 0.9], [2.71, 0.45, 0.55], [5.15, 0.2, 0.3]], ([ratio, loud, fade]) =>
    loud * (Math.sin(TAU * f * ratio * t) + Math.sin(TAU * (f * ratio + 1.6) * t)) * 0.5 * env(t, 0.01, dur * fade)));
const fmbell: Instrument = (f, dur) =>
  wave(dur, (t) => Math.sin(TAU * f * t + Math.sin(TAU * f * 3.5 * t) * 4 * env(t, 0.001, dur * 0.2)) * env(t, 0.002, dur * 0.45));
const chip: Instrument = (f, dur) =>
  lowpass(wave(dur, (t) => {
    const square = Math.sign(Math.sin(TAU * f * t)) * 0.5 + 0.25 * Math.sign(Math.sin(TAU * f * 2 * t));
    return t < dur * 0.8 ? square * (0.6 + 0.4 * Math.exp(-t / (dur * 0.5))) : 0;
  }), 6000);
const drum: Instrument = (f, dur, rng) => {
  const ph = phase((t) => f * (1 + 2.5 * Math.exp(-t / 0.03)));
  const noise = lowpass(wave(dur, () => rng.normal()), 1800);
  const s = wave(dur, (t) => Math.sin(ph(t)) * env(t, 0.001, dur * 0.35));
  return s.map((v, i) => v + noise[i] * env(i / SR, 0.0005, 0.03) * 0.8);
};
const gong: Instrument = (f, dur, rng) =>
  wave(dur, partials(f, dur, 0.02, [[1, 1, 0.7], [1.41, 0.6, 0.6], [2.32, 0.5, 0.4], [2.94, 0.4, 0.35], [3.88, 0.3, 0.25], [5.2, 0.2, 0.2]].map((p) => [...p, rng.uniform(0, 6)])));
const marimba: Instrument = (f, dur) =>
  wave(dur, (t) => Math.sin(TAU * f * t) * env(t, 0.002, dur * 0.22) + 0.25 * Math.sin(TAU * f * 3.93 * t) * env(t, 0.001, dur * 0.05));

// ---- motifs: the pack's base pitch and instrument play them -----------------------------------------
const MOTIF: Record<Slot, Note[]> = {
  jackpot: [[0, 0, 1.6], [4, 0.09, 1.5], [7, 0.18, 1.4], [12, 0.27, 1.6], [16, 0.36, 1.5]],
  great: [[7, 0, 0.9], [12, 0.12, 1]],
  good: [[12, 0, 0.7]],
  currency: [[19, 0, 0.35], [24, 0.08, 0.6]],
  unique: [[0, 0, 1.1], [3, 0.14, 1], [7, 0.28, 1.2]],
  map: [[0, 0, 0.8], [7, 0.16, 0.9]],
  fragment: [[10, 0, 0.6], [7, 0.12, 0.6], [12, 0.24, 0.8]],
  gem: [[16, 0, 0.3], [19, 0.06, 0.3], [24, 0.12, 0.3], [28, 0.18, 0.6]],
  unknown: [[12, 0, 0.2], [13, 0.1, 0.2], [12, 0.2, 0.2], [13, 0.3, 0.2], [12, 0.4, 0.5]],
};

interface Pack { instrument: Instrument; base: number; wet: number; peakDb: number; stretch: number }
const PACKS: Record<string, Pack> = {
  forge: { instrument: anvil, base: 392, wet: 0.3, peakDb: -1, stretch: 1 },
  glacier: { instrument: glass, base: 784, wet: 0.35, peakDb: -2, stretch: 1 },
  starfall: { instrument: sparkle, base: 659.3, wet: 0.45, peakDb: -2, stretch: 1.1 },
  herald: { instrument: brass, base: 261.6, wet: 0.25, peakDb: -2, stretch: 1.2 },
  tide: { instrument: drop, base: 440, wet: 0.4, peakDb: -2, stretch: 1.2 },
  resonance: { instrument: bowl, base: 196, wet: 0.45, peakDb: -2, stretch: 1.8 },
  crystal: { instrument: fmbell, base: 523.3, wet: 0.5, peakDb: -2, stretch: 1.1 },
  coin: { instrument: chip, base: 523.3, wet: 0.1, peakDb: -4, stretch: 0.7 },
  drums: { instrument: drum, base: 110, wet: 0.2, peakDb: -1, stretch: 1 },
  hush: { instrument: marimba, base: 349.2, wet: 0.25, peakDb: -9, stretch: 0.9 },
};

function render(name: string, slot: Slot, variation: number): Signal {
  const { instrument, wet, peakDb, stretch } = PACKS[name];
  let { base } = PACKS[name];
  const rng = new SeededRandom(seedFrom(`${name}-${slot}-${variation}`));
  let motif = MOTIF[slot];
  if (variation) { // another key, and the top notes in another order
    base = note([0, 2, 5][variation], base);
    const [y, z] = motif.slice(-2);
    if (motif.length > 2) motif = [...motif.slice(0, -2), [z[0], y[1], y[2]], [y[0], z[1], z[2]]];
  }
  if (name === "drums") motif = motif.map(([semitone, start, length]) => [Math.floor(semitone / 2), start, length]);
  const total = Math.max(...motif.map(([, start, length]) => start + length)) * stretch + 0.6;
  const dry = new Float64Array(Math.trunc(SR * total));
  for (const [semitone, start, length] of motif) mixInto(dry, instrument(note(semitone, base), length * stretch, rng), start * stretch);
  if (name === "drums" && slot === "jackpot") mixInto(dry, gong(110, 2.4, rng), 0.4, 0.8);
  // Fade the tail and set the peak.
  const buf = reverb(dry, wet).map((v, i) => v * Math.min(1, (dry.length - i) / (0.08 * SR)));
  const peak = buf.reduce((m, v) => Math.max(m, Math.abs(v)), 1e-9);
  return buf.map((v) => (v / peak) * 10 ** (peakDb / 20));
}

function writeMp3(signal: Signal, path: string) {
  const pcm = Buffer.alloc(signal.length * 2);
  signal.forEach((v, i) => pcm.writeInt16LE(Math.trunc(Math.max(-1, Math.min(1, v)) * 32767), i * 2));
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "s16le", "-ar", String(SR), "-ac", "1", "-i", "-", "-codec:a", "libmp3lame", "-b:a", "96k", "-ac", "1",
    "-map_metadata", "-1", "-fflags", "+bitexact", "-flags:a", "+bitexact", path], { input: pcm });
}

const README = "poe2filters.com sound pack. Put these .mp3 files in the same folder as your filter\r\n" +
  "(Documents/My Games/Path of Exile 2). Filters from poe2filters.com play them automatically;\r\n" +
  "without them, the game's own alerts play. Made from scratch by poe2filters.com, MIT license.\r\n";

const args = process.argv.slice(2);
const outAt = args.indexOf("--out");
const out = outAt >= 0 ? args.splice(outAt, 2)[1] : join(import.meta.dirname, "..", "..", "cloud", "public", "sounds");
const unknown = args.find((a) => !(a in PACKS));
if (unknown) {
  console.error(`No pack called "${unknown}". Packs: ${Object.keys(PACKS).join(", ")}`);
  process.exit(2);
}
mkdirSync(out, { recursive: true });
for (const name of args.length ? args : Object.keys(PACKS)) {
  const files: string[] = [];
  for (const slot of SLOTS) {
    for (let v = 0; v < (VARIATIONS[name]?.[slot] ?? 1); v++) {
      const file = `p2f-${name}-${slot}${v ? `-${v + 1}` : ""}.mp3`;
      writeMp3(render(name, slot, v), join(out, file));
      files.push(file);
    }
  }
  // One zip per pack, for players to put next to their filter.
  writeFileSync(join(out, `p2f-${name}-sounds.zip`), zip([
    ...files.map((file) => ({ name: file, data: readFileSync(join(out, file)) })),
    { name: "README.txt", data: Buffer.from(README) },
  ]));
  console.log(`${name}: ${files.length} files`);
}
