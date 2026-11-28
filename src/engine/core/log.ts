/** Thin console wrapper so call sites stay lint-clean. */

export const log = {
  log: (...args: unknown[]): void => {
    console.log(...args);
  },
  info: (...args: unknown[]): void => {
    console.info(...args);
  },
  warn: (...args: unknown[]): void => {
    console.warn(...args);
  },
  error: (...args: unknown[]): void => {
    console.error(...args);
  },
  debug: (...args: unknown[]): void => {
    console.debug(...args);
  },
};

/** Capture console.error into a ring buffer (used by boot diagnostics). */
export const installErrorCapture = (
  push: (message: string) => void,
  format: (value: unknown) => string,
): void => {
  const originalError = console.error.bind(console);
  console.error = (...args: unknown[]): void => {
    try {
      push(
        args
          .map((arg): string => format(arg))
          .join(' ')
          .slice(0, 400),
      );
    } catch {
      /* ignore logging failures */
    }
    originalError(...args);
  };
};
