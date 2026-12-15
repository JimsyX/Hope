// Client du relais IA : même forme que l'objet GoogleGenAI utilisé par geminiService,
// mais sans clé. Les requêtes passent par le serveur (voir server/gemini-relay.ts).

const RELAY_PATH = '/api/hope/generate';

interface GenerateRequest {
  model: string;
  contents: unknown;
  config?: Record<string, unknown>;
}

async function generateContent(req: GenerateRequest): Promise<{ text: string }> {
  const res = await fetch(RELAY_PATH, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
  if (!res.ok) throw new Error(data.error ?? `relais IA indisponible (${res.status})`);
  return { text: data.text ?? '' };
}

type Turn = { role: string; parts: { text: string }[] };

export const ai = {
  models: { generateContent },
  chats: {
    create(opts: { model: string; config?: Record<string, unknown>; history?: Turn[] }) {
      const history = [...(opts.history ?? [])];
      return {
        async sendMessage({ message }: { message: string }) {
          const contents = [...history, { role: 'user', parts: [{ text: message }] }];
          const r = await generateContent({ model: opts.model, config: opts.config, contents });
          history.push(contents[contents.length - 1]!, { role: 'model', parts: [{ text: r.text }] });
          return r;
        },
      };
    },
  },
};
