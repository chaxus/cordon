/**
 * Ambience (thunder, foghorn, seagulls, halyard, container bang, rain, wind, sea),
 * adaptive music layers (drone, ostinato, percussion, brass, motif),
 * objective / completion / death stingers, and outdoor / shed reverb impulse responses.
 */
import {
  allocSamples,
  applyEnvelope,
  bassPluckVoice,
  bellTone,
  biquadFilter,
  biquadFilterSweep,
  brassVoice,
  chirpTone,
  createRng,
  crossfadeTrim,
  decayEnvelope,
  expoCurve,
  midiToFreq,
  mixAt,
  mixCircular,
  mixWeighted,
  noiseBuffer,
  noiseBurst,
  partialRing,
  processNoiseTail,
  randRange,
  sawPadVoice,
  sweepTone,
  tanhLimit,
  TAU,
  type Rand,
  type SoundGenerator,
} from './dsp';

export const MUSIC_CONFIG = { bpm: 100, bar: 2.4, loopBars: 8, sampleRate: 32e3 } as const;

interface ChordDef {
  root: number;
  tones: readonly [number, number, number, number, number];
  base: number;
}

const MUSIC_CHORDS: readonly ChordDef[] = [
  { root: 38, tones: [0, 3, 7, 12, 10], base: 50 },
  { root: 34, tones: [0, 4, 7, 12, 11], base: 46 },
  { root: 31, tones: [0, 3, 7, 12, 10], base: 43 },
  { root: 33, tones: [0, 5, 7, 12, 10], base: 45 },
];

const FOGHORN_HARMONIC_AMPS = [0, 1, 0.435, 0.268, 0.19, 0.145, 0.116, 0.097] as const;

export function* genThunder(sampleRate: number, rand: Rand, variant: number): SoundGenerator {
  const out = allocSamples(sampleRate, 6.5);
  const noise = noiseBuffer(sampleRate, 6.4, rand);
  yield;
  biquadFilterSweep(noise, 'lp', expoCurve(variant ? 520 : 380, 70, 0.6), 0.7, sampleRate);
  yield;

  const rolls: Array<[number, number, number]> = [];
  for (let i = 0; i < 9; i += 1) {
    rolls.push([randRange(rand, 0.05, 3.6), randRange(rand, 0.12, 0.5), randRange(rand, 0.4, 1)]);
  }
  for (let i = 0; i < noise.length; i += 1) {
    const t = i / sampleRate;
    let rollEnv = 0;
    for (const [center, width, gain] of rolls) {
      const d = (t - center) / width;
      rollEnv += gain * Math.exp(-d * d);
    }
    noise[i] =
      (noise[i] ?? 0) * ((0.25 + rollEnv) * Math.exp(-t / 1.9) * (1 - Math.exp(-t / 0.05)));
  }
  mixAt(out, noise, 0, 1, sampleRate);
  yield;

  const sub = noiseBuffer(sampleRate, 6, rand);
  biquadFilter(sub, 'bp', 48, 1.2, sampleRate);
  mixAt(out, applyEnvelope(sub, sampleRate, decayEnvelope(2, 0.2)), 0.05, 3, sampleRate);
  if (variant) {
    mixAt(
      out,
      noiseBurst(sampleRate, rand, 0.3, 0.06, { hpFreq: 300, lpFreq: 2_500 }),
      0.02,
      0.25,
      sampleRate,
    );
  }
  return out;
}

export function genFoghorn(sampleRate: number, _rand: Rand): Float32Array {
  void _rand;
  const out = allocSamples(sampleRate, 5);
  const len = out.length;
  for (let i = 0; i < len; i += 1) {
    const t = i / sampleRate;
    const vibrato = 0.0025 * Math.sin(TAU * 4.3 * t);
    const env =
      Math.min(1, t / 0.45) *
      Math.min(1, (5 - t) / 1.5) *
      (t < 3.2 ? 1 : Math.exp(-(t - 3.2) / 0.7));
    let sample = 0;
    for (let h = 1; h <= 7; h += 1) {
      sample += Math.sin(TAU * 92.5 * h * t * (1 + vibrato) + h) * (FOGHORN_HARMONIC_AMPS[h] ?? 0);
    }
    for (let h = 1; h <= 4; h += 1) {
      sample += 0.45 * Math.sin(TAU * 138.6 * h * t + h * 2) * (FOGHORN_HARMONIC_AMPS[h] ?? 0);
    }
    out[i] = sample * env;
  }
  biquadFilter(out, 'lp', 520, 0.7, sampleRate);
  return out;
}

