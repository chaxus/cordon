import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  createSilentAudio,
  fxBusDry,
  fxBusMusic,
  fxBusWorld,
  fxEventAliases,
  fxImageCache,
  fxRenderSound,
  fxRenderSoundAsync,
  fxSoundBank,
  fxTime,
} from './bank';
import {
  biquadFilter,
  createRng,
  crossfadeTrim,
  hashName,
  mixCircular,
  peakAbs,
  tanhLimit,
} from './dsp';

function hashChannel(ch: Float32Array): string {
  return createHash('sha256')
    .update(Buffer.from(ch.buffer, ch.byteOffset, ch.byteLength))
    .digest('hex')
    .slice(0, 16);
}

describe('fx-synth DSP & bank', () => {
  it('PRNG, hash, circular mix, crossfade, biquad, and limiter behave deterministically', () => {
    const a = createRng(hashName('rifle_shot'));
    const b = createRng(hashName('rifle_shot'));
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);

    const dst = new Float32Array(10);
    mixCircular(dst, new Float32Array([1, 2, 3]), 0.8, 0.5, 10);
    expect(dst[8]).toBeCloseTo(0.5, 6);
    expect(dst[9]).toBeCloseTo(1.0, 6);
    expect(dst[0]).toBeCloseTo(1.5, 6);

    const trimmed = crossfadeTrim(new Float32Array([1, 1, 1, 1, 0, 0]), 4, true);
    expect(trimmed.length).toBe(4);
    expect(trimmed[0]).toBeGreaterThan(0);

    const filtered = biquadFilter(
      new Float32Array([1, 0, 0, 0, 0, 0, 0, 0]),
      'lp',
      2000,
      0.707,
      44100,
    );
    expect(peakAbs(filtered)).toBeGreaterThan(0);
    expect(peakAbs(filtered)).toBeLessThan(1);

    const limited = tanhLimit(new Float32Array([2, -2, 0]), 1.5);
    expect(Math.abs(limited[0] ?? 0)).toBeLessThanOrEqual(1.15);
    expect(limited[2]).toBe(0);
  });

  it('keeps all routing / alias / preload tables referencing valid bank entries', () => {
    const names = new Set(Object.keys(fxSoundBank));
    expect(names.size).toBe(58);
    for (const target of Object.values(fxEventAliases)) {
      expect(names.has(target)).toBe(true);
    }
    for (const target of Object.values(fxBusDry)) {
      expect(names.has(target)).toBe(true);
    }
    for (const target of Object.values(fxImageCache)) {
      expect(names.has(target)).toBe(true);
    }
    for (const name of fxBusMusic) {
      expect(names.has(name)).toBe(true);
    }
    for (const name of fxBusWorld) {
      expect(names.has(name)).toBe(true);
    }
    for (const name of fxTime) {
      expect(names.has(name)).toBe(true);
    }
  });

  it('matches bit-exact baseline hashes for representative sounds across all domains', () => {
    const expected: Record<string, { sr: number; len: number; loop: boolean; hashes: string[] }> = {
      rifle_shot: { sr: 44100, len: 14112, loop: false, hashes: ['7d7765400de71189'] },
      step_concrete: { sr: 32000, len: 9600, loop: false, hashes: ['22fa0d43186d8212'] },
      explosion: { sr: 44100, len: 132300, loop: false, hashes: ['9670ea3e82ac1851'] },
      music_signal: { sr: 32000, len: 640000, loop: true, hashes: ['eacb9485e682f9ef'] },
      ir_outdoor: {
        sr: 44100,
        len: 61740,
        loop: false,
        hashes: ['abde9f0815e1d610', 'f448357f47582035'],
      },
    };
    for (const [name, exp] of Object.entries(expected)) {
      const clip = fxRenderSound(name, 0);
      expect(clip).not.toBeNull();
      expect(clip!.sampleRate).toBe(exp.sr);
      expect(clip!.loop).toBe(exp.loop);
      expect(clip!.channels[0]?.length).toBe(exp.len);
      expect(clip!.channels.map(hashChannel)).toEqual(exp.hashes);
    }
  });

  it('renders generator sounds incrementally via fxRenderSoundAsync with identical output', () => {
    const syncClip = fxRenderSound('rifle_tail_in', 0)!;
    const job = fxRenderSoundAsync('rifle_tail_in', 0)!;
    let steps = 0;
    let asyncClip = job.step();
    while (!asyncClip) {
      steps += 1;
      asyncClip = job.step();
    }
    expect(steps).toBeGreaterThan(0);
    expect(asyncClip.channels.map(hashChannel)).toEqual(syncClip.channels.map(hashChannel));
  });

  it('normalizes every non-heavy one-shot to its target peak with finite samples and provides silent fallback', () => {
    for (const name of ['ui_click', 'ui_hover', 'radio_squelch', 'rifle_dry', 'jump', 'hurt']) {
      const spec = fxSoundBank[name]!;
      const clip = fxRenderSound(name, 0)!;
      let peak = 0;
      for (const ch of clip.channels) {
        for (let i = 0; i < ch.length; i += 1) {
          expect(Number.isFinite(ch[i])).toBe(true);
        }
        peak = Math.max(peak, peakAbs(ch));
      }
      expect(peak).toBeCloseTo(spec.peak, 5);
    }

    const silent = createSilentAudio();
    expect(silent.silent).toBe(true);
    expect(silent.names.length).toBe(58);
    expect(fxRenderSound('nonexistent_sound')).toBeNull();
    expect(fxRenderSoundAsync('nonexistent_sound')).toBeNull();
  });
});
