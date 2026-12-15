import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: { port: 3001, host: '0.0.0.0' },
  build: {
    target: 'es2022',
    // Chaque module Forge est un fichier séparé, chargé à son activation.
    chunkSizeWarningLimit: 300,
  },
});
