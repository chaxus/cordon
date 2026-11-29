/**
 * Per-weapon gunshot generators (SMG, shotgun, pistol). The TR-4 keeps `genRifleShot` in weapons.ts.
 */
import {
  allocSamples,
  chirpTone,
  mixAt,
  noiseBurst,
  partialRing,
  scaleBuffer,
  tanhLimit,
  type Rand,
} from './dsp';

const SMG_PITCH = [1, 1.04, 0.965, 1.02] as const;
const SMG_TONE = [1, 0.92, 1.08, 1.03] as const;

/** VX-9 PDW: tight high-mid crack, almost no low end, gone within one 62 ms cycle at 960 rpm. */
export function genSmgShot(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const pitch = SMG_PITCH[variant & 3] ?? 1;
  const tone = SMG_TONE[variant & 3] ?? 1;
  const out = allocSamples(sampleRate, 0.2);

  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.008, 7e-4, { hpFreq: 3_400 * tone }),
    0,
    2.4,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.07, 0.011, { hpFreq: 900, lpFreq: 7_500, att: 5e-4 }),
    1e-4,
    1.4,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.04, 0.005, { bpFreq: 1_650 * pitch, q: 2.6, att: 4e-4 }),
    0,
    0.95,
    sampleRate,
  );
  mixAt(
    out,
    chirpTone(sampleRate, 0.05, 240 * pitch, 110 * pitch, 0.01, 0.009, 0.002),
    0,
    0.22,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.07, 0.01, { hpFreq: 5_800 }), 5e-4, 0.3, sampleRate);

  const clack = 0.021 + (variant - 1.5) * 0.001;
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.03,
      [
        [3_050 * pitch, 0.004, 1],
        [4_700 * pitch, 0.003, 0.6],
        [1_650 * pitch, 0.006, 0.4],
      ],
      rand,
    ),
    clack,
    0.2,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.008, 0.0012, { bpFreq: 3_800, q: 1.4 }),
    clack,
    0.22,
    sampleRate,
  );

  return tanhLimit(scaleBuffer(out, 0.5), 2.6);
}

const SHOTGUN_PITCH = [1, 0.95, 1.05] as const;
const SHOTGUN_TONE = [1, 1.1, 0.92] as const;

/** M87 12-gauge: low sub boom and chest thump under a broadband blast with a long dark body. */
export function genShotgunShot(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const pitch = SHOTGUN_PITCH[variant % 3] ?? 1;
  const tone = SHOTGUN_TONE[variant % 3] ?? 1;
  const out = allocSamples(sampleRate, 0.6);

  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.016, 0.0016, { hpFreq: 1_600 * tone }),
    0,
    1.8,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.12, 0.014, { hpFreq: 140, lpFreq: 6_500, att: 8e-4 }),
    0,
    1.9,
    sampleRate,
  );
  mixAt(
    out,
    chirpTone(sampleRate, 0.32, 105 * pitch, 36 * pitch, 0.04, 0.075, 0.0025),
    0,
    1.25,
    sampleRate,
  );
  mixAt(
    out,
    chirpTone(sampleRate, 0.12, 230 * pitch, 72 * pitch, 0.014, 0.026, 0.0012),
    0,
    0.8,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.5, 0.075, {
      hpFreq: 110 * pitch,
      lpFreq: 1_500 * pitch * tone,
      att: 0.002,
    }),
    0,
    1.8,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.18, 0.03, { bpFreq: 420 * pitch, q: 1.6, att: 0.0015 }),
    0,
    0.9,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.22, 0.04, { hpFreq: 4_000 }), 0.001, 0.26, sampleRate);
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.12,
      [
        [1_180 * pitch, 0.03, 1],
        [2_640 * pitch, 0.02, 0.5],
      ],
      rand,
    ),
    0.004,
    0.06,
    sampleRate,
  );

  return tanhLimit(scaleBuffer(out, 0.4), 1.8);
}

const PISTOL_PITCH = [1, 1.035, 0.97, 1.015] as const;
const PISTOL_TONE = [1, 0.94, 1.07, 1.02] as const;

/** P12 9 mm: snappy mid pop, small thump, slide tick and return; shorter tail than the rifle. */
export function genPistolShot(sampleRate: number, rand: Rand, variant: number): Float32Array {
  const pitch = PISTOL_PITCH[variant & 3] ?? 1;
  const tone = PISTOL_TONE[variant & 3] ?? 1;
  const out = allocSamples(sampleRate, 0.26);

  mixAt(out, noiseBurst(sampleRate, rand, 0.01, 9e-4, { hpFreq: 2_200 * tone }), 0, 2, sampleRate);
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.06, 0.008, { bpFreq: 1_100 * pitch, q: 1.8, att: 5e-4 }),
    0,
    1.3,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.14, 0.017, {
      hpFreq: 350,
      lpFreq: 3_200 * pitch * tone,
      att: 8e-4,
    }),
    0,
    1.4,
    sampleRate,
  );
  mixAt(
    out,
    chirpTone(sampleRate, 0.07, 190 * pitch, 70 * pitch, 0.012, 0.016, 0.0015),
    0,
    0.45,
    sampleRate,
  );
  mixAt(out, noiseBurst(sampleRate, rand, 0.08, 0.014, { hpFreq: 5_000 }), 5e-4, 0.2, sampleRate);

  const slide = 0.018 + (variant - 1.5) * 0.001;
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.04,
      [
        [2_600 * pitch, 0.005, 1],
        [4_100 * pitch, 0.004, 0.6],
        [1_250 * pitch, 0.008, 0.4],
      ],
      rand,
    ),
    slide,
    0.22,
    sampleRate,
  );
  mixAt(
    out,
    noiseBurst(sampleRate, rand, 0.01, 0.0015, { bpFreq: 3_400, q: 1.2 }),
    slide,
    0.22,
    sampleRate,
  );
  mixAt(
    out,
    partialRing(
      sampleRate,
      0.04,
      [
        [2_100 * pitch, 0.006, 1],
        [3_300 * pitch, 0.004, 0.5],
      ],
      rand,
    ),
    slide + 0.022,
    0.16,
    sampleRate,
  );

  return tanhLimit(scaleBuffer(out, 0.48), 2.1);
}
