import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  optimizeDeps: { exclude: ['occt-wasm'] },
  build: { outDir: 'dist', sourcemap: false, target: 'esnext' },
  server: { host: '0.0.0.0' },
});
