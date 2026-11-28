import { defineConfig } from 'vite';

// Static-friendly build: relative base so the dist/ folder can be opened from
// any host path (file server, Capacitor webview, itch.io style zip).
export default defineConfig({
  base: './',
  build: { target: 'es2020', outDir: 'dist', assetsDir: 'assets', sourcemap: true },
  server: { open: false }
});
