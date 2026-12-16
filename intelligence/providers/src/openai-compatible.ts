import { z } from 'zod';
import { describeModel, type ProviderAdapter } from '@eco/ai-hub';
import type { EngineLocation, ModelInfo } from '@eco/contracts';
import { callJson, fetchTransport, probe, ProviderError, type HttpTransport } from './transport.ts';

const Models = z.object({ data: z.array(z.object({ id: z.string() })) });
const Completion = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
  usage: z.object({ prompt_tokens: z.number().optional(), completion_tokens: z.number().optional() }).partial().optional(),
});

export interface OpenAICompatibleOptions {
  id: string;
  label: string;
  location: EngineLocation;
  /** Adresse du serveur (sans « /v1 »). Locale obligatoire si `location` vaut « local ». */
  baseUrl?: string;
  transport?: HttpTransport;
  /** Modèles déclarés (fournisseurs distants) : sinon, lus sur « /v1/models ». */
  models?: ModelInfo[];
  /** Contexte des modèles lus sur le serveur (défaut 8192). */
  contextTokens?: number;
}

/**
 * Un seul adaptateur pour tous les serveurs « compatibles OpenAI » : llama.cpp (`llama-server`),
 * et les fournisseurs distants — ces derniers uniquement via le backend, qui détient la clé.
 */
export function openAICompatible(options: OpenAICompatibleOptions): ProviderAdapter {
  if (!options.transport && !options.baseUrl) throw new ProviderError(`${options.label} : adresse ou transport requis`);
  if (options.location === 'cloud' && !options.transport) {
    // Une IA distante demande une clé : elle ne doit jamais se trouver dans la page.
    throw new ProviderError(`${options.label} : un moteur distant passe obligatoirement par le backend (clé hors de la page)`);
  }
  const transport = options.transport ?? fetchTransport(options.baseUrl!, { local: true });
  return {
    id: options.id,
    label: options.label,
    location: options.location,
    available: (signal) => (options.models ? Promise.resolve(options.models.length > 0) : probe(transport, '/v1/models', signal)),
    async listModels(signal) {
      if (options.models) return options.models;
      const parsed = Models.safeParse(await callJson(transport, { method: 'GET', path: '/v1/models', signal }));
      if (!parsed.success) throw new ProviderError(`réponse inattendue de ${options.label} (liste des modèles)`);
      return parsed.data.data.map((m) => describeModel(options.id, m.id, options.location, { contextTokens: options.contextTokens ?? 8192 }));
    },
    async complete(request, signal) {
      const body = {
        model: request.model,
        messages: request.messages,
        stream: false,
        ...(request.maxTokens ? { max_tokens: request.maxTokens } : {}),
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        ...(request.json ? { response_format: { type: 'json_object' } } : {}),
      };
      const parsed = Completion.safeParse(
        await callJson(transport, { method: 'POST', path: '/v1/chat/completions', body, signal, grant: request.grant, sensitivity: request.sensitivity }),
      );
      if (!parsed.success) throw new ProviderError(`réponse inattendue de ${options.label}`);
      return {
        text: parsed.data.choices[0]!.message.content ?? '',
        inputTokens: parsed.data.usage?.prompt_tokens,
        outputTokens: parsed.data.usage?.completion_tokens,
      };
    },
  };
}

/** llama.cpp (`llama-server`) : plus léger qu'Ollama, adapté aux machines modestes. */
export const llamaCpp = (options: { baseUrl?: string; transport?: HttpTransport } = {}) =>
  openAICompatible({ id: 'llamacpp', label: 'llama.cpp', location: 'local', baseUrl: options.baseUrl ?? 'http://127.0.0.1:8080', transport: options.transport });