export function genSeagullCry(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 1.4);
  const callCount = variant ? 3 : 4;
  let time = 0.02;
  for (let call = 0; call < callCount; call += 1) {
    const callDur = randRange(rand, 0.17, 0.26) * (variant ? 1.4 : 1);
    const callLen = Math.round(callDur * sampleRate);
    const callStart = Math.round(time * sampleRate);
    const baseFreq = (variant ? 1_250 : 1_550) * (1 - call * 0.04);
    let phase = 0;
    for (let i = 0; i < callLen && callStart + i < out.length; i += 1) {
      const frac = i / callLen;
      const freq = baseFreq * (1 + 0.55 * Math.sin(Math.PI * frac ** 0.6) - 0.25 * frac);
      phase += (TAU * freq) / sampleRate;
      const tremolo = 1 + 0.3 * Math.sin((TAU * 63 * i) / sampleRate);
      out[callStart + i] =
        (out[callStart + i] ?? 0) +
        (Math.sin(phase) +
          0.6 * Math.sin(2 * phase + 0.5) +
          0.35 * Math.sin(3 * phase) +
          0.15 * Math.sin(4 * phase)) *
          tremolo *
          Math.sin(Math.PI * frac) ** 0.7 *
          (1 - call * 0.14);
    }
    time += callDur + randRange(rand, 0.05, 0.12);
  }
  biquadFilter(out, 'lp', 4_200, 0.7, sampleRate);
  return out;
}

export function genHalyard(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const out = allocSamples(sampleRate, 1.1);
  const pitch = variant ? 1.19 : 1;
  const clangCount = variant ? 3 : 4;
  let time = 0.01;
  for (let i = 0; i < clangCount; i += 1) {
    mixAt(
      out,
      partialRing(
        sampleRate,
        0.5,
        [
          [2_310 * pitch, randRange(rand, 0.06, 0.13), 1],
          [3_740 * pitch, 0.07, 0.7],
          [5_910 * pitch, 0.04, 0.5],
          [8_130 * pitch, 0.025, 0.3],
          [1_012 * pitch, 0.03, 0.3],
        ],
        rand,
      ),
      time,
      randRange(rand, 0.35, 1),
      sampleRate,
    );
    mixAt(out, noiseBurst(sampleRate, rand, 0.004, 0.001, { hpFreq: 3e3 }), time, 0.3, sampleRate);
    time += randRange(rand, 0.09, 0.26);
  }
  return out;
}

export function genContainerBang(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 2.8);
  const hit = allocSamples(sampleRate, 2.2);
  mixAt(
    hit,
    partialRing(
      sampleRate,
      2.2,
      [
        [47, 0.7, 1],
        [77, 0.55, 0.9],
        [121, 0.4, 0.7],
        [163, 0.3, 0.5],
        [214, 0.22, 0.4],
        [330, 0.12, 0.25],
      ],
      rand,
    ),
    0,
    0.5,
    sampleRate,
  );
  mixAt(hit, noiseBurst(sampleRate, rand, 0.5, 0.11, { lpFreq: 420 }), 0, 1, sampleRate);
  mixAt(out, hit, 0, 1, sampleRate);
  mixAt(out, hit, 0.36, 0.3, sampleRate);
  mixAt(out, hit, 0.61, 0.12, sampleRate);
  return out;
}

