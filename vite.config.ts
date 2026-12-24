import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

export default defineConfig({
  // relative, so one build works at / and under a path (src/lib/base.ts)
  base: './',
  plugins: [preact()],
  build: {
    target: 'es2020',
  },
});
