import { fileURLToPath, URL } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vitest/config';

const resolveFromRoot = (relativePath: string) =>
  fileURLToPath(new URL(relativePath, import.meta.url));

export default defineConfig({
  // Vue SFCs of @delve/ui and the client are compiled for component tests (happy-dom per file).
  plugins: [vue()],
  resolve: {
    alias: {
      '@delve/shared': resolveFromRoot('./packages/shared/src/index.ts'),
      '@delve/engine': resolveFromRoot('./packages/engine/src/index.ts'),
      '@delve/networking': resolveFromRoot('./packages/networking/src/index.ts'),
      '@delve/sdk': resolveFromRoot('./packages/sdk/src/index.ts'),
      '@delve/delve-sync': resolveFromRoot('./packages/delve-sync/src/index.ts'),
      '@delve/system-pf2e': resolveFromRoot('./packages/system-pf2e/src/index.ts'),
      '@delve/signaling': resolveFromRoot('./apps/signaling/src/index.ts'),
    },
  },
  test: {
    environment: 'node',
    include: [
      'packages/*/src/**/*.test.ts',
      'packages/*/tests/**/*.test.ts',
      'apps/*/src/**/*.test.ts',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      include: ['packages/*/src/**/*.ts'],
      exclude: ['**/*.test.ts', '**/index.ts'],
    },
  },
});
