import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  // Relative asset URLs: the same build runs from GitHub Pages (/delve-tabletop-hub/), the desktop app
  // (tauri://) and the desktop host's LAN server (http://<ip>:30120/).
  base: './',
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      '@delve/shared': fileURLToPath(
        new URL('../../packages/shared/src/index.ts', import.meta.url),
      ),
      '@delve/engine': fileURLToPath(
        new URL('../../packages/engine/src/index.ts', import.meta.url),
      ),
      '@delve/networking': fileURLToPath(
        new URL('../../packages/networking/src/index.ts', import.meta.url),
      ),
      '@delve/sdk': fileURLToPath(new URL('../../packages/sdk/src/index.ts', import.meta.url)),
      '@delve/delve-sync': fileURLToPath(
        new URL('../../packages/delve-sync/src/index.ts', import.meta.url),
      ),
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
