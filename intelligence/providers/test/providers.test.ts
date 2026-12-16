import { describe, expect, it } from 'vitest';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { MemoryStorage } from '@eco/core';
import { Hub, PolicyStore } from '@eco/ai-hub';
import { fetchTransport, llamaCpp, ollama, openAICompatible, ProviderError, type HttpRequest, type HttpTransport } from '../src/index.ts';

/** Moteur simulé : répond selon le chemin et retient les requêtes. */
function fake(routes: Record<string, (body: unknown) => { status?: number; json: unknown }>): HttpTransport & { calls: HttpRequest[] } {
  const calls: HttpRequest[] = [];
  const t = (async (req: HttpRequest) => {
    calls.push(req);
    const handler = routes[`${req.method} ${req.path}`];
    if (!handler) return { status: 404, text: '{"error":"inconnu"}' };
    const out = handler(req.body);
    return { status: out.status ?? 200, text: JSON.stringify(out.json) };
  }) as HttpTransport & { calls: HttpRequest[] };
  t.calls = calls;
  return t;
}

describe('Ollama', () => {
  const transport = fake({
    'GET /api/version': () => ({ json: { version: '0.40.22' } }),
    'GET /api/tags': () => ({
      json: { models: [{ name: 'qwen2.5:0.5b', details: { parameter_size: '494.03M', context_length: 32768 }, capabilities: ['completion', 'tools'] }] },
    }),
    'POST /api/chat': () => ({ json: { message: { role: 'assistant', content: 'Bonjour' }, prompt_eval_count: 12, eval_count: 3 } }),
  });
  const p = ollama({ transport });

  it('liste les modèles avec leurs caractéristiques', async () => {
    expect(await p.available()).toBe(true);
    const [m] = await p.listModels();
    expect(m).toMatchObject({ id: 'ollama:qwen2.5:0.5b', name: 'qwen2.5:0.5b', location: 'local', quality: 1, contextTokens: 8192 });
    expect(m?.capabilities).toEqual(expect.arrayContaining(['chat', 'json', 'tools']));
  });

  it('envoie une conversation et lit la réponse', async () => {
    const r = await p.complete({ model: 'qwen2.5:0.5b', messages: [{ role: 'user', content: 'Salut' }], json: true, maxTokens: 50 });
    expect(r).toEqual({ text: 'Bonjour', inputTokens: 12, outputTokens: 3 });
    expect(transport.calls.at(-1)?.body).toMatchObject({ stream: false, format: 'json', options: { num_predict: 50, num_ctx: 8192 } });
  });

  it('erreurs lisibles ; indisponible sans lever d’erreur', async () => {
    const down = ollama({ transport: async () => Promise.reject(new Error('ECONNREFUSED')) });
    expect(await down.available()).toBe(false);
    await expect(down.complete({ model: 'x', messages: [] })).rejects.toThrow(/injoignable/);
    const missing = ollama({ transport: fake({ 'POST /api/chat': () => ({ status: 404, json: { error: 'model "x" not found' } }) }) });
    await expect(missing.complete({ model: 'x', messages: [] })).rejects.toThrow('le moteur a répondu 404 : model "x" not found');
  });
});

describe('Compatible OpenAI (llama.cpp, distants)', () => {
  it('llama.cpp : modèles et réponse', async () => {
    const transport = fake({
      'GET /v1/models': () => ({ json: { data: [{ id: 'smollm2-1.7b-instruct' }] } }),
      'POST /v1/chat/completions': () => ({ json: { choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 7, completion_tokens: 4 } } }),
    });
    const p = llamaCpp({ transport });
    expect(p.id).toBe('llamacpp');
    expect((await p.listModels())[0]).toMatchObject({ id: 'llamacpp:smollm2-1.7b-instruct', location: 'local', quality: 2 });
    expect(await p.complete({ model: 'm', messages: [], json: true })).toEqual({ text: '{"ok":true}', inputTokens: 7, outputTokens: 4 });
    expect(transport.calls.at(-1)?.body).toMatchObject({ response_format: { type: 'json_object' } });
  });

  it('un moteur distant ne peut pas être branché directement depuis la page (clé)', () => {
    expect(() => openAICompatible({ id: 'x', label: 'X', location: 'cloud', baseUrl: 'https://api.example.com' })).toThrow(/backend/);
  });

  it('le jeton d’autorisation et la sensibilité vont au backend', async () => {
    const transport = fake({ 'POST /v1/chat/completions': () => ({ json: { choices: [{ message: { content: 'ok' } }] } }) });
    const p = openAICompatible({ id: 'cloud', label: 'Cloud', location: 'cloud', transport, models: [] });
    await p.complete({ model: 'm', messages: [], grant: 'g1', sensitivity: 'confidential' });
    expect(transport.calls[0]).toMatchObject({ grant: 'g1', sensitivity: 'confidential' });
  });
});

