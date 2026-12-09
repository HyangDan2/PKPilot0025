import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// GitHub Pages project site: https://hyangdan2.github.io/PKPilot0025/
// The published tree mirrors the addendum §29 layout:
//   /PKPilot0025/          product landing
//   /PKPilot0025/app/      application
//   /PKPilot0025/docs/     user documentation
//   /PKPilot0025/report/   engineering dashboard
//   /PKPilot0025/qa/       QA dashboard
//   /PKPilot0025/benchmark/ benchmark dashboard
export default defineConfig({
  base: '/PKPilot0025/',
  plugins: [react()],
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: true,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      input: {
        landing: resolve(__dirname, 'index.html'),
        app: resolve(__dirname, 'app/index.html'),
        report: resolve(__dirname, 'report/index.html'),
        qa: resolve(__dirname, 'qa/index.html'),
        benchmark: resolve(__dirname, 'benchmark/index.html'),
        docs: resolve(__dirname, 'docs/index.html'),
        charts: resolve(__dirname, 'charts/index.html'),
      },
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          langgraph: ['@langchain/langgraph', '@langchain/core'],
          markdown: ['marked', 'dompurify', 'highlight.js/lib/core'],
        },
      },
    },
  },
  server: { host: true, port: 5175, strictPort: true },
  preview: { host: true, port: 4175, strictPort: true },
});
