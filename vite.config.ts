import { defineConfig } from 'vite';
import { worldFilesPlugin } from './tools/world-files-plugin.mjs';

export default defineConfig(({ mode }) => ({
  base: './',
  // Disk middleware is exercised separately against real local HTTP servers.
  plugins: mode === 'test' ? [] : [worldFilesPlugin()],
  // .tmp/ is scratch space for local check scripts (screenshots, browser profiles with thousands of files); none of
  // it is part of the game, and watching it made the dev server crawl at startup.
  server: { watch: { ignored: ['**/.tmp/**'] } },
  build: {
    rollupOptions: {
      input: { game: 'index.html', editor: 'editor/index.html' },
      // Three.js (about 610 kB, add-ons included) in a chunk of its own, so the size warning below watches the
      // game's own code (a browser would also keep three.js cached across game updates; the desktop app gains
      // nothing from that). Module ids use forward slashes on every platform.
      output: { manualChunks: (id) => (id.includes('/node_modules/three/') ? 'three' : undefined) },
    },
    target: 'es2022',
    // Just above three.js's chunk; the game's shared code is about 290 kB. A warning means something grew a lot.
    chunkSizeWarningLimit: 650,
  },
}));
