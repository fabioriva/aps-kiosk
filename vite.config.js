import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => ({
  root: fileURLToPath(new URL('./frontend/', import.meta.url)),
  plugins: [svelte()],
  server: {
    host: '127.0.0.1',
    strictPort: true,
    proxy: {
      '/api': `http://127.0.0.1:${loadEnv(mode, process.cwd(), '').PORT ?? 9999}`,
    },
  },
}));
