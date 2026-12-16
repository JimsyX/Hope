import type { ModelInfo, Sensitivity } from '@eco/contracts';
import { canonicalJson, GateRefusedError, LRUCache, sha256, type AIProvider, type Gate } from '@eco/core';
import { classify, type Classification } from './classify.ts';
import type { PolicyStore } from './policy.ts';
import { route, type RoutingDecision } from './router.ts';
import type { AgentOrAssistant, ChatMessage, HubRequest, ProviderAdapter, TaskProfile } from './types.ts';

/** Ce que le journal de l'IA retient : des métadonnées, jamais le contenu. */
export interface HubLogEntry {
  at: string;
  agent: AgentOrAssistant;
  outcome: 'ok' | 'refused' | 'failed' | 'cached';
  sensitivity: Sensitivity;
  model?: string;
  location?: 'local' | 'cloud';
  durationMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  /** Modèles essayés avant celui qui a répondu. */
  fallbackFrom?: string[];
  reason: string;
}

export interface HubResult {
  text: string;
  model: ModelInfo;
  decision: RoutingDecision;
  classification: Classification;
  durationMs: number;
  cached: boolean;
}

export type HubRefusalCode = 'secret' | 'no-model' | 'rejected' | 'failed';

/** La demande n'a pas été envoyée (ou n'a abouti nulle part). Le message est lisible par l'utilisateur. */
export class HubRefusal extends Error {
  override name = 'HubRefusal';
  constructor(
    message: string,
    readonly code: HubRefusalCode,
    readonly decision?: RoutingDecision,
  ) {
    super(message);
  }
}

export interface HubStatus {
  providers: { id: string; label: string; location: 'local' | 'cloud'; available: boolean }[];
  models: ModelInfo[];
}

export interface HubOptions {
  brand: string;
  providers: ProviderAdapter[];
  policy: PolicyStore;
  /** Forge Control : seule voie vers une autorisation « ai.cloud.sensitive ». */
  gate: Gate;
  log?: (entry: HubLogEntry) => void;
  /** Mémoire libre pour un modèle local (Go), si la plateforme la connaît. */
  memoryGb?: () => number | undefined;
  /** Délai maximal d'une réponse (défaut : 2 minutes, les modèles locaux peuvent être lents). */
  timeoutMs?: number;
  /** Durée pendant laquelle l'état des moteurs est réutilisé (défaut : 15 s). */
  statusTtlMs?: number;
  now?: () => number;
}

/**
 * Intelligence Hub : l'aiguilleur. Il ne décide jamais seul d'envoyer des données
 * confidentielles à l'extérieur, et n'envoie jamais un secret.
 */
export class Hub {
  private readonly cache = new LRUCache<string, { text: string; model: ModelInfo }>(100);
  private statusCache: { at: number; value: HubStatus } | null = null;
  private readonly now: () => number;

  constructor(private readonly options: HubOptions) {
    this.now = options.now ?? Date.now;
  }

  get brand(): string {
    return this.options.brand;
  }

  get policy(): PolicyStore {
    return this.options.policy;
  }

  /** État des moteurs et modèles disponibles (mis en cache quelques secondes). */
  async status(fresh = false): Promise<HubStatus> {
    const ttl = this.options.statusTtlMs ?? 15_000;
    if (!fresh && this.statusCache && this.now() - this.statusCache.at < ttl) return this.statusCache.value;
    const providers = await Promise.all(
      this.options.providers.map(async (p) => {
        const available = await p.available().catch(() => false);
        const models = available ? await p.listModels().catch(() => []) : [];
        return { info: { id: p.id, label: p.label, location: p.location, available }, models };
      }),
    );
    const value: HubStatus = { providers: providers.map((p) => p.info), models: providers.flatMap((p) => p.models) };
    this.statusCache = { at: this.now(), value };
    return value;
  }

  /** Profil d'une demande : sensibilité (le maximum de son contenu), taille, besoins. */
  profile(request: HubRequest): { profile: TaskProfile; classification: Classification } {
    const policy = this.options.policy.get(request.projectId);
    const classification = classify(request.parts, policy.dataSensitivity ?? 'internal');
    const chars = (request.system?.length ?? 0) + request.parts.reduce((n, p) => n + p.text.length, 0);
    const profile: TaskProfile = {
      agent: request.agent,
      complexity: request.complexity ?? 'moyenne',
      needs: [...new Set([...(request.needs ?? ['chat']), ...(request.json ? (['json'] as const) : [])])],
      // ~4 caractères par jeton, plus la place de la réponse.
      contextTokens: Math.ceil(chars / 4) + (request.maxTokens ?? 1024),
      sensitivity: classification.level,
      latency: request.latency ?? 'interactive',
    };
    return { profile, classification };
  }

  /** Ce que ferait le Hub, sans rien envoyer : pour expliquer avant d'agir. */
  async plan(request: HubRequest, cloudApproved = false): Promise<{ profile: TaskProfile; classification: Classification; decision: RoutingDecision }> {
    const { profile, classification } = this.profile(request);
    const status = await this.status();
    const decision = route({
      profile,
      policy: this.options.policy.get(request.projectId),
      models: status.models,
      available: new Set(status.providers.filter((p) => p.available).map((p) => p.id)),
      cloudApproved,
      memoryGb: this.options.memoryGb?.(),
    });
    return { profile, classification, decision };
  }

