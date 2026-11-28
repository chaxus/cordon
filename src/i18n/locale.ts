type AppLocale = 'en' | 'zh';

const STORAGE_KEY = 'cordon-locale',
  APP_LOCALES = ['en', 'zh'] as const;

export type { AppLocale };
export { APP_LOCALES, STORAGE_KEY };