export function* genRain(sampleRate: number, rand: Rand): SoundGenerator {
  function* renderChannel(rng: Rand): Generator<undefined, Float32Array, unknown> {
    const hiss = processNoiseTail(sampleRate, 6, rng, (buf) => {
      biquadFilter(buf, 'hp', 900, 0.6, sampleRate);
      biquadFilter(buf, 'lp', 8_500, 0.6, sampleRate);
    });
    yield;
    const body = processNoiseTail(sampleRate, 6, rng, (buf) => {
      biquadFilter(buf, 'bp', 420, 0.5, sampleRate);
    });
    const len = hiss.length;
    const out = mixWeighted(len, [hiss, 0.5], [body, 0.75]);
    const drops = new Float32Array(len);
    for (let i = 0; i < 1_020; i += 1) {
      let pos = Math.floor(rng() * len);
      const dropLen = Math.round(randRange(rng, 6e-4, 0.003) * sampleRate);
      const dropAmp = rng() ** 3 * 1.6 + 0.15;
      for (let j = 0; j < dropLen; j += 1) {
        drops[pos] = (drops[pos] ?? 0) + (rng() * 2 - 1) * dropAmp * Math.exp((-5 * j) / dropLen);
        pos += 1;
        if (pos >= len) pos = 0;
      }
    }
    yield;
    biquadFilterSweep(drops, 'hp', () => 2_200, 0.7, sampleRate, 2);
    yield;
    for (let i = 0; i < 30; i += 1) {
      const startFreq = randRange(rng, 700, 2_100);
      mixCircular(
        drops,
        sweepTone(sampleRate, randRange(rng, 0.008, 0.02), startFreq, startFreq * 1.7),
        rng() * 6,
        randRange(rng, 0.08, 0.3),
        sampleRate,
      );
    }
    for (let i = 0; i < len; i += 1) {
      out[i] = (out[i] ?? 0) + (drops[i] ?? 0) * 0.55;
    }
    return out;
  }

  return [
    yield* renderChannel(createRng(Math.floor(rand() * 1e9))),
    yield* renderChannel(createRng(Math.floor(rand() * 1e9))),
  ];
}

const INTERIOR_RAIN_BANDS: ReadonlyArray<readonly [number, number, number]> = [
  [1_820, 14, 1],
  [2_740, 16, 0.8],
  [4_150, 18, 0.6],
  [6_200, 14, 0.35],
  [940, 8, 0.7],
];

export function* genRainInterior(sampleRate: number, rand: Rand): SoundGenerator {
  function* renderChannel(rng: Rand): Generator<undefined, Float32Array, unknown> {
    const rumble = processNoiseTail(sampleRate, 6, rng, (buf) => {
      biquadFilter(buf, 'lp', 1_300, 0.6, sampleRate);
      biquadFilter(buf, 'hp', 110, 0.7, sampleRate);
    });
    const len = rumble.length;
    const impulses = new Float32Array(len);
    for (let i = 0; i < 1_560; i += 1) {
      const bin = Math.floor(rng() * len);
      impulses[bin] = (impulses[bin] ?? 0) + (rng() * 2 - 1) * (0.2 + rng() ** 4 * 3);
    }
    const out = mixWeighted(len, [rumble, 0.8]);
    for (const [bandFreq, bandQ, bandGain] of INTERIOR_RAIN_BANDS) {
      const band = Float32Array.from(impulses);
      biquadFilterSweep(band, 'bp', () => bandFreq, bandQ, sampleRate, 2);
      for (let i = 0; i < len; i += 1) {
        out[i] = (out[i] ?? 0) + (band[i] ?? 0) * bandGain * 5;
      }
      yield;
    }
    for (let i = 0; i < 4; i += 1) {
      const startFreq = randRange(rng, 900, 1_600);
      mixCircular(
        out,
        sweepTone(sampleRate, 0.014, startFreq, startFreq * 1.8),
        rng() * 6,
        0.25,
        sampleRate,
      );
    }
    return out;
  }

  return [
    yield* renderChannel(createRng(Math.floor(rand() * 1e9))),
    yield* renderChannel(createRng(Math.floor(rand() * 1e9))),
  ];
}

export function genWind(sampleRate: number, rand: Rand): Float32Array {
  const low = noiseBuffer(sampleRate, 8.5, rand);
  const whistle = Float32Array.from(low);
  biquadFilterSweep(
    low,
    'bp',
    (frac) => {
      const sec = frac * 8.5;
      return 380 + 190 * Math.sin((TAU * sec) / 8) + 90 * Math.sin((TAU * sec) / 2.667 + 1);
    },
    1.3,
    sampleRate,
  );
  biquadFilterSweep(
    whistle,
    'bp',
    (frac) => {
      const sec = frac * 8.5;
      return 1_350 + 260 * Math.sin((TAU * sec) / 4 + 2);
    },
    9,
    sampleRate,
  );
  for (let i = 0; i < low.length; i += 1) {
    const t = i / sampleRate;
    low[i] =
      (low[i] ?? 0) * (0.7 + 0.3 * Math.sin((TAU * t) / 8 + 0.5)) +
      (whistle[i] ?? 0) * 0.22 * (0.5 + 0.5 * Math.sin((TAU * t) / 4 + 1)) ** 2;
  }
  return crossfadeTrim(low, sampleRate * 8, true);
}