  async run(request: HubRequest, signal?: AbortSignal): Promise<HubResult> {
    const started = this.now();
    let { profile, classification, decision } = await this.plan(request);
    const base = { agent: request.agent, sensitivity: profile.sensitivity };

    if (decision.blocked === 'secret') {
      this.log({ ...base, outcome: 'refused', reason: decision.reason });
      throw new HubRefusal(decision.reason, 'secret', decision);
    }

    // Cache : seulement pour des données publiques ou internes, et cloisonné par marque.
    const cacheable = profile.sensitivity === 'public' || profile.sensitivity === 'internal';
    const key = cacheable ? sha256(canonicalJson({ brand: this.brand, agent: request.agent, system: request.system ?? '', parts: request.parts.map((p) => p.text), json: !!request.json })) : '';
    const hit = cacheable ? this.cache.get(key) : undefined;
    if (hit && decision.candidates.some((m) => m.id === hit.model.id)) {
      this.log({ ...base, outcome: 'cached', model: hit.model.id, location: hit.model.location, reason: 'réponse déjà connue' });
      return { text: hit.text, model: hit.model, decision, classification, durationMs: 0, cached: true };
    }

    let grant: string | undefined;
    if (!decision.model && decision.requiresApproval) {
      // Données confidentielles, pas d'IA locale capable : c'est à vous de décider, dans Forge Control.
      try {
        const authorized = await this.options.gate.authorize({
          kind: 'ai.cloud.sensitive',
          target: request.projectId ?? 'ia',
          consumeLater: true,
          reason: decision.requiresApproval.reason,
          details: { agent: request.agent, sensibilité: profile.sensitivity, raisons: classification.reasons.join(' ; ') },
        });
        grant = typeof authorized === 'string' ? authorized : undefined;
      } catch (e) {
        if (e instanceof GateRefusedError) {
          const reason = 'Envoi refusé : les données restent sur votre machine.';
          this.log({ ...base, outcome: 'refused', reason });
          throw new HubRefusal(reason, 'rejected', decision);
        }
        throw e;
      }
      ({ profile, classification, decision } = await this.plan(request, true));
    }

    if (!decision.model) {
      this.log({ ...base, outcome: 'refused', reason: decision.reason });
      throw new HubRefusal(decision.reason, 'no-model', decision);
    }

    const messages: ChatMessage[] = [
      ...(request.system ? [{ role: 'system' as const, content: request.system }] : []),
      { role: 'user', content: request.parts.map((p) => p.text).join('\n\n') },
    ];
    const tried: string[] = [];
    // Repli : uniquement parmi les modèles déjà permis par les filtres.
    for (const model of decision.candidates) {
      const provider = this.options.providers.find((p) => p.id === model.provider);
      if (!provider) continue;
      const t0 = this.now();
      const timeout = AbortSignal.timeout(this.options.timeoutMs ?? 120_000);
      try {
        const res = await provider.complete(
          {
            model: model.name,
            messages,
            json: request.json,
            maxTokens: request.maxTokens,
            sensitivity: profile.sensitivity,
            ...(model.location === 'cloud' && grant ? { grant } : {}),
          },
          signal ? AbortSignal.any([signal, timeout]) : timeout,
        );
        if (!res.text.trim()) throw new Error('réponse vide');
        const durationMs = this.now() - t0;
        this.log({
          ...base,
          outcome: 'ok',
          model: model.id,
          location: model.location,
          durationMs,
          inputTokens: res.inputTokens,
          outputTokens: res.outputTokens,
          fallbackFrom: tried.length ? [...tried] : undefined,
          reason: decision.reason,
        });
        if (cacheable) this.cache.set(key, { text: res.text, model });
        const chosen = tried.length ? { ...decision, model, reason: `${decision.reason} (repli après : ${tried.join(', ')})` } : decision;
        return { text: res.text, model, decision: chosen, classification, durationMs: this.now() - started, cached: false };
      } catch (e) {
        if (signal?.aborted) throw e;
        tried.push(model.id);
        // Un grant est à usage unique : il ne sert qu'au premier moteur distant essayé.
        if (model.location === 'cloud') grant = undefined;
      }
    }
    const reason = `Aucun moteur n’a pu répondre (${tried.join(', ')}).`;
    this.log({ ...base, outcome: 'failed', reason, fallbackFrom: tried });
    this.statusCache = null;
    throw new HubRefusal(reason, 'failed', decision);
  }

  private log(entry: Omit<HubLogEntry, 'at'>): void {
    this.options.log?.({ at: new Date(this.now()).toISOString(), ...entry });
  }
}

/**
 * Branche le Hub comme dernier niveau de la chaîne « IA en dernier recours » du cœur :
 * règles → connaissances → calcul → Hub.
 */
export function hubProvider(hub: Hub, options: { agent?: AgentOrAssistant; projectId?: () => string | undefined; onResult?: (r: HubResult) => void } = {}): AIProvider {
  return {
    id: 'hub',
    label: 'Intelligence Hub',
    async complete(request) {
      const result = await hub.run({
        agent: options.agent ?? 'assistant',
        system: request.system,
        parts: [{ text: request.prompt, sensitivity: request.sensitivity, label: 'question' }],
        json: request.json,
        maxTokens: request.maxTokens,
        projectId: options.projectId?.(),
      });
      options.onResult?.(result);
      return result.text;
    },
  };
}
