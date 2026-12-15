import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { geminiRelay } from './server/gemini-relay';

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      // La clé reste côté serveur (relais) : elle n'est jamais injectée dans le code client.
      plugins: [react(), geminiRelay({ apiKey: env.GEMINI_API_KEY, allowRemote: env.HOPE_RELAY_ALLOW_REMOTE === '1' })],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