export function* genSea(sampleRate: number, rand: Rand): SoundGenerator {
  const surf = noiseBuffer(sampleRate, 8.5, rand);
  const hiss = noiseBuffer(sampleRate, 8.5, rand);
  const crash = noiseBuffer(sampleRate, 8.5, rand);
  yield;
  biquadFilter(surf, 'lp', 1_100, 0.6, sampleRate);
  biquadFilter(surf, 'hp', 70, 0.7, sampleRate);
  biquadFilter(hiss, 'hp', 2_400, 0.7, sampleRate);
  biquadFilter(crash, 'bp', 520, 1.2, sampleRate);
  yield;
  for (let i = 0; i < surf.length; i += 1) {
    const t = i / sampleRate;
    const wavePhase = (t % 4) / 4;
    const swell = (0.5 - 0.5 * Math.cos(TAU * wavePhase)) ** 1.5;
    const crashEnv = Math.exp(-(((wavePhase - 0.5) / 0.05) ** 2));
    const hissEnv = Math.exp(-(((wavePhase - 0.68) / 0.16) ** 2));
    const subSwell = 0.5 - 0.5 * Math.cos((TAU * ((t + 1.3) % 2.667)) / 2.667);
    surf[i] =
      (surf[i] ?? 0) * (0.3 + 0.7 * swell + 0.25 * subSwell) +
      (crash[i] ?? 0) * crashEnv * 1.8 +
      (hiss[i] ?? 0) * hissEnv * 0.35;
  }
  return crossfadeTrim(surf, sampleRate * 8, true);
}

export function* genMusicDrone(sampleRate: number, rand: Rand): SoundGenerator {
  const loopDur = MUSIC_CONFIG.bar * 8;
  const len = Math.round(loopDur * sampleRate);

  function* renderChannel(rng: Rand): Generator<undefined, Float32Array, unknown> {
    const out = new Float32Array(len);
    for (let chordIdx = 0; chordIdx < 4; chordIdx += 1) {
      const chord = MUSIC_CHORDS[chordIdx]!;
      const chordTime = chordIdx * 4.8;
      const intervals: ReadonlyArray<readonly [number, number]> = [
        [0, 1],
        [7, 0.6],
        [12, 0.5],
        [chord.tones[1] + 12, 0.28],
      ];
      for (const [semitones, gain] of intervals) {
        mixCircular(
          out,
          sawPadVoice(sampleRate, midiToFreq(chord.root + semitones), 4.6, 1.3, 1.8, 0.0035, rng),
          chordTime - 0.5,
          gain * 0.3,
          sampleRate,
        );
        yield;
      }
    }
    mixCircular(
      out,
      sawPadVoice(sampleRate, midiToFreq(26), loopDur - 0.2, 2.5, 0.2, 0.002, rng),
      0.1,
      0.16,
      sampleRate,
    );
    yield;
    biquadFilterSweep(
      out,
      'lp',
      (frac) => 560 + 300 * Math.sin(TAU * frac * 2) + 120 * Math.sin(TAU * frac * 5 + 1),
      0.9,
      sampleRate,
      2,
    );
    yield;
    return out;
  }

  return [
    yield* renderChannel(createRng(Math.floor(rand() * 1e9))),
    yield* renderChannel(createRng(Math.floor(rand() * 1e9))),
  ];
}

const OST_PATTERN = [0, 0, 2, 0, 1, 0, 2, 0, 3, 0, 2, 0, 1, 0, 4, 2] as const;
const OST_ACCENTS = [
  1, 0.45, 0.7, 0.45, 0.85, 0.45, 0.7, 0.5, 1, 0.45, 0.7, 0.45, 0.85, 0.5, 0.8, 0.6,
] as const;

export function* genMusicOst(sampleRate: number): SoundGenerator {
  const loopDur = MUSIC_CONFIG.bar * 8;
  const out = new Float32Array(Math.round(loopDur * sampleRate));
  for (let step = 0; step < 128; step += 1) {
    const chord = MUSIC_CHORDS[(step >> 5) & 3]!;
    const stepInBar = step & 15;
    const toneIdx = OST_PATTERN[stepInBar] ?? 0;
    const accent = OST_ACCENTS[stepInBar] ?? 0.5;
    const note = bassPluckVoice(
      sampleRate,
      midiToFreq(chord.base + (chord.tones[toneIdx] ?? 0)),
      accent,
    );
    mixCircular(out, note, step * 0.15, 0.5 * (0.5 + 0.5 * accent), sampleRate);
    mixCircular(out, note, step * 0.15 + 0.45, 0.14, sampleRate);
    if ((step & 7) === 7) yield;
  }
  return out;
}

