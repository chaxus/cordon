import { defineConfig } from 'vitest/config';
import viteConfig from './vite.config';

// `three` 的别名（指向 shim）从 vite.config.ts 继承
export default defineConfig({
  ...viteConfig,
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
