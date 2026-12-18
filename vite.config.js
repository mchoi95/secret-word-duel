import { defineConfig } from 'vite';

// base: './' makes the build work from any GitHub Pages sub-path
// (e.g. https://<you>.github.io/secret-word-duel/).
export default defineConfig({
  base: './',
  build: { target: 'es2020', sourcemap: false },
  server: { host: true },
});
