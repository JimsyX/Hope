import { LRUCache } from './cache.ts';

/**
 * Chaîne de résolution « IA en dernier recours ».
 *
 * Toute demande passe d'abord par les niveaux déterministes, du moins coûteux au plus coûteux :
 *   1. rules     — règles explicites (instantané, gratuit, explicable)
 *   2. knowledge — base de connaissances / catalogues
 *   3. heuristic — calculs et modèles (templates, scores)
 *   4. ai        — seulement si tout le reste a échoué ET que l'utilisateur l'autorise
 *
 * Les réponses sont mises en cache pour ne jamais payer deux fois la même question.
 */

export type ResolverTier = 'rules' | 'knowledge' | 'heuristic' | 'ai';

export const TIER_ORDER: readonly ResolverTier[] = ['rules', 'knowledge', 'heuristic', 'ai'];

export interface Resolver<Q, A> {
  id: string;
  tier: ResolverTier;
  canHandle?(query: Q): boolean;
  /** Renvoie null pour passer la main au niveau suivant. */
  resolve(query: Q): Promise<ResolverAnswer<A> | null> | ResolverAnswer<A> | null;
}

export interface ResolverAnswer<A> {
  value: A;
  /** Confiance entre 0 et 1. */
  confidence: number;
}

export interface Resolution<A> extends ResolverAnswer<A> {
  resolvedBy: string;
  tier: ResolverTier;
  cached: boolean;
}

export interface ResolveOptions {
  /** Autorise l'appel à l'IA (désactivé par défaut). */
  allowAI?: boolean;
  /** Confiance minimale pour accepter une réponse (défaut 0.5). */
  minConfidence?: number;
  /** Ignore le cache. */
  fresh?: boolean;
}

export class ResolverChain<Q, A> {
  private resolvers: Resolver<Q, A>[] = [];
  private readonly cache: LRUCache<string, Resolution<A>>;

  constructor(
    private readonly keyOf: (query: Q) => string = (q) => JSON.stringify(q),
    cacheSize = 200,
  ) {
    this.cache = new LRUCache(cacheSize);
  }

  use(resolver: Resolver<Q, A>): this {
    this.resolvers = this.resolvers.filter((r) => r.id !== resolver.id);
    this.resolvers.push(resolver);
    // Tri stable : l'ordre d'ajout est conservé à l'intérieur d'un même niveau.
    this.resolvers.sort((a, b) => TIER_ORDER.indexOf(a.tier) - TIER_ORDER.indexOf(b.tier));
    return this;
  }

  remove(id: string): boolean {
    const before = this.resolvers.length;
    this.resolvers = this.resolvers.filter((r) => r.id !== id);
    return before !== this.resolvers.length;
  }

  list(): readonly Resolver<Q, A>[] {
    return this.resolvers;
  }

  async resolve(query: Q, options: ResolveOptions = {}): Promise<Resolution<A> | null> {
    const min = options.minConfidence ?? 0.5;
    const key = this.keyOf(query);
    if (!options.fresh) {
      const hit = this.cache.get(key);
      if (hit && (hit.tier !== 'ai' || options.allowAI)) return { ...hit, cached: true };
    }
    let best: Resolution<A> | null = null;
    for (const r of this.resolvers) {
      if (r.tier === 'ai' && !options.allowAI) continue;
      if (r.canHandle && !r.canHandle(query)) continue;
      let answer: ResolverAnswer<A> | null;
      try {
        answer = await r.resolve(query);
      } catch {
        continue; // un niveau en échec passe la main au suivant
      }
      if (!answer) continue;
      const res: Resolution<A> = { ...answer, resolvedBy: r.id, tier: r.tier, cached: false };
      if (!best || res.confidence > best.confidence) best = res;
      if (res.confidence >= min) break;
    }
    if (best && best.confidence >= min) {
      this.cache.set(key, best);
      return best;
    }
    return best; // meilleure réponse partielle (confiance faible), ou null
  }

  clearCache(): void {
    this.cache.clear();
  }
}