const PERC_FILL_TOMS: ReadonlyArray<readonly [number, number]> = [
  [12, 120],
  [13, 104],
  [14, 88],
  [15, 74],
];

export function* genMusicPerc(sampleRate: number, rand: Rand): SoundGenerator {
  const loopDur = MUSIC_CONFIG.bar * 4;
  const out = new Float32Array(Math.round(loopDur * sampleRate));

  const kick = (): Float32Array =>
    mixWeighted(
      Math.round(0.9 * sampleRate),
      [chirpTone(sampleRate, 0.9, 74, 34, 0.07, 0.24, 0.002), 1],
      [noiseBurst(sampleRate, rand, 0.4, 0.07, { lpFreq: 240 }), 1.2],
      [noiseBurst(sampleRate, rand, 0.05, 0.008, { bpFreq: 1_400, q: 0.8 }), 0.25],
    );
  const tom = (freq: number): Float32Array =>
    mixWeighted(
      Math.round(0.5 * sampleRate),
      [chirpTone(sampleRate, 0.5, freq, freq * 0.55, 0.05, 0.12, 0.002), 1],
      [noiseBurst(sampleRate, rand, 0.1, 0.02, { lpFreq: 600 }), 0.5],
    );
  const hat = (open: number): Float32Array =>
    noiseBurst(sampleRate, rand, 0.06, 0.008 + open * 0.01, { hpFreq: 6_500 });

  for (let bar = 0; bar < 4; bar += 1) {
    const barTime = bar * 2.4;
    mixCircular(out, kick(), barTime, 1, sampleRate);
    mixCircular(out, tom(104), barTime + 1.5, 0.55, sampleRate);
    if (bar % 2 === 1) {
      mixCircular(out, kick(), barTime + 2.1, 0.6, sampleRate);
    }
    for (let step = 0; step < 16; step += 1) {
      const isOffbeat = step % 4 === 2;
      const gain = isOffbeat ? 0.34 : step % 2 ? 0.11 : 0.2;
      mixCircular(out, hat(isOffbeat ? 1 : 0), barTime + step * 0.15, gain, sampleRate);
    }
    yield;
  }

  for (const [tomStep, tomFreq] of PERC_FILL_TOMS) {
    mixCircular(out, tom(tomFreq), 7.2 + tomStep * 0.15, 0.6, sampleRate);
  }
  return tanhLimit(out, 1.3);
}

export function* genMusicBrass(sampleRate: number): SoundGenerator {
  const loopDur = MUSIC_CONFIG.bar * 8;
  const out = new Float32Array(Math.round(loopDur * sampleRate));
  for (let chordIdx = 0; chordIdx < 4; chordIdx += 1) {
    const chord = MUSIC_CHORDS[chordIdx]!;
    const voices: ReadonlyArray<readonly [number, number]> = [
      [12, 1],
      [19, 0.7],
      [24 + chord.tones[1], 0.5],
      [24, 0.4],
    ];
    for (const [semitones, gain] of voices) {
      mixCircular(
        out,
        brassVoice(sampleRate, midiToFreq(chord.root + semitones), 4.7),
        chordIdx * 4.8 + 0.05,
        gain * 0.3,
        sampleRate,
      );
      yield;
    }
  }
  return out;
}

const MOTIF_A: ReadonlyArray<readonly [number, number]> = [
  [0, 62],
  [0.9, 69],
  [1.8, 70],
  [3, 65],
];

const MOTIF_B: ReadonlyArray<readonly [number, number]> = [
  [0, 62],
  [0.9, 69],
  [1.8, 72],
  [3, 67],
];

