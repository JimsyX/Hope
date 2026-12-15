// Plugin Vite : relais IA côté serveur (dev et preview).
// La clé GEMINI_API_KEY est lue ici, dans Node, et n'est jamais envoyée au navigateur.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { GoogleGenAI } from '@google/genai';
import { RELAY_PATH, MAX_BODY_BYTES, checkCaller, parseRelayRequest } from './relay-policy';

type Next = (err?: unknown) => void;

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('too-large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function geminiRelay(opts: { apiKey: string | undefined; allowRemote?: boolean }): Plugin {
  const client = opts.apiKey ? new GoogleGenAI({ apiKey: opts.apiKey }) : null;

  const handler = async (req: IncomingMessage, res: ServerResponse, next: Next) => {
    if (!req.url || req.url.split('?')[0] !== RELAY_PATH) return next();
    if (req.method !== 'POST') return send(res, 405, { error: 'POST uniquement' });

    const caller = checkCaller({
      remoteAddress: req.socket.remoteAddress,
      origin: req.headers.origin,
      host: req.headers.host,
      allowRemote: opts.allowRemote ?? false,
    });
    if (caller.ok === false) return send(res, caller.status, { error: caller.error });
    if (!client) return send(res, 503, { error: 'GEMINI_API_KEY non configurée côté serveur' });

    let raw: string;
    try {
      raw = await readBody(req);
    } catch {
      return send(res, 413, { error: 'requête trop grande' });
    }
    const parsed = parseRelayRequest(raw);
    if (parsed.ok === false) return send(res, parsed.status, { error: parsed.error });

    try {
      const r = await client.models.generateContent(parsed.value as Parameters<typeof client.models.generateContent>[0]);
      send(res, 200, { text: r.text ?? '' });
    } catch (e) {
      // Message générique : aucun détail (ni clé, ni en-tête) n'est renvoyé ou journalisé.
      console.error('[hope-relay] échec de l’appel au modèle :', e instanceof Error ? e.name : 'erreur');
      send(res, 502, { error: 'le modèle n’a pas répondu' });
    }
  };

  return {
    name: 'hope-gemini-relay',
    configureServer(server) {
      server.middlewares.use((req, res, next) => void handler(req, res, next));
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => void handler(req, res, next));
    },
  };
}
