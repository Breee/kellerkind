import { defineConfig } from 'vite';

export default defineConfig({
  root: 'web',
  build: {
    outDir: '../server/web',
    emptyOutDir: true,
  },
});