export function* genMusicMotif(sampleRate: number): SoundGenerator {
  const loopDur = MUSIC_CONFIG.bar * 8;
  const out = new Float32Array(Math.round(loopDur * sampleRate));
  const addNote = (time: number, note: number, gain: number): void => {
    const tone = bellTone(sampleRate, midiToFreq(note), 3.2);
    mixCircular(out, tone, time, gain, sampleRate);
    mixCircular(out, tone, time + 0.45, gain * 0.28, sampleRate);
    mixCircular(out, tone, time + 0.9, gain * 0.1, sampleRate);
  };
  for (const [noteTime, midiNote] of MOTIF_A) {
    addNote(noteTime, midiNote, 0.5);
    yield;
  }
  for (const [noteTime, midiNote] of MOTIF_B) {
    addNote(9.6 + noteTime, midiNote, 0.42);
    yield;
  }
  return out;
}

export function* genObjective(sampleRate: number): SoundGenerator {
  const out = allocSamples(sampleRate, 2.8);
  const arpNotes = [57, 62, 65, 69] as const;
  for (let idx = 0; idx < arpNotes.length; idx += 1) {
    const freq = midiToFreq(arpNotes[idx]!);
    mixAt(out, bellTone(sampleRate, freq, 1.6), idx * 0.15, 0.45 + idx * 0.08, sampleRate);
    mixAt(out, bassPluckVoice(sampleRate, freq, 1), idx * 0.15, 0.3, sampleRate);
  }
  mixAt(out, chirpTone(sampleRate, 0.8, 73.4, 36.7, 0.1, 0.25, 0.002), 0.45, 0.7, sampleRate);
  for (const note of [50, 57, 62, 64]) {
    mixAt(out, brassVoice(sampleRate, midiToFreq(note), 2.2), 0.45, 0.14, sampleRate);
    yield;
  }
  return out;
}

export function* genObjectiveAll(sampleRate: number): SoundGenerator {
  const out = allocSamples(sampleRate, 4.2);
  mixAt(out, chirpTone(sampleRate, 1, 73.4, 36.7, 0.1, 0.3, 0.002), 0, 0.9, sampleRate);
  mixAt(out, chirpTone(sampleRate, 1, 73.4, 36.7, 0.1, 0.3, 0.002), 0.6, 0.7, sampleRate);
  for (const note of [50, 57, 62, 65]) {
    mixAt(out, brassVoice(sampleRate, midiToFreq(note), 1.5), 0, 0.16, sampleRate);
    yield;
  }
  for (const note of [48, 55, 60, 64]) {
    mixAt(out, brassVoice(sampleRate, midiToFreq(note), 1.4), 0.6, 0.16, sampleRate);
    yield;
  }
  for (const note of [50, 57, 62, 65, 69]) {
    mixAt(out, brassVoice(sampleRate, midiToFreq(note), 2.9), 1.2, 0.17, sampleRate);
    yield;
  }
  const finale = [62, 65, 69, 74] as const;
  for (let idx = 0; idx < finale.length; idx += 1) {
    mixAt(
      out,
      bellTone(sampleRate, midiToFreq(finale[idx]!), 2),
      1.2 + idx * 0.15,
      0.4,
      sampleRate,
    );
  }
  return out;
}

const COMPLETE_BRASS: ReadonlyArray<readonly [number, number]> = [
  [38, 1],
  [50, 0.8],
  [57, 0.7],
  [62, 0.7],
  [66, 0.7],
  [69, 0.5],
];

export function* genComplete(sampleRate: number): SoundGenerator {
  const out = allocSamples(sampleRate, 6);
  mixAt(out, chirpTone(sampleRate, 1.4, 73.4, 36.7, 0.15, 0.4, 0.003), 0, 0.9, sampleRate);
  for (const [midiNote, voiceGain] of COMPLETE_BRASS) {
    mixAt(out, brassVoice(sampleRate, midiToFreq(midiNote), 5.6), 0, 0.14 * voiceGain, sampleRate);
    yield;
  }
  const chimeNotes = [62, 66, 69, 74, 78, 81] as const;
  for (let idx = 0; idx < chimeNotes.length; idx += 1) {
    const freq = midiToFreq(chimeNotes[idx]!);
    mixAt(out, bellTone(sampleRate, freq, 3), 0.3 + idx * 0.3, 0.42, sampleRate);
    mixAt(out, bellTone(sampleRate, freq, 3), 0.75 + idx * 0.3, 0.12, sampleRate);
  }
  return out;
}

const DEATH_VOICES = [73.42, 110, 146.83] as const;

