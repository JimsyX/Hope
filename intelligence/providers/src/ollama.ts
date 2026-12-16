import { z } from 'zod';
import { describeModel, type ProviderAdapter } from '@eco/ai-hub';
import { callJson, fetchTransport, probe, ProviderError, type HttpTransport } from './transport.ts';

/** Contexte maximal demandé à Ollama : au-delà, la mémoire utilisée grimpe vite. */
export const OLLAMA_MAX_CONTEXT = 8192;

const Tags = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      details: z.object({ parameter_size: z.string().optional(), context_length: z.number().optional() }).partial().optional(),
      capabilities: z.array(z.string()).optional(),
    }),
  ),
});

const Chat = z.object({
  message: z.object({ content: z.string() }),
  prompt_eval_count: z.number().optional(),
  eval_count: z.number().optional(),
});

export interface OllamaOptions {
  id?: string;
  label?: string;
  /** Défaut : http://127.0.0.1:11434 (doit être une adresse locale). */
  baseUrl?: string;
  /** Desktop : transport du backend Rust. */
  transport?: HttpTransport;
}

/** Ollama : IA locale, installation simple, gère le téléchargement des modèles. */
export function ollama(options: OllamaOptions = {}): ProviderAdapter {
  const id = options.id ?? 'ollama';
  const transport = options.transport ?? fetchTransport(options.baseUrl ?? 'http://127.0.0.1:11434', { local: true });
  return {
    id,
    label: options.label ?? 'Ollama',
    location: 'local',
    available: (signal) => probe(transport, '/api/version', signal),
    async listModels(signal) {
      const parsed = Tags.safeParse(await callJson(transport, { method: 'GET', path: '/api/tags', signal }));
      if (!parsed.success) throw new ProviderError('réponse inattendue d’Ollama (liste des modèles)');
      return parsed.data.models.map((m) =>
        describeModel(id, m.name, 'local', {
          parameterSize: m.details?.parameter_size,
          contextTokens: Math.min(m.details?.context_length ?? OLLAMA_MAX_CONTEXT, OLLAMA_MAX_CONTEXT),
          engineCapabilities: m.capabilities,
        }),
      );
    },
    async complete(request, signal) {
      const body = {
        model: request.model,
        messages: request.messages,
        stream: false,
        ...(request.json ? { format: 'json' } : {}),
        options: {
          num_ctx: OLLAMA_MAX_CONTEXT,
          ...(request.maxTokens ? { num_predict: request.maxTokens } : {}),
          ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        },
      };
      const parsed = Chat.safeParse(await callJson(transport, { method: 'POST', path: '/api/chat', body, signal, sensitivity: request.sensitivity }));
      if (!parsed.success) throw new ProviderError('réponse inattendue d’Ollama');
      return { text: parsed.data.message.content, inputTokens: parsed.data.prompt_eval_count, outputTokens: parsed.data.eval_count };
    },
  };
}
