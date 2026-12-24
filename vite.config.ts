import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base: './' ensures GitHub Pages works cleanly under https://<user>.github.io/<repo>/
export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    port: 5173,
    open: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1800,
  },
});