export function genDeath(sampleRate: number, rand: Rand): Float32Array {
  const out = allocSamples(sampleRate, 3.8);
  const len = out.length;
  const phases = [0, 0, 0];
  for (let i = 0; i < len; i += 1) {
    const t = i / sampleRate;
    const pitchScale = Math.pow(2, -1.1 * (t / 3.8) ** 0.7);
    let sum = 0;
    for (let voice = 0; voice < 3; voice += 1) {
      const freq = DEATH_VOICES[voice]!;
      let phase = (phases[voice] ?? 0) + (freq * pitchScale * (1 + voice * 0.002)) / sampleRate;
      phase -= Math.floor(phase);
      phases[voice] = phase;
      sum += (2 * phase - 1) * (voice === 1 ? 0.6 : 1);
    }
    out[i] = sum * 0.3 * (1 - t / 3.8) ** 1.3 * (1 - Math.exp(-t / 0.01));
  }
  biquadFilterSweep(out, 'lp', expoCurve(1_500, 110, 0.7), 1.2, sampleRate);
  mixAt(out, chirpTone(sampleRate, 1.2, 82, 30, 0.12, 0.35, 0.002), 0, 1, sampleRate);
  mixAt(out, noiseBurst(sampleRate, rand, 0.3, 0.06, { lpFreq: 300 }), 0, 0.8, sampleRate);
  return out;
}

const OUTDOOR_IR_REFLECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0.062, 0.55],
  [0.089, 0.42],
  [0.118, 0.36],
  [0.151, 0.26],
  [0.178, 0.2],
  [0.243, 0.1],
];

export function genIrOutdoor(sampleRate: number, rand: Rand): [Float32Array, Float32Array] {
  const renderChannel = (rng: Rand, channel: number): Float32Array => {
    const out = allocSamples(sampleRate, 1.4);
    const scale = channel ? 1.07 : 0.96;
    for (const [time, gain] of OUTDOOR_IR_REFLECTIONS) {
      mixAt(
        out,
        noiseBurst(sampleRate, rng, 0.01, 0.0018, { hpFreq: 700, lpFreq: 5_500 }),
        time * scale + randRange(rng, 0, 0.006),
        gain * randRange(rng, 0.6, 1.15),
        sampleRate,
      );
    }
    const tail = noiseBuffer(sampleRate, 1.3, rng);
    biquadFilter(tail, 'hp', 300, 0.7, sampleRate);
    biquadFilterSweep(tail, 'lp', expoCurve(6e3, 900, 0.6), 0.7, sampleRate);
    mixAt(out, applyEnvelope(tail, sampleRate, decayEnvelope(0.27, 0.04)), 0.04, 0.045, sampleRate);
    return out;
  };
  return [
    renderChannel(createRng(Math.floor(rand() * 1e9)), 0),
    renderChannel(createRng(Math.floor(rand() * 1e9)), 1),
  ];
}

const SHED_IR_REFLECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0.018, 0.7],
  [0.031, 0.55],
  [0.047, 0.45],
  [0.093, 0.3],
  [0.139, 0.2],
];

export function genIrShed(sampleRate: number, rand: Rand): [Float32Array, Float32Array] {
  const renderChannel = (rng: Rand, channel: number): Float32Array => {
    const out = allocSamples(sampleRate, 2.2);
    const wash = noiseBuffer(sampleRate, 2.18, rng);
    biquadFilterSweep(wash, 'lp', expoCurve(5_200, 650, 0.5), 0.7, sampleRate);
    mixAt(out, applyEnvelope(wash, sampleRate, decayEnvelope(0.33, 0.006)), 0.012, 0.3, sampleRate);

    const boom = noiseBuffer(sampleRate, 2.1, rng);
    biquadFilter(boom, 'lp', 260, 0.7, sampleRate);
    mixAt(out, applyEnvelope(boom, sampleRate, decayEnvelope(0.4, 0.01)), 0.012, 0.5, sampleRate);

    const scale = channel ? 1.09 : 0.95;
    for (const [time, gain] of SHED_IR_REFLECTIONS) {
      mixAt(
        out,
        noiseBurst(sampleRate, rng, 0.008, 0.0015, { lpFreq: 4_500 }),
        time * scale,
        gain,
        sampleRate,
      );
    }
    return out;
  };
  return [
    renderChannel(createRng(Math.floor(rand() * 1e9)), 0),
    renderChannel(createRng(Math.floor(rand() * 1e9)), 1),
  ];
}
