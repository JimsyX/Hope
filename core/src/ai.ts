import type { Resolver, ResolverAnswer } from './resolver.ts';

/**
 * Interface commune aux fournisseurs d'IA (Gemini, Claude, modèle local…).
 * Le cœur ne dépend d'aucun fournisseur : chaque application branche le sien.
 */
/** Sensibilité des données envoyées (voir docs/AI_ARCHITECTURE.md). Par défaut : « internal ». */
export type DataSensitivity = 'public' | 'internal' | 'confidential' | 'secret';

export interface AIRequest {
  system?: string;
  /** Sensibilité du contenu : le routeur s'en sert pour garder en local ce qui doit l'être. */
  sensitivity?: DataSensitivity;
  prompt: string;
  /** Demande une réponse JSON. */
  json?: boolean;
  maxTokens?: number;
}

export interface AIProvider {
  id: string;
  label: string;
  complete(request: AIRequest): Promise<string>;
}

export interface AIResolverOptions<Q, A> {
  id?: string;
  provider: AIProvider;
  toRequest(query: Q): AIRequest;
  parse(raw: string): A | null;
  /** Confiance attribuée à une réponse IA valide (défaut 0.6 : jamais « certaine »). */
  confidence?: number;
}

/** Transforme un fournisseur d'IA en dernier maillon d'une ResolverChain. */
export function aiResolver<Q, A>(options: AIResolverOptions<Q, A>): Resolver<Q, A> {
  return {
    id: options.id ?? `ai:${options.provider.id}`,
    tier: 'ai',
    async resolve(query: Q): Promise<ResolverAnswer<A> | null> {
      const raw = await options.provider.complete(options.toRequest(query));
      const value = options.parse(raw);
      return value === null ? null : { value, confidence: options.confidence ?? 0.6 };
    },
  };
}

/** Analyse tolérante d'une réponse JSON d'IA (retire les blocs ```json). */
export function parseAIJson<T>(raw: string): T | null {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return null;
  }
}