describe('Transport fetch', () => {
  it('un moteur « local » doit être sur cette machine', () => {
    expect(() => fetchTransport('http://192.168.1.20:11434')).toThrow(ProviderError);
    expect(() => fetchTransport('http://ollama.example.com')).toThrow(/localhost/);
    expect(() => fetchTransport('http://127.0.0.1:11434')).not.toThrow();
    expect(() => fetchTransport('http://localhost:8080')).not.toThrow();
  });

  it('dialogue avec un vrai serveur HTTP local (simulé)', async () => {
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (c: Buffer) => (body += c.toString()));
      req.on('end', () => {
        res.setHeader('content-type', 'application/json');
        if (req.url === '/api/version') return res.end('{"version":"test"}');
        if (req.url === '/api/tags') return res.end('{"models":[{"name":"simule:1b"}]}');
        if (req.url === '/api/chat') {
          const q = JSON.parse(body) as { messages: { content: string }[] };
          return res.end(JSON.stringify({ message: { content: `écho : ${q.messages.at(-1)?.content}` } }));
        }
        res.statusCode = 404;
        res.end('{}');
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const port = (server.address() as AddressInfo).port;
    try {
      const store = await PolicyStore.open(new MemoryStorage(), { authorize: async () => {} });
      const hub = new Hub({ brand: 'forge', providers: [ollama({ baseUrl: `http://127.0.0.1:${port}` })], policy: store, gate: { authorize: async () => {} } });
      const r = await hub.run({ agent: 'assistant', parts: [{ text: 'bonjour' }] });
      expect(r.text).toBe('écho : bonjour');
      expect(r.model.id).toBe('ollama:simule:1b');
    } finally {
      server.close();
    }
  });
});

// Test avec un vrai modèle local : lancé seulement si OLLAMA_TEST_URL est défini
// (ex. OLLAMA_TEST_URL=http://127.0.0.1:11434 pnpm test). Aucun accès Internet.
const REAL = process.env.OLLAMA_TEST_URL;
describe.skipIf(!REAL)('Avec un vrai modèle local (Ollama)', () => {
  it('le Hub répond hors ligne avec le modèle local, via les deux protocoles', { timeout: 120_000 }, async () => {
    const store = await PolicyStore.open(new MemoryStorage(), { authorize: async () => {} });
    const viaOllama = ollama({ baseUrl: REAL });
    const viaOpenAI = openAICompatible({ id: 'ollama-v1', label: 'Ollama (protocole OpenAI)', location: 'local', baseUrl: REAL });
    const models = await viaOllama.listModels();
    expect(models.length).toBeGreaterThan(0);

    const hub = new Hub({ brand: 'forge', providers: [viaOllama], policy: store, gate: { authorize: async () => {} } });
    const r = await hub.run({ agent: 'assistant', parts: [{ text: 'Réponds seulement par le mot : bonjour' }], maxTokens: 20, complexity: 'simple' });
    expect(r.model.location).toBe('local');
    expect(r.text.trim().length).toBeGreaterThan(0);

    const json = await viaOpenAI.complete({ model: models[0]!.name, messages: [{ role: 'user', content: 'Donne un objet JSON {"ok": true}' }], json: true, maxTokens: 30 });
    expect(() => JSON.parse(json.text)).not.toThrow();
  });
});
