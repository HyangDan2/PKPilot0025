import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// BNA-01 compatibility harness. Built separately so the shipped application
// bundle contains no test code.
export default defineConfig({
  base: '/PKPilot0025/',
  build: {
    target: 'es2022',
    outDir: 'dist-spike',
    emptyOutDir: true,
    rollupOptions: {
      input: { compat: resolve(__dirname, 'spike/index.html') },
    },
  },
  server: { port: 5176, strictPort: true },
});
