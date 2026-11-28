/**
 * App i18n on top of ranuts/i18n.
 * Shared persist key so locale persists across visits.
 */
import { type MessageKey, en, zh } from './messages';
import { APP_LOCALES, STORAGE_KEY, type AppLocale } from './locale';
import { type I18nCore, type TranslateParams, createI18n, useI18n } from 'ranuts/i18n';

type MessageCatalog = Record<MessageKey, string>;

interface InitI18nOptions {
  /** Extra en/zh keys merged after the shared catalog. */
  messages?: {
    en?: Partial<MessageCatalog> & Record<string, string>;
    zh?: Partial<MessageCatalog> & Record<string, string>;
  };
}

interface MessageCatalogWriter {
  addMessages: (locale: string, messages: Readonly<Record<string, string>>) => void;
}

let started = false;

const freshRecord = (): MessageCatalog => {
    const blank = {} as MessageCatalog;
    return blank;
  },
  copyMessageMap = (
    base: Readonly<Record<string, string>>,
    extra?: Readonly<Record<string, string>>,
  ): MessageCatalog => {
    const out = freshRecord();
    Object.assign(out, base);
    if (extra !== undefined) {
      Object.assign(out, extra);
    }
    return out;
  },
  htmlLangForLocale = (locale: string): string => {
    if (locale === 'zh') {
      return 'zh-CN';
    }
    return 'en';
  },
  syncDocumentLang = (locale: string): void => {
    document.documentElement.lang = htmlLangForLocale(locale);
  },
  applyExtraMessages = (core: MessageCatalogWriter, opts: InitI18nOptions): void => {
    const extraEn = opts.messages?.en,
      extraZh = opts.messages?.zh;
    if (extraEn !== undefined) {
      core.addMessages('en', extraEn);
    }
    if (extraZh !== undefined) {
      core.addMessages('zh', extraZh);
    }
  },
  initAppI18n = (opts: InitI18nOptions = {}): I18nCore<MessageCatalog> => {
    if (started) {
      const existing = useI18n<MessageCatalog>();
      if (existing !== null) {
        applyExtraMessages(existing, opts);
        return existing;
      }
    }
    const instance = createI18n<MessageCatalog>({
      detectNavigator: true,
      fallbackLocale: 'en',
      messages: {
        en: copyMessageMap(en, opts.messages?.en),
        zh: copyMessageMap(zh, opts.messages?.zh),
      },
      persist: true,
      storageKey: STORAGE_KEY,
    });
    started = true;
    syncDocumentLang(instance.getLocale());
    instance.onChange(syncDocumentLang);
    return instance;
  },
  getI18n = (): I18nCore<MessageCatalog> | null => useI18n<MessageCatalog>(),
  translate = (key: MessageKey, params?: TranslateParams): string => {
    const core = getI18n();
    if (core !== null) {
      return core.t(key, params);
    }
    return en[key];
  },
  getLocale = (): AppLocale => {
    const loc = getI18n()?.getLocale() ?? 'en';
    if (loc === 'zh') {
      return 'zh';
    }
    return 'en';
  },
  setLocale = (locale: AppLocale): void => {
    getI18n()?.setLocale(locale);
  },
  silentUnsubscribe = (): void => {
    /* No-op unsubscribe */
  },
  onLocaleChange = (fn: (locale: string) => void): (() => void) => {
    const core = getI18n();
    if (core === null) {
      return silentUnsubscribe;
    }
    return core.onChange(fn);
  };

export type { AppLocale, MessageKey, MessageCatalog, InitI18nOptions };
export {
  APP_LOCALES,
  STORAGE_KEY,
  en,
  getI18n,
  getLocale,
  initAppI18n,
  onLocaleChange,
  setLocale,
  translate,
  zh,
};
export { createAppVoice } from './voice';
export type { AppVoice, SpeakOptions } from './voice';
