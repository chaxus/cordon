import { readDefined } from '../core/prelude';
import {
  fxBusDry,
  fxBusMusic,
  fxBusWorld,
  fxClamp,
  fxEventAliases,
  fxImageCache,
  fxParamV,
  fxRenderSound,
  fxRenderSoundAsync,
  fxSetPos,
  fxSoundBank,
  fxTime,
} from './fx-synth';
import type { EngineModule, GameContext } from '../context';

import { log } from '../core/log';
import { GameEvents, type GameEventName } from '../core/events';
import { runVariations } from '../core/run-variations';
import { DEFAULT_KEY_CODE_TO_ACTION } from './keybinds';
import { resolveLevelDef } from '../world/levels';
import { createAppVoice } from '../../i18n/voice';
import {
  createRadioDsp,
  normalizeRadioMode,
  type RadioMood,
  type RadioVoiceMode,
} from './radio-dsp';

interface SoundDef {
  n: number;
  isIR?: number;
  loop?: number;
  bus?: string;
  max?: number;
  pri?: number;
  ref?: number;
  roll?: number;
  music?: number;
  boot?: number;
}

const soundBank: Record<string, SoundDef> = fxSoundBank;
const eventAliases: Record<string, string> = fxEventAliases;
const impactBySurface: Record<string, string> = fxBusDry;
const stepBySurface: Record<string, string> = fxImageCache;
const musicBus: ReadonlySet<string> = fxBusMusic;

type RuntimeAudio = BaseAudioContext & {
  resume: () => Promise<void>;
  suspend: (when?: number) => Promise<void>;
};

interface AudioShared {
  bufs: Map<string, AudioBuffer>;
}

interface ShotOpts {
  surface?: string;
  variant?: number | null;
  delay?: number;
  pos?: { x?: number; y?: number; z?: number } | number[] | null;
  gain?: number;
  pitch?: number;
  jitter?: number;
  ref?: number;
  roll?: number | null;
  offset?: number;
  hrtf?: boolean;
  fade?: number;
  bus?: string;
  _auto?: boolean;
}

interface AudioPos {
  x: number;
  y: number;
  z: number;
}

type VoiceBus = 'world' | 'near' | 'dry' | 'music';
type GainBus = 'world' | 'near' | 'amb' | 'dry' | 'music';

interface Voice {
  g: GainNode;
  pan: PannerNode | null;
  src: AudioBufferSourceNode | null;
  end: number;
  start: number;
  name: string;
  pri: number;
}

interface AudioBox {
  min: AudioPos;
  max: AudioPos;
}

type RenderedClip = NonNullable<ReturnType<typeof fxRenderSound>>;
type SynthStep = NonNullable<ReturnType<typeof fxRenderSoundAsync>>;
type ReadyFn = (buf: AudioBuffer) => void;

interface SynthJob {
  name: string;
  v: number;
  k: string;
  steps: SynthStep | null;
}

type LoopPosIn = { x?: number; y?: number; z?: number } | number[];

interface LoopControl {
  alive: boolean;
  setPos: (pos: LoopPosIn) => void;
  setGain: (gain: number) => void;
  setPitch: (pitch: number) => void;
  stop: (fade?: number) => void;
}

interface LoopVoice {
  name: string;
  alive: boolean;
  vT: number;
  viewmodelHash1: number;
  px: number;
  py: number;
  pz: number;
  gT: number;
  viewmodelKnuckleSpread: number;
  pT: number;
  viewmodelPalmWidth: number;
  src: AudioBufferSourceNode | null;
  g: GainNode;
  pan: PannerNode | null;
  rate: number;
  d?: number;
  setPos: (pos: LoopPosIn) => void;
  setGain: (gain: number) => void;
  setPitch: (pitch: number) => void;
  stop: (fade?: number) => void;
}

interface MusicLayer {
  g: GainNode;
  rand: AudioBufferSourceNode;
  bufCount: number;
  c?: number;
}

interface MusicBed {
  playing: boolean;
  layers: Record<string, MusicLayer | undefined>;
  levelHash3?: number;
}

interface AudioEnemy {
  alive?: boolean;
  type?: string;
  pos?: AudioPos;
}

interface TrackState {
  loadBuffer: null;
  type: string;
  lx: number;
  ly: number;
  lz: number;
  d: number;
  tune: number;
  speed: number;
  h?: LoopControl | null;
}

interface RelayHum {
  id: unknown;
  index: number;
  pos: AudioPos;
  h: LoopControl;
}

interface AudioEvent {
  suppressed?: unknown;
  phase?: unknown;
  kind?: unknown;
  text?: unknown;
  fallbackText?: unknown;
  mood?: unknown;
  surface?: unknown;
  pos?: unknown;
  point?: unknown;
  enemy?: unknown;
  shotPitch?: unknown;
  shotGain?: unknown;
  reloadPitch?: unknown;
  part?: unknown;
  from?: unknown;
  dir?: unknown;
  sprint?: unknown;
  speed?: unknown;
  amount?: unknown;
  type?: unknown;
  time?: unknown;
  melee?: unknown;
  crash?: unknown;
  size?: unknown;
  id?: unknown;
  index?: unknown;
  intensity?: unknown;
  state?: unknown;
}

interface SelfTestOpts {
  seconds?: number;
  interior?: boolean;
}

const asEnemy = function asEnemy(value: unknown): AudioEnemy | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  return value;
};

const asAudioEvent = function asAudioEvent(value: unknown): AudioEvent {
  if (!value || typeof value !== 'object') {
    return {};
  }
  return value;
};

const asRecord = function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  return value as Record<string, unknown>;
};

const readBoxes = function readBoxes(value: unknown): AudioBox[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const boxes: AudioBox[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const box = item as Record<string, unknown>;
    const min = readPos(box['min']);
    const max = readPos(box['max']);
    if (min && max) {
      boxes.push({ min, max });
    }
  }
  return boxes;
};

function readPos(value: unknown): AudioPos | null {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const pos = value as Record<string, unknown>;
  const posX = pos['x'];
  const posY = pos['y'];
  const posZ = pos['z'];
  if (typeof posX !== 'number' || typeof posY !== 'number' || typeof posZ !== 'number') {
    return null;
  }
  return { x: posX, y: posY, z: posZ };
}

const ctxString = function ctxString(
  mod: EngineModule | undefined,
  key: string,
  fallback: string,
): string {
  const value = mod?.[key];
  return typeof value === 'string' ? value : fallback;
};

