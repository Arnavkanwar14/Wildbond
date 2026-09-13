import { defineConfig } from 'vite';

// three.js ships its classic and WebGPU builds as separate entry files. Anything importing
// bare 'three' would load a second copy of every core class next to 'three/webgpu', and
// `instanceof` checks between them fail silently. The exact-match alias keeps one copy.
export default defineConfig({
  resolve: {
    alias: [{ find: /^three$/, replacement: 'three/webgpu' }],
  },
  server: { port: 5180, strictPort: true },
});
