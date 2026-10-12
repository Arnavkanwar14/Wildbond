import { defineConfig } from 'vite';

// three.js ships its classic and WebGPU builds as separate entry files. Anything importing
// bare 'three' would load a second copy of every core class next to 'three/webgpu', and
// `instanceof` checks between them fail silently. The exact-match alias keeps one copy.
export default defineConfig({
  resolve: {
    alias: [{ find: /^three$/, replacement: 'three/webgpu' }],
  },
  // A long headless check (play-full.mjs plays a whole game, ~20 minutes) is destroyed by an HMR
  // page reload, and on Windows the watcher fires change events for files nothing edited. With
  // WILDBOND_NO_HMR=1 (and WILDBOND_PORT to sit beside the dev server) the same build is served
  // with the HMR client off, so a run cannot be reloaded out from under itself.
  server: {
    port: Number(process.env.WILDBOND_PORT) || 5180,
    strictPort: true,
    hmr: !process.env.WILDBOND_NO_HMR,
  },
});
