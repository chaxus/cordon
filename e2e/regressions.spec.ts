import { expect, test, type Page } from '@playwright/test';

// Gameplay regressions: hold polarity, pool indices, projectile trails.
test.use({ launchOptions: { args: ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] } });

type Win = typeof globalThis & {
  __G: {
    scene: { traverse(fn: (o: Record<string, unknown>) => void): void };
    input: { gamepad: boolean; move: { y: number } };
    enemies: { debug: { bolts: Array<Record<string, unknown>> } };
  };
};

const deploy = async (page: Page, query = ''): Promise<void> => {
  await page.goto(`/?q=test&noaudio=1${query}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#boot')).toHaveClass(/done|is-done/, { timeout: 120_000 });
  await page.locator('[data-act="deploy"]').click();
  await page.waitForTimeout(1500);
};

test.describe('gameplay regressions', () => {
  test('a standard gamepad drives movement', async ({ page }) => {
    await page.addInitScript(() => {
      const buttons = Array.from({ length: 17 }, () => ({
        pressed: false,
        touched: false,
        value: 0,
      }));
      const pad = {
        id: 'test',
        index: 0,
        connected: true,
        mapping: 'standard',
        timestamp: 0,
        axes: [0, -1, 0, 0],
        buttons,
      };
      Object.defineProperty(navigator, 'getGamepads', {
        value: () => [pad, null, null, null],
        configurable: true,
      });
    });
    await deploy(page);
    // 开场过场里不读移动输入：等进入可操作状态
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const input = (globalThis as Win).__G.input;
            return { gamepad: input.gamepad, forward: input.move.y };
          }),
        { timeout: 20_000 },
      )
      .toEqual({ gamepad: true, forward: 1 });
  });

  test('the sea is a horizontal plane at sea level', async ({ page }) => {
    await deploy(page);
    const box = await page.evaluate(() => {
      let sea: Record<string, unknown> | null = null;
      (globalThis as Win).__G.scene.traverse((o) => {
        if (o['name'] === 'sea') sea = o;
      });
      const pos = (
        sea as unknown as { geometry: { attributes: { position: { array: Float32Array } } } }
      ).geometry.attributes.position.array;
      let minY = Infinity;
      let maxY = -Infinity;
      let minX = Infinity;
      let maxX = -Infinity;
      for (let i = 0; i < pos.length; i += 3) {
        minX = Math.min(minX, pos[i] ?? 0);
        maxX = Math.max(maxX, pos[i] ?? 0);
        minY = Math.min(minY, pos[i + 1] ?? 0);
        maxY = Math.max(maxY, pos[i + 1] ?? 0);
      }
      return { minX, maxX, minY, spanY: maxY - minY };
    });
    // 平的、在海面高度上（浪在着色器里起伏），从码头岸线底下一直铺到远裁剪面附近
    expect(box.spanY).toBeLessThan(1e-3);
    expect(box.minY).toBeCloseTo(-1.6, 3);
    expect(box.minX).toBeLessThan(30);
    expect(box.maxX).toBeGreaterThan(800);
  });

  test('every live enemy bolt is drawn from instance 0', async ({ page }) => {
    await deploy(page);
    const result = await page.evaluate(async () => {
      const G = (globalThis as Win).__G;
      let mesh: { count: number; instanceMatrix: { array: Float32Array } } | null = null;
      G.scene.traverse((o) => {
        const mat = o['material'] as { name?: string } | undefined;
        if (o['isInstancedMesh'] && mat?.name === 'emissive') mesh = o as never;
      });
      const bolts = G.enemies.debug.bolts as Array<{
        active: boolean;
        life: number;
        len: number;
        pos: { set(x: number, y: number, z: number): void };
        dir: { set(x: number, y: number, z: number): void };
        from: { copy(v: unknown): void };
      }>;
      const bolt = bolts.find((b) => !b.active);
      if (!bolt || !mesh) return null;
      bolt.active = true;
      bolt.life = 1.3;
      bolt.len = 0;
      // 高空、朝上：两帧内碰不到任何东西
      bolt.pos.set(0, 40, 0);
      bolt.dir.set(0, 1, 0);
      bolt.from.copy(bolt.pos);
      await new Promise((r) => requestAnimationFrame(r));
      await new Promise((r) => requestAnimationFrame(r));
      const m = mesh as { count: number; instanceMatrix: { array: Float32Array } };
      return {
        count: m.count,
        x: m.instanceMatrix.array[12],
        y: m.instanceMatrix.array[13],
        z: m.instanceMatrix.array[14],
      };
    });
    expect(result).not.toBeNull();
    expect(result!.count).toBeGreaterThan(0);
    // 实例 0 就是这发弹道（旧代码里实例 0 停在世界原点）
    expect(result!.x).toBeCloseTo(0, 3);
    expect(result!.y).toBeGreaterThan(39);
    expect(result!.z).toBeCloseTo(0, 3);
  });
});

test('every shader compiles without errors', async ({ page }) => {
  await page.goto('/?q=test&noaudio=1&shadercheck=1', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#boot')).toHaveClass(/done|is-done/, { timeout: 120_000 });
  const check = await page
    .waitForFunction(
      () => {
        const s = (
          globalThis as typeof globalThis & { __stats?: () => Record<string, unknown> }
        ).__stats?.();
        const c = s?.['shaderCheck'] as
          | { done: boolean; modules: number; errors: string[] }
          | undefined;
        return c?.done ? c : null;
      },
      null,
      { timeout: 60_000 },
    )
    .then((h) => h.jsonValue() as Promise<{ modules: number; errors: string[] }>);
  expect(check.errors).toEqual([]);
  // shader-sources.ts 列出的全部着色器都编译过
  expect(check.modules).toBeGreaterThanOrEqual(59);
});

test('a lost GPU device shows the reload banner and freezes the game', async ({ page }) => {
  await page.goto('/?q=test&noaudio=1', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#boot')).toHaveClass(/done|is-done/, { timeout: 120_000 });
  await page.locator('[data-act="deploy"]').click();
  // 等到真正进入对局：此时丢失设备应当暂停
  await page.waitForFunction(
    () =>
      (globalThis as typeof globalThis & { __G: { game: { state: string } } }).__G.game.state ===
      'playing',
    null,
    { timeout: 60_000 },
  );
  type G = {
    __G: {
      game: { state: string };
      time: { frame: number };
      render: { gpu: { device: GPUDevice } };
    };
  };
  // 不经过 dispose() 直接销毁设备：对渲染器来说就是意外丢失（驱动重置、显卡掉线时同样走这条路）
  await page.evaluate(() => (globalThis as typeof globalThis & G).__G.render.gpu.device.destroy());
  await expect(page.locator('#fatal')).toBeVisible();
  const frameAt = () => page.evaluate(() => (globalThis as typeof globalThis & G).__G.time.frame);
  const first = await frameAt();
  await page.waitForTimeout(1000);
  expect(await frameAt()).toBe(first);
  expect(await page.evaluate(() => (globalThis as typeof globalThis & G).__G.game.state)).toBe(
    'paused',
  );
  // 横幅铺满画面、挡住暂停菜单：点画面中间（"继续"按钮所在）也不会恢复
  await page.mouse.click(640, 360);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  expect(await frameAt()).toBe(first);
  expect(await page.evaluate(() => (globalThis as typeof globalThis & G).__G.game.state)).toBe(
    'paused',
  );
});
