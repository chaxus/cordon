import { expect, type LaunchOptions, type Page } from '@playwright/test';

/**
 * Full Chromium (channel: 'chromium') + SwiftShader Vulkan is required for
 * WebGPU in headless CI. Playwright's default headless_shell does not give a
 * usable adapter, so boot never reaches `#boot.done` and e2e hangs until timeout.
 *
 * Same flags locally: with a real GPU Chrome still prefers hardware; without one
 * these select software WebGPU.
 */
export const WEBGPU_CHROME_ARGS = [
  '--enable-unsafe-webgpu',
  '--enable-features=Vulkan,WebGPU',
  '--enable-unsafe-swiftshader',
  '--use-vulkan=swiftshader',
  '--use-angle=swiftshader',
  '--ignore-gpu-blocklist',
  '--disable-vulkan-surface',
] as const;

export const webGpuLaunchOptions: LaunchOptions = {
  args: [...WEBGPU_CHROME_ARGS],
};

/** Wait for `#boot.done`, failing fast if the GPU fatal banner appears instead. */
export const waitUntilBooted = async (page: Page, timeout = 120_000): Promise<void> => {
  await expect
    .poll(
      async () => {
        const fatal = await page
          .locator('#fatal')
          .isVisible()
          .catch(() => false);
        if (fatal) {
          const text = (await page.locator('#fatal').textContent())?.trim() ?? '';
          throw new Error(`GPU fatal during boot: ${text || '(empty #fatal)'}`);
        }
        const boot = page.locator('#boot');
        const cls = (await boot.getAttribute('class')) ?? '';
        return /\b(?:done|is-done)\b/.test(cls);
      },
      { timeout },
    )
    .toBe(true);
};

/** Deploy then skip the cinematic intro so software-GPU CI reaches `playing` quickly. */
export const deployAndPlay = async (page: Page, query = ''): Promise<void> => {
  await page.goto(`/?q=test&noaudio=1${query}`, { waitUntil: 'domcontentloaded' });
  await waitUntilBooted(page);
  await page.locator('[data-act="deploy"]').click();
  await page.evaluate(() => {
    (
      globalThis as typeof globalThis & {
        __skipIntro?: () => void;
      }
    ).__skipIntro?.();
  });
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const stats = (
            globalThis as typeof globalThis & {
              __stats?: () => { state?: string };
            }
          ).__stats?.();
          return stats?.state ?? '';
        }),
      { timeout: 30_000 },
    )
    .toBe('playing');
};
