import { defineConfig } from 'vite';
import { createScores, SCORES_FILE } from './server/scores.js';

const scores = (server) => { server.middlewares.use('/api/scores', createScores(SCORES_FILE)); };

// Static-friendly build: relative base so the dist/ folder can be opened from
// any host path (file server, Capacitor webview, itch.io style zip).
export default defineConfig({
  base: './',
  plugins: [{ name: 'scores', configureServer: scores, configurePreviewServer: scores }],
  build: { target: 'es2020', outDir: 'dist', assetsDir: 'assets', sourcemap: true },
  server: {
    host: '0.0.0.0',
    port: 5173,
    open: false,
    allowedHosts: true,
    hmr: process.env.DISABLE_HMR !== 'true',
    watch: process.env.DISABLE_HMR === 'true' ? null : {},
  }
});
