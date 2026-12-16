import path from 'path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { geminiRelay } from './server/gemini-relay';

/**
 * Politique de sécurité du contenu, ajoutée à la version construite seulement (le mode développement
 * a besoin d'un script en ligne pour le rechargement à chaud). Aucune ressource externe n'est permise ;
 * l'IA passe par le relais de la même origine (`/api/…`).
 */
const CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";
function contentSecurityPolicy(): Plugin {
  return {
    name: 'hope-csp',
    apply: 'build',
    transformIndexHtml: (html) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
  };
}

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      // La clé reste côté serveur (relais) : elle n'est jamais injectée dans le code client.
      plugins: [react(), contentSecurityPolicy(), geminiRelay({ apiKey: env.GEMINI_API_KEY, allowRemote: env.HOPE_RELAY_ALLOW_REMOTE === '1' })],
      // Polices jamais intégrées en « data: » : la CSP n'autorise que les fichiers de l'application.
      build: { assetsInlineLimit: (file: string) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined) },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
