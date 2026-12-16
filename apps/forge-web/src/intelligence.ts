import { describeModel, Hub, hubProvider, HubRefusal, PolicyStore, type HubLogEntry, type HubResult, type ProviderAdapter } from '@eco/ai-hub';
import { llamaCpp, ollama, openAICompatible } from '@eco/ai-providers';
import type { ModelInfo } from '@eco/contracts';
import { namespaced, type AIProvider } from '@eco/core';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { localUserGate } from './control.ts';
import { forge } from './forge.ts';
import { SPACES } from './project-spaces.ts';
import { appStorage, isDesktop, loadDesktop } from './platform.ts';

/**
 * L'Intelligence Hub côté interface (chargé à la demande, avec l'Assistant ou les agents).
 *
 * - Navigateur : Ollama et llama.cpp sur cette machine (localhost), joints directement.
 * - Ordinateur : tout passe par le backend Rust (adresses locales imposées, clés des IA
 *   distantes dans le trousseau, revérification de la confidentialité).
 * Le Hub est branché comme dernier niveau de l'Assistant : règles → connaissances → calcul → IA.
 */
export interface Intelligence {
  hub: Hub;
  policy: PolicyStore;
  /** Journal de l'IA : métadonnées seulement (modèle, durée, sensibilité), jamais le contenu. */
  log: readonly HubLogEntry[];
  /** Dernier passage par l'IA de l'Assistant : réponse ou raison du refus. */
  last?: { result?: HubResult; refusal?: string };
}

let current: Intelligence | null = null;
let loading: Promise<Intelligence> | null = null;
let version = 0;
let activeProject: string | undefined;
const listeners = new Set<() => void>();
const notify = () => {
  version++;
  listeners.forEach((l) => l());
};

async function providers(): Promise<ProviderAdapter[]> {
  if (!isDesktop) return [ollama({ baseUrl: 'http://127.0.0.1:11434' }), llamaCpp({ baseUrl: 'http://127.0.0.1:8080' })];
  const d = await loadDesktop();
  const list: ProviderAdapter[] = [ollama({ transport: d.desktopLocalTransport('ollama') }), llamaCpp({ transport: d.desktopLocalTransport('llamacpp') })];
  for (const c of await d.listCloudProviders().catch(() => [])) {
    if (!c.hasKey) continue;
    const models: ModelInfo[] = c.models.map((m) => ({
      ...describeModel(c.id, m.name, 'cloud', { contextTokens: m.contextTokens }),
      quality: m.quality,
      ...(m.costPerMTokens && { costPerMTokens: m.costPerMTokens }),
    }));
    list.push(openAICompatible({ id: c.id, label: c.label, location: 'cloud', transport: d.desktopCloudTransport(c.id), models }));
  }
  return list;
}

async function build(): Promise<Intelligence> {
  const policy = await PolicyStore.open(namespaced(appStorage(), SPACES.ai), localUserGate);
  const log: HubLogEntry[] = [];
  const state: Intelligence = { hub: undefined as unknown as Hub, policy, log };
  state.hub = new Hub({
    brand: 'forge',
    providers: await providers(),
    policy,
    gate: localUserGate,
    log: (entry) => {
      log.unshift(entry);
      log.length = Math.min(log.length, 50);
      notify();
    },
  });
  policy.subscribe(notify);
  // Branché dans l'Assistant ; un refus est retenu pour être expliqué.
  const inner = hubProvider(state.hub, { projectId: () => activeProject, onResult: (result) => ((state.last = { result }), notify()) });
  const provider: AIProvider = {
    ...inner,
    async complete(request) {
      state.last = undefined;
      try {
        return await inner.complete(request);
      } catch (e) {
        state.last = { refusal: e instanceof HubRefusal ? e.message : `L’IA n’a pas pu répondre (${e instanceof Error ? e.message : String(e)}).` };
        notify();
        throw e;
      }
    },
  };
  forge.ai().setProvider(provider);
  return state;
}

/** Le Hub, construit une seule fois. */
export function loadIntelligence(): Promise<Intelligence> {
  return (loading ??= build().then((s) => ((current = s), notify(), s)));
}

/** À appeler après un changement de fournisseurs (IA distante ajoutée ou retirée). */
export function reloadIntelligence(): Promise<Intelligence> {
  loading = null;
  current = null;
  return loadIntelligence();
}

/** Le projet concerné par les prochaines questions : sa politique et sa sensibilité s'appliquent. */
export function setActiveProject(projectId: string | undefined): void {
  activeProject = projectId;
}

/** Hub (undefined pendant le chargement) ; se redessine à chaque changement (politique, journal). */
export function useIntelligence(): Intelligence | undefined {
  const [, setLoaded] = useState(false);
  useEffect(() => {
    void loadIntelligence().then(() => setLoaded(true));
  }, []);
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => version,
  );
  return current ?? undefined;
}

export const MODE_LABELS = {
  'local-only': 'Local uniquement (rien ne sort de cette machine)',
  auto: 'Automatique (local d’abord, distant si permis)',
  'cloud-only': 'Distant uniquement (sauf données confidentielles)',
} as const;

export const SENSITIVITY_TEXT = {
  public: 'Publiques',
  internal: 'Internes',
  confidential: 'Confidentielles (restent sur votre machine sauf accord)',
  secret: 'Secrètes (jamais envoyées)',
} as const;
