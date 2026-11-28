/**
 * Locale-aware browser TTS for spoken UI lines.
 *
 * Procedural game audio (engines, ambience) does not need language packs.
 * Spoken lines should either:
 * 1. Use this helper with translate() text + locale voice, or
 * 2. Swap pre-recorded clips keyed by locale (`voice/en/...`, `voice/zh-CN/...`).
 *
 * When the OS has no voice pack for the active locale, TTS falls back to
 * English (`en-US` / `en*`) and optional `fallbackText` (English copy).
 */
import { STORAGE_KEY, type AppLocale, isAppLocale, localeDef, readPersistedLocale } from './locale';

interface SpeakOptions {
  /** Override locale; defaults to current app locale. */
  locale?: AppLocale;
  /**
   * English (or other) copy used when the preferred locale has no voice pack.
   * Subtitles keep the localized `text`; only the spoken line switches.
   */
  fallbackText?: string;
  /** Pitch 0–2. Default 1. */
  pitch?: number;
  /** Rate 0.1–10. Default 1. */
  rate?: number;
  /** Volume 0–1. Default 1. */
  volume?: number;
  /** Called once when the utterance ends, is interrupted, or errors. */
  onEnd?: () => void;
  /** When true, queue after the current utterance instead of interrupting. Default interrupts. */
  queue?: boolean;
}

interface AppVoice {
  cancel: () => void;
  speak: (text: string, options?: SpeakOptions) => void;
  supported: boolean;
}

const DEFAULT_PITCH = 1,
  DEFAULT_RATE = 1,
  DEFAULT_VOLUME = 1,
  EMPTY_LENGTH = 0,
  ENGLISH_VOICE = 'en-US',
  readStoredLocale = (): AppLocale => readPersistedLocale() ?? 'en',
  matchVoice = (voices: SpeechSynthesisVoice[], wanted: string): SpeechSynthesisVoice | null => {
    const exact = voices.find((voice) => voice.lang === wanted);
    if (exact !== undefined) {
      return exact;
    }
    const prefix = wanted.slice(EMPTY_LENGTH, 2).toLowerCase(),
      loose = voices.find((voice) => voice.lang.toLowerCase().startsWith(prefix));
    return loose ?? null;
  },
  /** Preferred locale voice, else English. Never a random third language. */
  pickVoice = (locale: AppLocale): { voice: SpeechSynthesisVoice | null; usedFallback: boolean } => {
    if (typeof speechSynthesis === 'undefined') {
      return { voice: null, usedFallback: false };
    }
    const voices = speechSynthesis.getVoices(),
      preferred = matchVoice(voices, localeDef(locale).voice);
    if (preferred !== null) {
      return { voice: preferred, usedFallback: false };
    }
    if (locale === 'en') {
      return { voice: null, usedFallback: false };
    }
    return { voice: matchVoice(voices, ENGLISH_VOICE), usedFallback: true };
  },
  /** Keep a reference until end: Chrome GC's local-only utterances and drops end events. */
  speaking = new Set<SpeechSynthesisUtterance>(),
  createAppVoice = (): AppVoice => {
    const supported = typeof speechSynthesis !== 'undefined',
      cancel = (): void => {
        if (supported) {
          speechSynthesis.cancel();
        }
      },
      speak = (text: string, options: SpeakOptions = {}): void => {
        if (!supported || text.length === EMPTY_LENGTH) {
          return;
        }
        const locale = options.locale ?? readStoredLocale(),
          { voice, usedFallback } = pickVoice(locale),
          spoken =
            usedFallback && options.fallbackText && options.fallbackText.length > EMPTY_LENGTH
              ? options.fallbackText
              : text,
          utterance = new SpeechSynthesisUtterance(spoken);
        utterance.lang = usedFallback ? ENGLISH_VOICE : localeDef(locale).voice;
        utterance.pitch = options.pitch ?? DEFAULT_PITCH;
        utterance.rate = options.rate ?? DEFAULT_RATE;
        utterance.volume = options.volume ?? DEFAULT_VOLUME;
        if (voice !== null) {
          utterance.voice = voice;
          // Prefer the engine's reported BCP-47 when we have a concrete voice.
          utterance.lang = voice.lang || utterance.lang;
        }
        speaking.add(utterance);
        let ended = false;
        const finish = (): void => {
          if (!ended) {
            ended = true;
            speaking.delete(utterance);
            options.onEnd?.();
          }
        };
        utterance.addEventListener('end', finish);
        utterance.addEventListener('error', finish);
        if (!options.queue) {
          speechSynthesis.cancel();
        }
        speechSynthesis.speak(utterance);
      };

    if (supported) {
      speechSynthesis.addEventListener('voiceschanged', () => {
        pickVoice(readStoredLocale());
      });
    }

    return { cancel, speak, supported };
  };

export type { AppVoice, SpeakOptions };
export { createAppVoice, isAppLocale, STORAGE_KEY };