const createAudio = async function createAudio(ctx: GameContext) {
  const AudioContextClass =
    typeof window < 'u' && (window.AudioContext ?? window.webkitAudioContext);
  let audioContext = null;
  try {
    if (AudioContextClass) {
      audioContext = new AudioContextClass({ latencyHint: 'interactive' });
    }
  } catch {
    audioContext = null;
  }
  return (() => {
    if (audioContext) {
      return createAudioRuntime(ctx, audioContext, null);
    }
    return (log.warn('[audio] WebAudio unavailable \u2014 running silent'), fxSetPos());
  })();
};
function createAudioRuntime(ctx: GameContext, audioCtx: RuntimeAudio, shared: AudioShared | null) {
  const seaTerrain = resolveLevelDef(ctx.params).terrain;
  const events = ctx.events,
    rand = Math.random,
    isRunning = (): boolean => (shared ? true : audioCtx.state === 'running'),
    buffers = (() => {
      if (shared) {
        return shared.bufs;
      }
      return new Map<string, AudioBuffer>();
    })(),
    readyCbs = new Map<string, ReadyFn[]>();
  let synthMs = 0,
    bufCount = 0,
    bootMs = 0;
  function loadBuffer(name: string, spec: RenderedClip): AudioBuffer {
    const first = spec.channels[0];
    if (!first) {
      throw new TypeError("Cannot read properties of undefined (reading 'length')");
    }
    const pe = audioCtx.createBuffer(spec.channels.length, first.length, spec.sampleRate);
    for (let ye = 0; ye < spec.channels.length; ye += 1) {
      const channel = spec.channels[ye];
      if (!channel) {
        throw new TypeError("Cannot read properties of undefined (reading 'length')");
      }
      pe.getChannelData(ye).set(channel);
    }
    buffers.set(name, pe);
    bufCount += 1;
    const ge = readyCbs.get(name);
    if (ge) {
      readyCbs.delete(name);
      for (const ye of ge) {
        try {
          ye(pe);
        } catch (Le: unknown) {
          log.error('[audio] ready callback', Le);
        }
      }
    }
    return pe;
  }
  const irSampleRate = (te: string): undefined | number =>
    soundBank[te]?.isIR ? audioCtx.sampleRate : undefined;
  const synthVariant = function synthVariant(name: string, variant: number): AudioBuffer {
    const pe = performance.now(),
      ge = loadBuffer(
        name + '#' + variant,
        fxRenderSound(name, variant, irSampleRate(name)) ??
          ((): never => {
            throw new TypeError("Cannot read properties of null (reading 'channels')");
          })(),
      );
    return ((synthMs += performance.now() - pe), ge);
  };
  const synthQueue: SynthJob[] = [],
    queuedNames = new Set();
  for (const te of [...fxBusWorld, ...Object.keys(fxSoundBank)]) {
    const he = soundBank[te];
    if (!(!he || queuedNames.has(te))) {
      queuedNames.add(te);
      for (let pe = 0; pe < he.n; pe += 1) {
        if (!buffers.has(te + '#' + pe)) {
          ((): number | AudioBuffer => {
            if (he.boot) {
              return synthVariant(te, pe);
            }
            return synthQueue.push({ name: te, v: pe, k: te + '#' + pe, steps: null });
          })();
        }
      }
    }
  }
  bootMs = synthMs;
  let resolveReady: (value?: void) => void = (): void => {};
  const readyPromise = new Promise<void>((resolve): void => {
    resolveReady = resolve;
  });
  const pumpSynthQueue = function pumpSynthQueue(): void {
    const te = performance.now();
    for (; synthQueue.length;) {
      const he = synthQueue[0];
      if (!he) {
        break;
      }
      if (buffers.has(he.k)) {
        synthQueue.shift();
        continue;
      }
      if (!he.steps) {
        const job = fxRenderSoundAsync(he.name, he.v, irSampleRate(he.name));
        if (!job) {
          throw new TypeError("Cannot read properties of null (reading 'step')");
        }
        he.steps = job;
      }
      let pe: RenderedClip | null = null;
      try {
        pe = he.steps.step();
      } catch (ge: unknown) {
        log.error(`[audio] synthesis failed for ${he.k}`, ge);
        synthQueue.shift();
        continue;
      }
      if (pe) {
        loadBuffer(he.k, pe);
        synthQueue.shift();
        onBufferReadyHook(he.name);
      }
      if (performance.now() - te > 6) {
        break;
      }
    }
    synthMs += performance.now() - te;
    if (synthQueue.length) {
      setTimeout(pumpSynthQueue, 12);
    } else {
      resolveReady();
    }
  };
  if (shared) {
    resolveReady();
  } else {
    setTimeout(pumpSynthQueue, 120);
  }
  const whenBufferReady = function whenBufferReady(
    name: string,
    variant: number,
    cb: ReadyFn,
  ): void {
    const ge = name + '#' + variant;
    const ye = buffers.get(ge);
    if (ye) {
      cb(ye);
      return;
    }
    const waiters = readyCbs.get(ge) ?? [];
    waiters.push(cb);
    readyCbs.set(ge, waiters);
    const Le = synthQueue.findIndex((ke): boolean => ke.k === ge);
    const queued = synthQueue[Le];
    if (Le > 0 && queued && !queued.steps) {
      const [ke] = synthQueue.splice(Le, 1);
      if (ke) {
        synthQueue.splice(synthQueue[0]?.steps ? 1 : 0, 0, ke);
      }
    }
  };
  const makeGain = (te: number) => {
      const he = audioCtx.createGain();
      return ((he.gain.value = te), he);
    },
    masterIn = makeGain(1),
    compressor = audioCtx.createDynamicsCompressor(),
    preDriveGain = makeGain(0.45),
    softClipper = audioCtx.createWaveShaper(),
    masterVolumeGain = makeGain(0.9);
  compressor.threshold.value = -10;
  compressor.knee.value = 6;
  compressor.ratio.value = 6;
  compressor.attack.value = 0.002;
  compressor.release.value = 0.14;
  {
    const he = new Float32Array(2_049);
    for (let pe = 0; pe < 2_049; pe += 1) {
      const ge = ((pe / 2_048) * 2 - 1) * 2,
        ye = Math.abs(ge);
      he[pe] = Math.sign(ge) * (ye <= 0.6 ? ye : 0.6 + 0.4 * Math.tanh((ye - 0.6) / 0.4));
    }
    softClipper.curve = he;
    try {
      softClipper.oversample = '2x';
    } catch {}
  }
  masterIn.connect(compressor);
  compressor.connect(preDriveGain);
  preDriveGain.connect(softClipper);
  softClipper.connect(masterVolumeGain);
  masterVolumeGain.connect(audioCtx.destination);
  const muffleFilter = audioCtx.createBiquadFilter();
  muffleFilter.type = 'lowpass';
  muffleFilter.frequency.value = 2e4;
  muffleFilter.Q.value = 0.5;
  const pauseFadeGain = makeGain(1);
  muffleFilter.connect(pauseFadeGain);
  pauseFadeGain.connect(masterIn);
  const buses = {
    world: makeGain(1),
    near: makeGain(0.95),
    amb: makeGain(0.55),
    dry: makeGain(1),
    music: makeGain(0.62),
  };
  buses.world.connect(muffleFilter);
  buses.near.connect(muffleFilter);
  buses.amb.connect(muffleFilter);
  buses.dry.connect(masterIn);
  const musicDuckGain = makeGain(1);
  buses.music.connect(musicDuckGain);
  musicDuckGain.connect(masterIn);
  const reverbSend = makeGain(1),
    outdoorSend = makeGain(1),
    indoorSend = makeGain(0),
    outdoorReverb = audioCtx.createConvolver(),
    indoorReverb = audioCtx.createConvolver(),
    outdoorReturn = makeGain(0.75),
    indoorReturn = makeGain(0.95),
    worldReverbSend = makeGain(0.9),
    nearReverbSend = makeGain(0.32),
    musicReverbSend = makeGain(0.2);
  buses.world.connect(worldReverbSend);
  worldReverbSend.connect(reverbSend);
  buses.near.connect(nearReverbSend);
  nearReverbSend.connect(reverbSend);
  reverbSend.connect(outdoorSend);
  reverbSend.connect(indoorSend);
  outdoorSend.connect(outdoorReverb);
  indoorSend.connect(indoorReverb);
  outdoorReverb.connect(outdoorReturn);
  indoorReverb.connect(indoorReturn);
  outdoorReturn.connect(muffleFilter);
  indoorReturn.connect(muffleFilter);
  buses.music.connect(musicReverbSend);
  musicReverbSend.connect(indoorReverb);
  whenBufferReady('ir_outdoor', 0, (te: AudioBuffer): void => {
    outdoorReverb.buffer = te;
  });
  whenBufferReady('ir_shed', 0, (te: AudioBuffer): void => {
    indoorReverb.buffer = te;
  });
  const setNodePosition = function setNodePosition(
    node: PannerNode,
    x: number,
    y: number,
    z: number,
  ): void {
    if (node.positionX) {
      node.positionX.value = x;
      node.positionY.value = y;
      node.positionZ.value = z;
    } else {
      node.setPosition(x, y, z);
    }
  };
  const makePanner = function makePanner(hrtf: boolean) {
    const he = audioCtx.createPanner();
    return (
      (he.panningModel = hrtf ? 'HRTF' : 'equalpower'),
      (he.distanceModel = 'inverse'),
      (he.refDistance = 3),
      (he.rolloffFactor = 0.6),
      (he.maxDistance = 400),
      (he.coneInnerAngle = 360),
      he
    );
  };
  const voicePools: Record<VoiceBus, Voice[]> = { world: [], near: [], dry: [], music: [] };
  const poolFor = function poolFor(bus: string | undefined): Voice[] {
    if (bus === 'world' || bus === 'near' || bus === 'dry' || bus === 'music') {
      return voicePools[bus];
    }
    return voicePools.near;
  };
  const connectToBus = function connectToBus(node: AudioNode, bus: string | undefined): void {
    const name: GainBus =
      bus === 'near' || bus === 'amb' || bus === 'dry' || bus === 'music' ? bus : 'world';
    node.connect(buses[name]);
  };
  const allocVoice = function allocVoice(bus: VoiceBus, spatial: boolean): void {
    const pe: Voice = {
      g: makeGain(0),
      pan: null,
      src: null,
      end: 0,
      start: 0,
      name: '',
      pri: 0,
    };
    if (spatial) {
      const pan = makePanner(false);
      pe.pan = pan;
      pe.g.connect(pan);
      pan.connect(buses[bus]);
    } else {
      pe.g.connect(buses[bus]);
    }
    voicePools[bus].push(pe);
  };
  for (let te = 0; te < 22; te += 1) {
    allocVoice('world', true);
  }
  for (let te = 0; te < 12; te += 1) {
    allocVoice('near', false);
  }
  for (let te = 0; te < 8; te += 1) {
    allocVoice('dry', false);
  }
  for (let te = 0; te < 3; te += 1) {
    allocVoice('music', false);
  }
  const listenerPos = { x: 0, y: 1.7, z: 0 };
  let unlocked = false,
    isPaused = false,
    volume = 0.9,
    gameState = ctxString(ctx.game, 'state', 'title'),
    interiorTarget = 0,
    interiorMix = 0,
    intensityFloor = 0,
    combatHeat = 0,
    musicIntensity = 0,
    muffle = 0,
    musicDuck = 1,
    pauseFade = 1,
    ambienceLevel = 0,
    lastShotTime = -9,
    lastTailTime = -9,
    shotVariant = 0,
    se = -9,
    ae = -9,
    lastEarRingTime = -9,
    ce = -9,
    ve = -9,
    eRef = -9,
    Te = -9;
  const Pe: Record<string, number> = {},
    Re = { autoIntensity: true };
  const pickVoiceSlot = function pickVoiceSlot(
    pool: Voice[],
    name: string,
    meta: SoundDef,
    now: number,
  ) {
    let ye = null,
      Le = 0,
      ke = null,
      Ue = null;
    for (let ct = 0; ct < pool.length; ct += 1) {
      const De = readDefined(pool[ct]);
      if (De.end <= now) {
        if (!ye) {
          ye = De;
        }
        continue;
      }
      if (De.name === name) {
        Le += 1;
        if (!ke || De.start < ke.start) {
          ke = De;
        }
      }
      if (!Ue || De.pri < Ue.pri || (De.pri === Ue.pri && De.start < Ue.start)) {
        Ue = De;
      }
    }
    return (() => {
      if (Le >= (meta.max || 4)) {
        return ke;
      }
      return (
        ye ??
        (() => {
          if (Ue && Ue.pri <= (meta.pri ?? Number.NaN)) {
            return Ue;
          }
          return null;
        })()
      );
    })();
  };
  const playOneShot = function playOneShot(name: string, optsIn: ShotOpts | null = null): boolean {
    const opts = optsIn ?? {};
    name = eventAliases[name] || name;
    if (opts.surface) {
      name === 'impact_concrete'
        ? (name = impactBySurface[opts.surface] || name)
        : name === 'step_concrete' && (name = stepBySurface[opts.surface] || name);
    }
    const pe = soundBank[name];
    if (!pe || pe.loop || pe.isIR || !isRunning()) {
      return false;
    }
    let ge = opts.variant;
    if (ge === null || ge === undefined) {
      ge =
        ((Pe[name] || 0) +
          1 +
          ((): 0 | 1 => {
            if ((pe.n ?? 0) > 2 && rand() < 0.3) {
              return 1;
            }
            return 0;
          })()) %
        (pe.n ?? 1);
      Pe[name] = ge;
    } else {
      ge %= pe.n ?? 1;
    }
    const variant = ge;
    let ye = buffers.get(name + '#' + variant);
    if (!ye) {
      if (musicBus.has(name)) {
        const Ht = audioCtx.currentTime;
        return (
          whenBufferReady(name, variant, (): void => {
            if (audioCtx.currentTime - Ht < 2.5) {
              playOneShot(name, Object.assign({}, opts, { variant }));
            }
          }),
          false
        );
      }
      ye = synthVariant(name, variant);
    }
    const Le = audioCtx.currentTime,
      ke = opts.pos,
      Ue = Boolean(ke) && pe.bus === 'world',
      ct = (() => {
        if (Ue) {
          return voicePools.world;
        }
        return poolFor(pe.bus === 'world' ? 'near' : pe.bus);
      })(),
      De = pickVoiceSlot(ct, name, pe, Le);
    if (!De) {
      return false;
    }
    let it = Le + (opts.delay || 0);
    const gt = De.g.gain;
    gt.cancelScheduledValues(Le);
    if (De.end > Le && De.src) {
      const src = De.src;
      gt.setTargetAtTime(0, Le, 0.004);
      try {
        src.stop(Le + 0.025);
      } catch {}
      it = Math.max(it, Le + 0.025);
    }
    const Ot = opts.jitter ?? 0.035,
      xn = fxClamp((opts.pitch || 1) * (1 + (rand() * 2 - 1) * Ot), 0.25, 4);
    gt.setValueAtTime((opts.gain ?? 1) * (1 - rand() * 0.08), it);
    if (Ue) {
      const Ht = (() => {
        if (Array.isArray(ke)) {
          return {
            x: ke[0] ?? 0,
            y: ke[1] ?? 0,
            z: ke[2] ?? 0,
          };
        }
        return readPos(ke) ?? { x: 0, y: 0, z: 0 };
      })();
      const pan = De.pan;
      if (!pan) {
        throw new TypeError("Cannot read properties of null (reading 'positionX')");
      }
      setNodePosition(pan, Ht.x || 0, Ht.y || 0, Ht.z || 0);
      pan.refDistance = opts.ref || pe.ref || 3;
      pan.rolloffFactor = opts.roll ?? pe.roll ?? 0.6;
    }
    const $shared = audioCtx.createBufferSource();
    return (
      ($shared.buffer = ye),
      ($shared.playbackRate.value = xn),
      $shared.connect(De.g),
      $shared.addEventListener('ended', (): void => {
        try {
          $shared.disconnect();
        } catch {}
      }),
      $shared.start(it),
      (De.src = $shared),
      (De.start = it),
      (De.end = it + ye.duration / xn + 0.03),
      (De.name = name),
      (De.pri = pe.pri || 0),
      true
    );
  };
  const We = new Set<LoopVoice>(),
    Ne = new Set<LoopVoice>(),
    dt = (): void => {},
    Ie: LoopControl = { setPos: dt, setGain: dt, setPitch: dt, stop: dt, alive: false };
  let xe = false;
  const playLoop = function playLoop(name: string, optsIn: ShotOpts | null = null) {
    let opts = optsIn ?? {};
    const pe = soundBank[name];
    if (!pe || !pe.loop) {
      return Ie;
    }
    const ge = (name === 'spotter_rotor' || name === 'lurcher_servo') && !opts._auto;
    if (ge && !opts.hrtf) {
      opts = Object.assign({ hrtf: true }, opts);
    }
    const ye: LoopVoice = {
      name: name,
      alive: true,
      vT: 1,
      viewmodelHash1: 1,
      px: 0,
      py: 0,
      pz: 0,
      gT: opts.gain ?? 1,
      viewmodelKnuckleSpread: 0,
      pT: opts.pitch || 1,
      viewmodelPalmWidth: opts.pitch || 1,
      src: null,
      g: makeGain(0),
      pan: null,
      rate: opts.fade || 6,
      setPos(): void {},
      setGain(): void {},
      setPitch(): void {},
      stop(): void {},
    };
    let Le: GainNode | PannerNode = ye.g;
    if (opts.pos) {
      ye.pan = makePanner(Boolean(opts.hrtf));
      ye.pan.refDistance = opts.ref || pe.ref || 3;
      ye.pan.rolloffFactor = opts.roll ?? pe.roll ?? 0.6;
      ye.g.connect(ye.pan);
      Le = ye.pan;
    }
    connectToBus(Le, opts.bus || (opts.pos ? 'world' : pe.music ? 'music' : 'amb'));
    ye.setPos = (ke: LoopPosIn): void => {
      if (!ye.pan || !ke) {
        return;
      }
      if (Array.isArray(ke)) {
        const posX = ke[0];
        const posY = ke[1];
        const posZ = ke[2];
        if (typeof posX !== 'number' || typeof posY !== 'number' || typeof posZ !== 'number') {
          return;
        }
        ye.px = posX;
        ye.py = posY;
        ye.pz = posZ;
      } else {
        ye.px = ke.x || 0;
        ye.py = ke.y || 0;
        ye.pz = ke.z || 0;
      }
      if (Number.isFinite(ye.px + ye.py + ye.pz)) {
        setNodePosition(ye.pan, ye.px, ye.py, ye.pz);
      }
    };
    ye.setGain = (ke: number): void => {
      ye.gT = Math.max(0, ke || 0);
    };
    ye.setPitch = (ke: number): void => {
      ye.pT = fxClamp(ke || 1, 0.25, 4);
    };
    ye.stop = (ke?: number): void => {
      if (!ye.alive) {
        return;
      }
      ye.alive = false;
      We.delete(ye);
      Ne.delete(ye);
      const Ue = ke ?? 0.18,
        ct = audioCtx.currentTime;
      try {
        ye.g.gain.setValueAtTime(ye.viewmodelKnuckleSpread, ct);
        ye.g.gain.linearRampToValueAtTime(0, ct + Ue);
        if (ye.src) {
          ye.src.stop(ct + Ue + 0.03);
        }
      } catch {}
      setTimeout(
        (): void => {
          try {
            if (ye.src) {
              ye.src.disconnect();
            }
            ye.g.disconnect();
            if (ye.pan) {
              ye.pan.disconnect();
            }
          } catch {}
        },
        (Ue + 0.3) * 1e3,
      );
    };
    if (opts.pos) {
      ye.setPos(opts.pos);
    }
    whenBufferReady(name, 0, (ke: AudioBuffer): void => {
      if (!ye.alive) {
        return;
      }
      const Ue = audioCtx.createBufferSource();
      Ue.buffer = ke;
      Ue.loop = true;
      Ue.playbackRate.value = ye.viewmodelPalmWidth;
      Ue.connect(ye.g);
      Ue.start(0, opts.offset ?? rand() * ke.duration);
      ye.src = Ue;
    });
    We.add(ye);
    if (ge && (Ne.add(ye), !xe)) {
      xe = true;
      for (const ke of pn.keys()) {
        Rs(ke);
      }
    }
    return ye;
  };
  const Xe: MusicBed = { playing: false, layers: {} };
  const startMusicBeds = function startMusicBeds(): void {
    if (Xe.playing || !isRunning()) {
      return;
    }
    for (const he of fxTime) {
      if (!buffers.has(he + '#0')) {
        return;
      }
    }
    const te = audioCtx.currentTime + 0.08;
    for (const he of fxTime) {
      const pe = makeGain(0),
        ge = audioCtx.createBufferSource();
      ge.buffer = buffers.get(he + '#0') ?? null;
      ge.loop = true;
      ge.connect(pe);
      pe.connect(buses.music);
      ge.start(te);
      Xe.layers[he] = { g: pe, rand: ge, bufCount: 0, c: 0 };
    }
    Xe.playing = true;
    Xe.levelHash3 = te;
  };
  const musicMixForState = function musicMixForState(state: number) {
    return (() => {
      if (gameState === 'title') {
        return [0.85, 0, 0, 0, 0.9];
      }
      return (() => {
        if (gameState === 'intro') {
          return [0.8, 0, 0, 0, 0.6];
        }
        return (() => {
          if (gameState === 'dead') {
            return [0.75, 0, 0, 0, 0];
          }
          return (() => {
            if (gameState === 'complete') {
              return [0.6, 0, 0, 0, 0.7];
            }
            return [
              0.6 + 0.3 * state,
              fxParamV(0.05, 0.5, state) * 0.85,
              fxParamV(0.4, 0.8, state) * 0.95,
              fxParamV(0.62, 1, state) * 0.8,
              0,
            ];
          })();
        })();
      })();
    })();
  };
  function onBufferReadyHook(name: string): void {
    if (soundBank[name]?.music) {
      startMusicBeds();
    }
  }
  const Oe = {
    rain: playLoop('rain', { gain: 0, fade: 2 }),
    rainIn: playLoop('rain_interior', { gain: 0, fade: 2 }),
    wind: playLoop('wind', { gain: 0, fade: 2 }),
    sea: playLoop('sea', { gain: 0, pos: [33, -1, 0], fade: 2, bus: 'amb' }),
  };
  let pt = 0.4,
    ut = 0.4,
    nn = 2;
  const bt = {
    fog: 14 + rand() * 14,
    seagull: 5 + rand() * 8,
    hal: 4 + rand() * 6,
    bang: 20 + rand() * 25,
  };
  const Os = function Os(te: number, he: number): void {
    const pe = 1 - 0.7 * interiorMix;
    if ((bt.fog -= te) <= 0) {
      bt.fog = 40 + rand() * 30;
      const ge = listenerPos.z + (rand() * 2 - 1) * 250;
      playOneShot('foghorn', {
        pos: [listenerPos.x + 320, 8, ge],
        ref: 400,
        gain: 0.34 * he * pe,
        pitch: ((): 1 | 0.89 => {
          if (rand() < 0.3) {
            return 0.89;
          }
          return 1;
        })(),
        jitter: 0.01,
      });
    }
    if ((bt.seagull -= te) <= 0) {
      bt.seagull = 9 + rand() * 16;
      const ge = rand() * 6.283,
        ye = 35 + rand() * 50;
      playOneShot('seagull_cry', {
        pos: [
          listenerPos.x + Math.cos(ge) * ye,
          14 + rand() * 18,
          listenerPos.z + Math.sin(ge) * ye,
        ],
        ref: ye,
        roll: 1,
        gain: (0.16 + rand() * 0.16) * he * pe,
        jitter: 0.1,
      });
    }
    if ((bt.hal -= te) <= 0) {
      bt.hal = 6 + rand() * 11;
      playOneShot('halyard', {
        pos: [29 + rand() * 8, 3 + rand() * 6, -8 + rand() * 32],
        ref: 16,
        roll: 0.5,
        gain: (0.3 + rand() * 0.3) * he * pe,
        jitter: 0.08,
      });
    }
    if ((bt.bang -= te) <= 0) {
      bt.bang = 28 + rand() * 34;
      const ge = 1.6 + rand() * 3.2;
      playOneShot('container_bang', {
        pos: [listenerPos.x + Math.cos(ge) * 150, 4, listenerPos.z + Math.sin(ge) * 150],
        ref: 150,
        gain: (0.2 + rand() * 0.16) * he * pe,
        jitter: 0.12,
      });
    }
  };
  const pn = new Map<AudioEnemy, TrackState>();
  let Ti = 0;
  const ho = function ho(te: unknown): void {
    const enemy = asEnemy(te);
    if (!enemy || xe || pn.has(enemy) || enemy.alive === false) {
      return;
    }
    const pos = enemy.pos;
    pn.set(enemy, {
      loadBuffer: null,
      type: enemy.type === 'lurcher' ? 'lurcher' : 'spotter',
      lx: pos ? pos.x : 0,
      ly: pos ? pos.y : 0,
      lz: pos ? pos.z : 0,
      d: 1e9,
      tune: 0.96 + rand() * 0.1,
      speed: 0,
    });
  };
  function Rs(te: unknown): void {
    const enemy = asEnemy(te);
    if (!enemy) {
      return;
    }
    const he = pn.get(enemy);
    if (!he) {
      return;
    }
    if (he.h) {
      he.h.stop(0.12);
    }
    pn.delete(enemy);
  }
  const loopRank: LoopVoice[] = [];
  const trackRank: TrackState[] = [];
  const zo = function zo(te: number): void {
    Ti -= te;
    if (Ti <= 0 && xe) {
      Ti = 0.25;
      loopRank.length = 0;
      for (const he of Ne) {
        he.d = Math.hypot(he.px - listenerPos.x, he.py - listenerPos.y, he.pz - listenerPos.z);
        loopRank.push(he);
      }
      loopRank.sort((he, pe): number => (he.d ?? 0) - (pe.d ?? 0));
      for (let he = 0; he < loopRank.length; he += 1) {
        const voice = loopRank[he];
        if (voice) {
          voice.vT = ((): 0 | 1 => {
            if (he < 6 && (voice.d ?? 0) < 90) {
              return 1;
            }
            return 0;
          })();
        }
      }
    }
    if (Ti <= 0) {
      Ti = 0.25;
      const he = ctx.enemies?.['list'];
      if (Array.isArray(he)) {
        for (let pe = 0; pe < he.length; pe += 1) {
          const ge = asEnemy(he[pe]);
          if (ge && ge.alive !== false && !pn.has(ge)) {
            ho(ge);
          }
        }
      }
      trackRank.length = 0;
      for (const [pe, ge] of pn) {
        if (pe.alive === false || (Array.isArray(he) && he.indexOf(pe) < 0)) {
          Rs(pe);
          continue;
        }
        const ye = pe.pos;
        if (ye) {
          ge.d = Math.hypot(ye.x - listenerPos.x, ye.y - listenerPos.y, ye.z - listenerPos.z);
          trackRank.push(ge);
        }
      }
      trackRank.sort((pe, ge): number => pe.d - ge.d);
      for (let pe = 0; pe < trackRank.length; pe += 1) {
        const ge = trackRank[pe];
        if (!ge) {
          continue;
        }
        const ye = pe < 6 && ge.d < 90;
        if (ye && !ge.h) {
          ge.h = playLoop(ge.type === 'spotter' ? 'spotter_rotor' : 'lurcher_servo', {
            pos: [ge.lx, ge.ly, ge.lz],
            gain: 0,
            hrtf: true,
            fade: 5,
            _auto: true,
          });
        } else {
          if (!ye && ge.h) {
            ge.h.stop(0.25);
            ge.h = null;
          }
        }
      }
    }
    for (const [he, pe] of pn) {
      const ge = he.pos;
      if (ge) {
        if (te > 0) {
          const ye = Math.hypot(ge.x - pe.lx, ge.y - pe.ly, ge.z - pe.lz) / te;
          pe.speed = pe.speed + (Math.min(ye, 30) - pe.speed) * Math.min(1, te * 5);
        }
        pe.lx = ge.x;
        pe.ly = ge.y;
        pe.lz = ge.z;
        if (pe.h) {
          const voice = pe.h;
          const rate = pe.speed;
          voice.setPos(ge);
          if (pe.type === 'spotter') {
            voice.setGain(1);
            voice.setPitch(pe.tune * (0.94 + 0.3 * fxClamp(rate / 10, 0, 1)));
          } else {
            const ye = fxClamp(rate / 3, 0, 1);
            voice.setGain(0.3 + 0.5 * ye);
            voice.setPitch(pe.tune * (0.88 + 0.3 * ye));
          }
        }
      }
    }
  };
  let $ctx: RelayHum[] = [];
  const objectivePos = function objectivePos(
    value: unknown,
  ): { x: number; y: number; z: number } | null {
    const rec = asRecord(value);
    const pos = asRecord(rec?.['pos']);
    if (!pos) {
      return null;
    }
    const posX = pos['x'];
    const posY = pos['y'];
    const posZ = pos['z'];
    return {
      x: typeof posX === 'number' ? posX : Number.NaN,
      y: typeof posY === 'number' ? posY : 0,
      z: typeof posZ === 'number' ? posZ : Number.NaN,
    };
  };
  const ya = function ya(): void {
    for (const he of $ctx) {
      readDefined(he.h).stop(0.2);
    }
    $ctx = [];
    const te = ctx.level?.['objectives'];
    if (!Array.isArray(te)) {
      return;
    }
    te.forEach((item, pe): void => {
      const he = asRecord(item);
      const pos = objectivePos(item);
      if (!he || !pos) {
        return;
      }
      const py = (pos.y || 0) + 1.2;
      $ctx.push({
        id: he['id'],
        index: pe,
        pos: { x: pos.x, y: py, z: pos.z },
        h: playLoop('relay_hum', {
          pos: [pos.x, py, pos.z],
          gain: 0.9,
        }),
      });
    });
  };
  const ba = function ba(raw: unknown): void {
    const te = asRecord(raw) ?? {};
    const id = te['id'];
    const index = te['index'];
    let he = $ctx.findIndex((pe): boolean => id !== null && pe.id === id);
    if (he < 0 && index !== null) {
      he = $ctx.findIndex((pe): boolean => pe.index === index);
    }
    if (he >= 0) {
      const pe = $ctx[he];
      if (!pe) {
        return;
      }
      readDefined(pe.h).stop(0.08);
      $ctx.splice(he, 1);
      playOneShot('relay_cut', { pos: pe.pos, gain: 1 });
    } else {
      playOneShot('relay_cut', { gain: 0.8 });
    }
  };
  const Hn = (te: unknown) => readPos(te);
  const fo = function fo(te: number): void {
    const he = interiorMix;
    if (he < 0.95) {
      playOneShot('rifle_tail_out', { gain: te * (1 - he), jitter: 0.03 });
    }
    if (he > 0.05) {
      playOneShot('rifle_tail_in', { gain: te * he, jitter: 0.03 });
    }
    lastTailTime = audioCtx.currentTime;
  };
  const ln = (te: GameEventName, he: (ev: AudioEvent) => void): void => {
    if (events?.on) {
      events.on(te, (pe): void => {
        try {
          he(asAudioEvent(pe));
        } catch (ge: unknown) {
          log.error(`[audio] ${te}`, ge);
        }
      });
    }
  };
  ln(GameEvents.WeaponFire, (fireEv: AudioEvent): void => {
    shotVariant = (shotVariant + 1) & 3;
    const pitch = typeof fireEv.shotPitch === 'number' ? fireEv.shotPitch : 1;
    const gain = typeof fireEv.shotGain === 'number' ? fireEv.shotGain : 1;
    playOneShot(
      'rifle_shot',
      fireEv.suppressed
        ? { variant: shotVariant, gain: 0.35 * gain, pitch: 0.8 * pitch, jitter: 0.012 }
        : { variant: shotVariant, gain, pitch, jitter: 0.012 },
    );
    const te = audioCtx.currentTime;
    lastShotTime = te;
    if (te - lastTailTime > 0.28) {
      fo(1);
    }
    musicDuck = Math.min(musicDuck, 0.55);
    if (combatHeat > 0.3) {
      combatHeat = Math.min(1, combatHeat + 0.015);
    }
  });
  ln(GameEvents.WeaponDry, (): boolean => playOneShot('rifle_dry', { gain: 0.9 }));
  ln(GameEvents.WeaponReload, (te: AudioEvent): void => {
    const pitch = typeof te.reloadPitch === 'number' ? te.reloadPitch : 1;
    if (te.phase === 'magout') {
      playOneShot('reload_magout', { pitch });
    } else if (te.phase === 'magin') {
      playOneShot('reload_magin', { pitch });
    } else if (te.phase === 'bolt') {
      playOneShot('reload_bolt', { pitch });
    } else if (te.phase === 'start') {
      playOneShot('jump', { gain: 0.5, pitch: 1.3 * pitch });
    }
  });
  ln(GameEvents.WeaponEquip, (te: AudioEvent): boolean =>
    te.phase === 'draw'
      ? playOneShot('reload_bolt', { gain: 0.35, pitch: 1.25 })
      : playOneShot('jump', { gain: 0.3, pitch: 1.05 }),
  );
  // Ammunition picked up: metal sound on cartridges; medical kit: soft on buttons
  ln(GameEvents.Pickup, (te: AudioEvent): boolean =>
    te.kind === 'med'
      ? playOneShot('reload_bolt', { gain: 0.5, pitch: 1.35 })
      : playOneShot('reload_magin', { gain: 0.9, pitch: 0.92 }),
  );
  // Cut-off mode: a click from the slow-motion
  ln(GameEvents.WeaponFireMode, (): boolean =>
    playOneShot('rifle_dry', { gain: 0.55, pitch: 1.45 }),
  );
  // EMP: Battery of currents
  ln(GameEvents.EmpBlast, (te: AudioEvent): boolean =>
    playOneShot('relay_cut', { pos: te.pos as never, gain: 1, pitch: 1.5 }),
  );
  ln(GameEvents.WeaponLaunch, (): boolean => playOneShot('rifle_dry', { gain: 1, pitch: 0.55 }));
  ln(GameEvents.WeaponMelee, (): boolean => playOneShot('jump', { gain: 0.9, pitch: 1.2 }));
  ln(GameEvents.ShellBounce, (te: AudioEvent): void => {
    const he = audioCtx.currentTime;
    if (!(he - ce < 0.04)) {
      ce = he;
      ((): boolean => {
        if (te.surface === 'water') {
          return playOneShot('impact_water', {
            pos: Hn(te.pos),
            gain: 0.25,
            pitch: 1.7,
          });
        }
        return playOneShot('shell_bounce', {
          pos: Hn(te.pos),
          gain: te.surface === 'metal' ? 1 : 0.8,
          pitch: te.surface === 'metal' ? 1.12 : 1,
        });
      })();
    }
  });
  ln(
    GameEvents.Impact,
    (te: {
      point?: unknown;
      surface?: unknown;
      enemy?: unknown;
      part?: unknown;
      from?: unknown;
      dir?: unknown;
    }): void => {
      const he = audioCtx.currentTime;
      if (he - se < 0.022) {
        return;
      }
      se = he;
      const pe = Hn(te.point),
        ge = typeof te.surface === 'string' ? te.surface : '';
      if (te.enemy) {
        playOneShot('impact_enemy', {
          pos: pe,
          gain: te.part === 'weak' ? 1 : 0.85,
          pitch: te.part === 'weak' ? 1.25 : 1,
        });
        return;
      }
      const ye = readPos(te.dir);
      if (te.from === 'enemy' && pe && ye && he - Te > 0.09) {
        const Le = ye.x * ye.x + ye.y * ye.y + ye.z * ye.z || 1,
          ke =
            ((listenerPos.x - pe.x) * ye.x +
              (listenerPos.y - pe.y) * ye.y +
              (listenerPos.z - pe.z) * ye.z) /
            Le;
        if (ke < -1.5) {
          const Ue = pe.x + ye.x * ke,
            ct = pe.y + ye.y * ke,
            De = pe.z + ye.z * ke,
            it = Math.hypot(listenerPos.x - Ue, listenerPos.y - ct, listenerPos.z - De);
          if (it < 3.2) {
            Te = he;
            playOneShot('whiz', {
              pos: { x: Ue, y: ct, z: De },
              gain: fxClamp(1.15 - it / 3.5, 0.3, 1),
              jitter: 0.1,
            });
          }
        }
      }
      playOneShot(impactBySurface[ge] || 'impact_concrete', {
        pos: pe,
        gain: te.from === 'enemy' ? 0.8 : 0.9,
        pitch: ge === 'dirt' ? 0.8 : ge === 'rubber' ? 0.7 : 1,
        jitter: 0.07,
      });
      if (
        he - ae > 0.22 &&
        ((ge === 'metal' && rand() < 0.24) || (ge === 'concrete' && rand() < 0.07))
      ) {
        ae = he;
        playOneShot('ricochet', {
          pos: pe,
          gain: 0.75,
          delay: 0.012,
          jitter: 0.12,
        });
      }
    },
  );
  ln(GameEvents.PlayerStep, (te: { surface?: unknown; pos?: unknown; sprint?: unknown }): void => {
    let he = typeof te.surface === 'string' ? te.surface : 'concrete';
    try {
      const pos = readPos(te.pos);
      const isPuddle = ctx.ground?.['isPuddle'];
      if (
        pos &&
        typeof isPuddle === 'function' &&
        (isPuddle as (x: number, z: number) => boolean)(pos.x, pos.z)
      ) {
        he = 'water';
      }
    } catch {}
    playOneShot(stepBySurface[he] || 'step_concrete', {
      gain: (te.sprint ? 0.8 : 0.55) * (he === 'water' ? 0.9 : 1),
      pitch: (te.sprint ? 1.05 : 1) * (he === 'wood' ? 1.18 : 1),
      jitter: 0.06,
    });
  });
  ln(GameEvents.PlayerJump, (): boolean => playOneShot('jump', { gain: 0.8 }));
  ln(GameEvents.PlayerLand, (te: { speed?: unknown; surface?: unknown }): void => {
    const he = fxClamp(0.35 + (Math.abs(Number(te.speed)) || 4) / 10, 0.35, 1),
      surface = typeof te.surface === 'string' ? te.surface : '';
    playOneShot('land', { gain: he });
    if (surface === 'water' || surface === 'metal') {
      playOneShot(stepBySurface[surface] || 'step_concrete', {
        gain: he * 0.8,
        pitch: 0.9,
      });
    }
  });
  ln(GameEvents.PlayerHit, (te: AudioEvent): void => {
    const he = Number(te.amount) || 10,
      pe = audioCtx.currentTime;
    playOneShot('hurt', {
      gain: fxClamp(0.5 + he / 40, 0.5, 1),
      jitter: 0.08,
    });
    if (he >= 6 && pe - lastEarRingTime > 1.8) {
      lastEarRingTime = pe;
      playOneShot('ear_ring', {
        gain: fxClamp(he / 28, 0.3, 1),
        jitter: 0.02,
      });
    }
    muffle = Math.max(muffle, fxClamp(he / 40, 0.2, 0.7));
    combatHeat = Math.min(1, Math.max(combatHeat, 0.6) + 0.15);
  });
  ln(GameEvents.PlayerDead, (): void => {
    if (audioCtx.currentTime - eRef > 1) {
      eRef = audioCtx.currentTime;
      playOneShot('death', { gain: 1, jitter: 0 });
    }
    muffle = 1;
  });
  ln(GameEvents.EnemySpawn, (te: AudioEvent): void => {
    ho(te.enemy);
  });
  ln(GameEvents.EnemyAlert, (te: AudioEvent): void => {
    combatHeat = Math.max(combatHeat, 0.6);
    const he = audioCtx.currentTime;
    if (he - ve < 0.12) {
      return;
    }
    ve = he;
    const pe = asEnemy(te.enemy) ?? {};
    playOneShot('alert', {
      pos: Hn(pe.pos) ?? Hn(te.pos),
      variant: pe.type === 'lurcher' ? 1 : 0,
      gain: 0.9,
    });
  });
  ln(GameEvents.EnemyFire, (te: AudioEvent): void => {
    const enemy = asEnemy(te.enemy);
    const he = (() => {
      if (te.type) {
        return te.type;
      }
      return enemy?.type;
    })();
    const pe =
      Hn(te.pos) ??
      (() => {
        if (enemy) {
          return Hn(enemy.pos);
        }
        return null;
      })();
    playOneShot(he === 'lurcher' ? 'lurcher_fire' : 'spotter_fire', {
      pos: pe,
      gain: 1,
      jitter: 0.04,
    });
    combatHeat = Math.min(1, Math.max(combatHeat, 0.6) + 0.05);
  });
  ln(GameEvents.EnemyStep, (te: AudioEvent): void => {
    if (te.crash) {
      playOneShot('lurcher_step', { pos: Hn(te.pos), gain: 1, pitch: 0.72 });
      playOneShot('impact_metal', { pos: Hn(te.pos), gain: 0.8, pitch: 0.55 });
      return;
    }
    if (te.type !== 'spotter') {
      playOneShot('lurcher_step', {
        pos: Hn(te.pos),
        gain: fxClamp(0.6 + (Number(te.speed) || 2) * 0.1, 0.6, 1) * enemyStepGain,
        jitter: 0.06,
      });
    }
  });
  ln(GameEvents.EnemyTelegraph, (te: AudioEvent): void => {
    const he = asEnemy(te.enemy) ?? {};
    const pe = (() => {
      if (te.type) {
        return te.type;
      }
      return he.type;
    })();
    const ge = fxClamp(Number(te.time) || runVariations.telegraph.spotterTelegraphSec, 0.15, 1.8);
    const teleGain = te.melee
      ? runVariations.telegraph.audioMeleeGain
      : runVariations.telegraph.audioGain;
    playOneShot('telegraph', {
      pos: Hn(te.pos) ?? Hn(he.pos),
      variant: pe === 'lurcher' ? 1 : 0,
      pitch: 0.55 / ge,
      gain: teleGain,
      jitter: 0,
    });
    combatHeat = Math.max(combatHeat, 0.6);
  });
  ln(GameEvents.EnemyMelee, (te: AudioEvent): void => {
    const enemy = asEnemy(te.enemy);
    const he =
      Hn(te.pos) ??
      (() => {
        if (enemy) {
          return Hn(enemy.pos);
        }
        return null;
      })();
    playOneShot('lurcher_step', { pos: he, gain: 1, pitch: 0.8 });
    playOneShot('impact_metal', { pos: he, gain: 0.9, pitch: 0.7 });
    playOneShot('hurt', { gain: 0.6 });
  });
  ln(GameEvents.EnemyKilled, (te: AudioEvent): void => {
    const he = asEnemy(te.enemy);
    const pe = (() => {
      if (te.type) {
        return te.type;
      }
      return he?.type;
    })();
    const ge =
      Hn(te.pos) ??
      (() => {
        if (he) {
          return Hn(he.pos);
        }
        return null;
      })();
    if (he) {
      Rs(he);
    }
    playOneShot(pe === 'lurcher' ? 'lurcher_die' : 'spotter_die', {
      pos: ge,
      gain: 1,
      jitter: 0.05,
    });
  });
  ln(GameEvents.Explosion, (te: AudioEvent): void => {
    const he = fxClamp(Number(te.size) || 1, 0.3, 3),
      pe = Hn(te.pos);
    playOneShot('explosion', {
      pos: pe,
      gain: fxClamp(0.6 + 0.25 * he, 0.5, 1.1),
      pitch: fxClamp(1.12 - 0.1 * he, 0.8, 1.15),
      jitter: 0.04,
    });
    if (pe) {
      const ge = Math.hypot(pe.x - listenerPos.x, pe.y - listenerPos.y, pe.z - listenerPos.z);
      muffle = Math.max(muffle, fxClamp(1 - (ge - 5) / 10, 0, 0.8));
    }
    combatHeat = Math.max(combatHeat, 0.6);
    musicDuck = Math.min(musicDuck, 0.4);
  });
  ln(GameEvents.ObjectiveDone, (te: AudioEvent): void => {
    ba(te);
    playOneShot('objective', { delay: 0.35, gain: 1, jitter: 0 });
  });
  ln(GameEvents.ObjectiveAll, (): boolean =>
    playOneShot('objective_all', { delay: 2.2, gain: 1, jitter: 0 }),
  );
  const Zo = (): void => {
    const te = audioCtx.currentTime;
    if (te - eRef > 6) {
      eRef = te;
      playOneShot('complete', { gain: 1, jitter: 0 });
    }
  };
  ln(GameEvents.ExtractionReached, Zo);
  const radioDsp = createRadioDsp(audioCtx, pauseFadeGain, rand);
  let radioDuck = 1;
  ln(GameEvents.Thunder, (te: AudioEvent): void => {
    const he = fxClamp(te.intensity !== null ? Number(te.intensity) : 0.6, 0.1, 1);
    playOneShot('thunder', {
      variant: he > 0.6 ? 1 : 0,
      delay: 0.5 + (1 - he) * 2 + rand() * 0.6,
      gain: 0.35 + 0.65 * he,
      jitter: 0.1,
    });
    radioDsp.pulseInterference(0.55 + 0.45 * he);
  });
  ln(GameEvents.PlayerHit, (te: AudioEvent): void => {
    const dmg = Number(te.amount) || 10;
    radioDsp.pulseInterference(fxClamp(dmg / 35, 0.3, 0.9));
  });
  ln(GameEvents.UiClick, (): boolean => playOneShot('ui_click'));
  ln(GameEvents.UiHover, (): boolean => playOneShot('ui_hover'));
  /** The number of times the enemy's footsteps is down. */
  let enemyStepGain = 1;
  const radioVoice = createAppVoice();
  /** Cap queued lines so voice never lags behind gameplay subtitles. */
  const RADIO_QUEUE_MAX = 2;
  const asRadioMood = (value: unknown): RadioMood =>
    value === 'briefing' || value === 'tactical' || value === 'urgent' || value === 'fatal'
      ? value
      : 'tactical';
  let radioMode: RadioVoiceMode = 'signal',
    radioPending = 0,
    radioHeldWhilePaused: { text: string; fallbackText?: string; mood: RadioMood }[] = [];
  const speakRadio = (text: string, fallbackText?: string, mood: RadioMood = 'tactical'): void => {
    if (radioMode === 'off' || radioPending >= RADIO_QUEUE_MAX) {
      return;
    }
    radioPending += 1;
    if (radioMode === 'signal' || !radioVoice.supported) {
      radioDsp.playSignal(text, mood, (): void => {
        radioPending = Math.max(0, radioPending - 1);
      });
      return;
    }
    radioDsp.beginExternal(mood);
    radioVoice.speak(text, {
      queue: true,
      mood,
      volume: fxClamp(volume, 0, 1),
      ...(fallbackText !== undefined ? { fallbackText } : {}),
      onEnd: (): void => {
        radioPending = Math.max(0, radioPending - 1);
        radioDsp.endExternal(mood);
      },
    });
  };
  const stopRadio = (): void => {
    radioVoice.cancel();
    radioDsp.cancel();
    radioPending = 0;
    radioHeldWhilePaused = [];
  };
  ln(GameEvents.RadioLine, (te: AudioEvent): void => {
    const text = typeof te.text === 'string' ? te.text : '';
    const fallbackText = typeof te.fallbackText === 'string' ? te.fallbackText : undefined;
    const mood = asRadioMood(te.mood);
    if (radioMode === 'off' || !text) {
      return;
    }
    if (isPaused) {
      radioHeldWhilePaused = [
        ...radioHeldWhilePaused,
        { text, mood, ...(fallbackText !== undefined ? { fallbackText } : {}) },
      ].slice(-RADIO_QUEUE_MAX);
      return;
    }
    speakRadio(text, fallbackText, mood);
  });
  ln(GameEvents.GameState, (te: AudioEvent): void => {
    if (te.state === 'paused') {
      radioVoice.cancel();
      radioDsp.cancel();
      radioPending = 0;
    } else if (te.state === 'title' || te.state === 'dead' || te.state === 'intro') {
      stopRadio();
    }
    const he = gameState;
    gameState = typeof te.state === 'string' && te.state ? te.state : gameState;
    if (gameState === 'playing' && he !== 'paused') {
      combatHeat = 0;
      muffle = 0;
      ya();
      for (const pe of pn.keys()) {
        if (pe.alive === false) {
          Rs(pe);
        }
      }
    }
    if (gameState === 'complete') {
      Zo();
    }
    if (gameState === 'paused') {
      isPaused = true;
    } else {
      if (he === 'paused') {
        isPaused = false;
      }
    }
  });
  const resumeAudio = function resumeAudio(): void {
    unlocked = true;
    if (audioCtx.state !== 'running' && audioCtx.state !== 'closed') {
      try {
        const te = audioCtx.resume();
        void Promise.resolve(te).catch((): void => {});
      } catch {}
    }
  };
  // Minify idiom: typeof window < 'u' ⇔ window is defined.
  if (typeof window < 'u' && !shared) {
    const te = (): void => {
      resumeAudio();
      if (isRunning()) {
        for (const he of ['pointerdown', 'keydown', 'touchend', 'mousedown']) {
          window.removeEventListener(he, te, true);
        }
      }
    };
    for (const he of ['pointerdown', 'keydown', 'touchend', 'mousedown']) {
      window.addEventListener(he, te, { capture: true, passive: true });
    }
    document.addEventListener('visibilitychange', (): void => {
      try {
        if (document.hidden) {
          void audioCtx.suspend();
        } else if (unlocked) {
          void audioCtx.resume();
        }
      } catch {}
    });
  }
  const updateListener = function updateListener(frameDt: number): void {
    frameDt = Math.min(Math.max(frameDt || 0, 0), 0.25);
    const he = ctx.camera,
      pe = audioCtx.listener;
    if (he && he.matrixWorld) {
      const De = he.matrixWorld.elements;
      listenerPos.x = De[12];
      listenerPos.y = De[13];
      listenerPos.z = De[14];
      if (Number.isFinite(listenerPos.x + listenerPos.y + listenerPos.z + De[8] + De[4])) {
        ((): number | void => {
          if (pe.positionX) {
            return (
              (pe.positionX.value = listenerPos.x),
              (pe.positionY.value = listenerPos.y),
              (pe.positionZ.value = listenerPos.z),
              (pe.forwardX.value = -De[8]),
              (pe.forwardY.value = -De[9]),
              (pe.forwardZ.value = -De[10]),
              (pe.upX.value = De[4]),
              (pe.upY.value = De[5]),
              (pe.upZ.value = De[6])
            );
          }
          return (
            pe.setPosition(listenerPos.x, listenerPos.y, listenerPos.z),
            pe.setOrientation(-De[8], -De[9], -De[10], De[4], De[5], De[6])
          );
        })();
      }
    }
    const ge = readBoxes(ctx.level?.['interiorBoxes']);
    if (ge.length) {
      let De = 0;
      for (let it = 0; it < ge.length; it += 1) {
        const gt = ge[it];
        if (
          gt &&
          gt.min &&
          gt.max &&
          listenerPos.x > gt.min.x &&
          listenerPos.x < gt.max.x &&
          listenerPos.y > gt.min.y - 0.5 &&
          listenerPos.y < gt.max.y &&
          listenerPos.z > gt.min.z &&
          listenerPos.z < gt.max.z
        ) {
          De = 1;
          break;
        }
      }
      interiorTarget = De;
    }
    const ye = (De: number): number => 1 - Math.exp(-frameDt * De);
    interiorMix += (interiorTarget - interiorMix) * ye(3);
    outdoorSend.gain.value = 1 - 0.9 * interiorMix;
    indoorSend.gain.value = interiorMix;
    if (!isRunning()) {
      return;
    }
    startMusicBeds();
    const Le = audioCtx.currentTime;
    if (lastShotTime > lastTailTime + 0.02 && Le - lastShotTime > 0.1) {
      fo(0.9);
    }
    const ke = gameState === 'playing' || gameState === 'intro';
    ambienceLevel +=
      ((isPaused ? 0 : gameState === 'title' ? 0.6 : gameState === 'dead' ? 0.7 : 1) -
        ambienceLevel) *
      ye(1.2);
    pauseFade += ((isPaused ? 0 : 1) - pauseFade) * ye(12);
    pauseFadeGain.gain.value = pauseFade;
    muffle += ((gameState === 'dead' ? 0.85 : 0) - muffle) * ye(gameState === 'dead' ? 3 : 0.9);
    muffleFilter.frequency.value = 2e4 * 0.03 ** fxClamp(muffle, 0, 1);
    masterVolumeGain.gain.value = volume;
    if ((nn -= frameDt) <= 0) {
      nn = 3 + rand() * 6;
      ut = 0.12 + rand() * 0.88;
    }
    pt += (ut - pt) * ye(0.5);
    radioDuck += ((radioDsp.isActive() ? 0.56 : 1) - radioDuck) * ye(6);
    const stormDuck = 0.78 + 0.22 * radioDuck;
    Oe.rain.setGain(ambienceLevel * (1 - 0.93 * interiorMix) * 0.95 * stormDuck);
    Oe.rainIn.setGain(ambienceLevel * interiorMix * 0.95 * stormDuck);
    Oe.wind.setGain(ambienceLevel * (0.3 + 0.7 * pt) * (1 - 0.65 * interiorMix) * 0.75 * stormDuck);
    Oe.wind.setPitch(0.9 + 0.25 * pt);
    Oe.sea.setGain(ambienceLevel * (1 - 0.5 * interiorMix) * 1 * stormDuck);
    // Waves outside the dock line 3 m, follow the listeners along the dock, and the range follows the map (world/levels Instruction)
    Oe.sea.setPos([
      seaTerrain.quayX + 3,
      -1,
      fxClamp(listenerPos.z, seaTerrain.min[1] + 2, seaTerrain.max[1] - 4),
    ]);
    if (!isPaused && (ke || gameState === 'title' || gameState === 'complete')) {
      Os(frameDt, gameState === 'title' ? 0.7 : 1);
    }
    if (!isPaused) {
      zo(frameDt);
    }
    combatHeat = Math.max(0, combatHeat - frameDt * (pn.size ? 0.045 : 0.14));
    const ct = ((): number => {
      if (ke || isPaused) {
        return Math.max(intensityFloor, Re.autoIntensity ? Math.max(0.15, combatHeat) : 0);
      }
      return 0;
    })();
    musicIntensity += (ct - musicIntensity) * ye(2);
    musicDuck += (1 - musicDuck) * ye(3.5);
    musicDuckGain.gain.value = musicDuck * radioDuck * (isPaused ? 0.45 : 1);
    if (Xe.playing) {
      const De = musicMixForState(musicIntensity),
        it = ye(1 / 0.5);
      for (let gt = 0; gt < fxTime.length; gt += 1) {
        const key = fxTime[gt];
        const Ot = (() => {
          if (key) {
            return Xe.layers[key];
          }
          return undefined;
        })();
        if (!Ot) {
          continue;
        }
        const prev = Number.isFinite(Ot.c) ? Number(Ot.c) : 0;
        const mix = Number.isFinite(De[gt]) ? Number(De[gt]) : 0;
        const next = prev + (mix - prev) * it;
        Ot.c = next;
        if (Number.isFinite(next)) {
          Ot.g.gain.value = next;
        }
      }
    }
    for (const De of We) {
      De.viewmodelHash1 += (De.vT - De.viewmodelHash1) * ye(4);
      De.viewmodelKnuckleSpread +=
        (De.gT * De.viewmodelHash1 - De.viewmodelKnuckleSpread) * ye(De.rate);
      if (Number.isFinite(De.viewmodelKnuckleSpread)) {
        De.g.gain.value = De.viewmodelKnuckleSpread;
      }
      if (De.src && Math.abs(De.pT - De.viewmodelPalmWidth) > 1e-4) {
        De.viewmodelPalmWidth += (De.pT - De.viewmodelPalmWidth) * ye(8);
        if (Number.isFinite(De.viewmodelPalmWidth)) {
          De.src.playbackRate.value = De.viewmodelPalmWidth;
        }
      }
    }
  };
  const de = async function de(raw?: SelfTestOpts) {
    const te = raw ?? {};
    await readyPromise;
    const he = audioCtx.sampleRate,
      pe = te.seconds || 10,
      ge = new OfflineAudioContext(2, he * pe, he),
      ye = new Map<string, ((payload?: unknown) => void)[]>(),
      Le = {
        on(Tt: string, Ai: (payload?: unknown) => void): void {
          const list = ye.get(Tt) ?? [];
          list.push(Ai);
          ye.set(Tt, list);
        },
        emit(Tt: string, Ai?: unknown): void {
          for (const sn of ye.get(Tt) ?? []) {
            sn(Ai);
          }
        },
      },
      ke = new Float32Array(16);
    ke[0] = ke[5] = ke[10] = ke[15] = 1;
    ke[13] = 1.7;
    const Ue = [
        {
          type: 'spotter',
          alive: true,
          pos: { x: 6, y: 4, z: -9 },
        },
        {
          type: 'lurcher',
          alive: true,
          pos: { x: -8, y: 0, z: -14 },
        },
        {
          type: 'spotter',
          alive: true,
          pos: { x: 0, y: 5, z: -30 },
        },
      ],
      ct = {
        min: { x: -99, y: -9, z: -99 },
        max: { x: 99, y: 99, z: 99 },
      },
      De = {
        events: Le,
        params: {},
        camera: { matrixWorld: { elements: ke } },
        enemies: { list: [] as { type: string; alive: boolean; pos: AudioPos }[] },
        level: {
          interiorBoxes: (() => {
            if (te.interior) {
              return [ct];
            }
            return [
              {
                min: { x: 500, y: 0, z: 500 },
                max: { x: 501, y: 1, z: 501 },
              },
            ];
          })(),
          objectives: [{ id: 'A', pos: { x: 4, y: 0, z: 3 } }],
        },
      },
      it = createAudioRuntime(De as unknown as GameContext, ge as RuntimeAudio, {
        bufs: buffers,
      }),
      gt = 0.02;
    let Ot = 0;
    const xn = (Tt: number): void => {
      const Ai = Tt * gt;
      if (Tt === 0) {
        Le.emit(GameEvents.GameState, { state: 'playing' });
      }
      if (Ai < 3 && Tt % 23 === 0) {
        Le.emit(GameEvents.PlayerStep, { surface: 'concrete', sprint: false });
      }
      if (Tt === 150) {
        for (const sn of Ue) {
          De.enemies.list.push(sn);
          Le.emit(GameEvents.EnemySpawn, { enemy: sn });
        }
        Le.emit(GameEvents.EnemyAlert, { enemy: Ue[0] });
        it.setIntensity(1);
      }
      if (Ai >= 3 && Ai < 6) {
        if (Tt % 4 === 0 && (Ai < 4.2 || Ai > 4.8)) {
          Le.emit(GameEvents.WeaponFire, {});
          Le.emit(GameEvents.Impact, {
            point: { x: 4, y: 1, z: -12 },
            surface: Tt % 8 ? 'metal' : 'concrete',
            from: 'player',
          });
          Le.emit(GameEvents.ShellBounce, {
            pos: { x: 0.6, y: 0, z: 0.2 },
            surface: 'concrete',
          });
        }
        if (Tt % 13 === 0) {
          Le.emit(GameEvents.EnemyFire, {
            enemy: Ue[0],
            pos: readDefined(Ue[0]).pos,
            type: 'spotter',
          });
        }
        if (Tt % 17 === 0) {
          Le.emit(GameEvents.EnemyFire, {
            enemy: Ue[1],
            pos: readDefined(Ue[1]).pos,
            type: 'lurcher',
          });
        }
        if (Tt % 25 === 0) {
          Le.emit(GameEvents.EnemyStep, { pos: readDefined(Ue[1]).pos, type: 'lurcher' });
        }
      }
      if (Tt === 300) {
        Le.emit(GameEvents.Explosion, {
          pos: { x: 3, y: 0, z: -5 },
          size: 1.5,
        });
      }
      if (Tt === 350) {
        Le.emit(GameEvents.PlayerHit, { amount: 20 });
      }
      if (Tt === 360) {
        readDefined(Ue[0]).alive = false;
        Le.emit(GameEvents.EnemyKilled, {
          enemy: Ue[0],
          pos: readDefined(Ue[0]).pos,
          type: 'spotter',
        });
      }
      if (Tt === 400) {
        Le.emit(GameEvents.ObjectiveDone, { id: 'A', index: 0, total: 3 });
        it.setIntensity(0.15);
      }
    };
    for (let Tt = 1; Tt * gt < pe - 0.01; Tt += 1) {
      void ge.suspend(Tt * gt).then((): undefined => {
        xn(Tt);
        it.update(gt);
        Ot += 1;
        void ge.resume();
        return undefined;
      });
    }
    xn(0);
    it.update(gt);
    const $shared = performance.now(),
      Ht = await ge.startRendering(),
      Je = performance.now() - $shared,
      Pt = {
        interior: Boolean(te.interior),
        renderMs: Math.round(Je),
        steps: Ot,
        peak: 0,
        over: 0,
        nan: 0,
        rmsDb: [] as number[],
        inst: it.debug(),
      },
      Vt = Ht.getChannelData(0),
      ss = Ht.getChannelData(1),
      Hs = Math.round(he / 2);
    for (let Tt = 0; Tt * Hs < Vt.length; Tt += 1) {
      let Ai = 0;
      for (let sn = Tt * Hs; sn < (Tt + 1) * Hs && sn < Vt.length; sn += 1) {
        const os = Vt[sn],
          rs = ss[sn];
        if (!(Math.abs(readDefined(os)) < 1e9) || !(Math.abs(readDefined(rs)) < 1e9)) {
          Pt.nan += 1;
        }
        const Ni = Math.max(Math.abs(readDefined(os)), Math.abs(readDefined(rs)));
        if (Ni > Pt.peak) {
          Pt.peak = Ni;
        }
        if (Ni >= 0.999) {
          Pt.over += 1;
        }
        Ai += readDefined(os) * readDefined(os) + readDefined(rs) * readDefined(rs);
      }
      Pt.rmsDb.push(+(10 * Math.log10(Ai / (2 * Hs) + 1e-12)).toFixed(1));
    }
    return ((Pt.peak = +Pt.peak.toFixed(3)), Pt);
  };
  return Object.assign(Re, {
    ctx: audioCtx,
    resume: resumeAudio,
    play: playOneShot,
    loop: playLoop,
    update: updateListener,
    ready: readyPromise,
    selfTest: de,
    setIntensity(te: number): void {
      intensityFloor = fxClamp(te || 0, 0, 1);
    },
    setInterior(te: number): void {
      interiorTarget = fxClamp(te || 0, 0, 1);
    },
    setVolume(te: number): void {
      volume = fxClamp(te, 0, 1);
      if (!Number.isFinite(volume)) {
        volume = 0.9;
      }
      masterVolumeGain.gain.value = volume;
    },
    setStepGain(gain: number): void {
      enemyStepGain = fxClamp(gain, 0, 1);
    },
    /** Radio mode ('signal' | 'voice' | 'off', or legacy boolean); cancels immediately when off. */
    setVoice(mode: RadioVoiceMode | boolean): void {
      radioMode = normalizeRadioMode(mode);
      if (radioMode === 'off') {
        stopRadio();
      }
    },
    /** Play a decoded pre-recorded voice clip through the full radio DSP chain (future Route 1 hook). */
    playRadioClip(buffer: AudioBuffer, mood: RadioMood = 'tactical'): void {
      if (radioMode !== 'off') {
        radioDsp.playClip(buffer, mood);
      }
    },
    setPaused(te: boolean): void {
      // ue gates bus silence in update; paused ⇒ muted.
      const resumed = isPaused && !te;
      isPaused = te;
      if (resumed && radioMode !== 'off') {
        const held = radioHeldWhilePaused;
        radioHeldWhilePaused = [];
        for (const line of held) {
          speakRadio(line.text, line.fallbackText, line.mood);
        }
      }
    },
    names: Object.keys(soundBank).filter((te): boolean => !soundBank[te]?.isIR),
    get intensity() {
      return musicIntensity;
    },
    get interior() {
      return interiorMix;
    },
    debug() {
      let te = 0;
      const he = audioCtx.currentTime;
      for (const pool of [voicePools.world, voicePools.near, voicePools.dry, voicePools.music]) {
        for (const voice of pool) {
          if (voice.end > he) {
            te += 1;
          }
        }
      }
      return {
        state: audioCtx.state,
        sampleRate: audioCtx.sampleRate,
        buffers: bufCount,
        queued: synthQueue.length,
        genMs: Math.round(synthMs),
        bootMs: Math.round(bootMs),
        voices: te,
        loops: We.size,
        tracked: pn.size,
        music: Xe.playing,
        intensity: +musicIntensity.toFixed(2),
        interior: +interiorMix.toFixed(2),
        gameState: gameState,
        reverb: [Boolean(outdoorReverb.buffer), Boolean(indoorReverb.buffer)],
      };
    },
  });
}
/** @deprecated Prefer `getActionForCode` from `./keybinds` — kept as default-map snapshot. */
const audioBuses = { ...DEFAULT_KEY_CODE_TO_ACTION },
  audioNoiseFloor = 0.0021,
  audioNoiseCeil = 0.0052,
  audioPitchScale = 2.1,
  audioMaxVoices = 3,
  audioMasterHz = 58,
  audioGameFlags = { pause: 1 };
export {
  audioBuses,
  audioGameFlags,
  audioMasterHz,
  audioMaxVoices,
  audioNoiseCeil,
  audioNoiseFloor,
  audioPitchScale,
  createAudio,
  createAudioRuntime,
};
