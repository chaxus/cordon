/**
 * Locale-aware browser TTS for spoken UI lines.
 *
 * Procedural game audio (engines, ambience) does not need language packs.
 * Spoken lines should either:
 * 1. Use this helper with translate() text + locale voice, or
 * 2. Swap pre-recorded clips keyed by locale (`voice/en/...`, `voice/zh-CN/...`).
 */
import { STORAGE_KEY, type AppLocale, isAppLocale, localeDef, readPersistedLocale } from './locale';

interface SpeakOptions {
  /** Override locale; defaults to current app locale. */
  locale?: AppLocale;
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
  readStoredLocale = (): AppLocale => readPersistedLocale() ?? 'en',
  pickVoice = (locale: AppLocale): SpeechSynthesisVoice | null => {
    if (typeof speechSynthesis === 'undefined') {
      return null;
    }
    const wanted = localeDef(locale).voice,
      voices = speechSynthesis.getVoices(),
      exact = voices.find((voice) => voice.lang === wanted);
    if (exact !== undefined) {
      return exact;
    }
    const prefix = wanted.slice(EMPTY_LENGTH, 2).toLowerCase(),
      loose = voices.find((voice) => voice.lang.toLowerCase().startsWith(prefix));
    if (loose !== undefined) {
      return loose;
    }
    return null;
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
          utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = localeDef(locale).voice;
        utterance.pitch = options.pitch ?? DEFAULT_PITCH;
        utterance.rate = options.rate ?? DEFAULT_RATE;
        utterance.volume = options.volume ?? DEFAULT_VOLUME;
        const voice = pickVoice(locale);
        if (voice !== null) {
          utterance.voice = voice;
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
