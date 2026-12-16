import { describe, expect, it } from 'vitest';
import { DEFAULT_AI_POLICY, type AIPolicy, type ModelInfo } from '@eco/contracts';
import { GateRefusedError, MemoryStorage, type Gate, type GateRequest } from '@eco/core';
import { Control, LOCAL_USER } from '@eco/control';
import {
  classify,
  describeModel,
  Hub,
  HubRefusal,
  hubProvider,
  parameterBillions,
  PolicyStore,
  route,
  type HubLogEntry,
  type ProviderAdapter,
  type ProviderRequest,
  type TaskProfile,
} from '../src/index.ts';

// ---------------------------------------------------------------- Outils de test

const local = (name: string, extra: Partial<ModelInfo> = {}) => ({ ...describeModel('ollama', name, 'local'), ...extra });
const cloud = (name: string, extra: Partial<ModelInfo> = {}) => ({ ...describeModel('cloud', name, 'cloud'), quality: 5, ...extra }) as ModelInfo;

const profile = (extra: Partial<TaskProfile> = {}): TaskProfile => ({
  agent: 'assistant',
  complexity: 'moyenne',
  needs: ['chat'],
  contextTokens: 2000,
  sensitivity: 'internal',
  latency: 'interactive',
  ...extra,
});

const ALL = new Set(['ollama', 'cloud']);
const policy = (extra: Partial<AIPolicy> = {}): AIPolicy => ({ ...DEFAULT_AI_POLICY, ...extra });

/** Moteur simulé : enregistre tout ce qu'il reçoit. */
function fakeProvider(id: string, location: 'local' | 'cloud', models: string[], behaviour: (r: ProviderRequest) => string | Error = () => 'réponse'): ProviderAdapter & { received: ProviderRequest[]; up: boolean } {
  const p = {
    id,
    label: id,
    location,
    received: [] as ProviderRequest[],
    up: true,
    available: async () => p.up,
    listModels: async () => models.map((m) => ({ ...describeModel(id, m, location), quality: location === 'cloud' ? 5 : 3 }) as ModelInfo),
    async complete(r: ProviderRequest) {
      p.received.push(r);
      const out = behaviour(r);
      if (out instanceof Error) throw out;
      return { text: out, inputTokens: 10, outputTokens: 5 };
    },
  };
  return p;
}

/** Porte scriptée : répond oui/non et retient les demandes. */
function scriptedGate(answers: boolean[]): Gate & { asked: GateRequest[] } {
  const asked: GateRequest[] = [];
  return {
    asked,
    async authorize(r) {
      asked.push(r);
      if (!answers.shift()) throw new GateRefusedError('refusé', r, 'rejected');
      return 'jeton-unique';
    },
  };
}

async function makeHub(providers: ProviderAdapter[], gate: Gate = scriptedGate([]), patch: Partial<AIPolicy> = {}) {
  const store = await PolicyStore.open(new MemoryStorage(), { authorize: async () => {} });
  if (Object.keys(patch).length) await store.set(patch);
  const logs: HubLogEntry[] = [];
  const hub = new Hub({ brand: 'forge', providers, policy: store, gate, log: (e) => logs.push(e) });
  return { hub, logs, store };
}

// ---------------------------------------------------------------- Classification

describe('Classification de la sensibilité', () => {
  it('un secret l’emporte sur tout', () => {
    const c = classify([{ text: 'Voici ma clé AIza' + 'x'.repeat(35), label: 'question' }]);
    expect(c.level).toBe('secret');
    expect(c.reasons).toEqual(['secret détecté (question)']);
  });

  it('les données personnelles sont confidentielles', () => {
    for (const text of ['écris à marie.dupont@example.fr', 'appelle le 06 12 34 56 78', 'IBAN FR76 3000 6000 0112 3456 7890 189', 'carte 4111 1111 1111 1111']) {
      expect(classify([{ text }]).level, text).toBe('confidential');
    }
  });

  it('niveau déclaré par défaut et maximum des morceaux', () => {
    expect(classify([{ text: 'Bonjour' }]).level).toBe('internal');
    expect(classify([{ text: 'Bonjour' }], 'public').level).toBe('public');
    expect(classify([{ text: 'a', sensitivity: 'public' }, { text: 'b', sensitivity: 'confidential', label: 'Blueprint' }]).level).toBe('confidential');
  });

  it('le niveau du projet est un minimum : une donnée « interne » d’un projet confidentiel est confidentielle', () => {
    const parts = [
      { text: 'Résume ce projet', sensitivity: 'public' as const, label: 'consigne' },
      { text: '{"name":"Dossier"}', sensitivity: 'internal' as const, label: 'Blueprint du projet' },
    ];
    const c = classify(parts, 'confidential');
    expect(c.level).toBe('confidential');
    expect(c.reasons).toEqual(['données confidentielles du projet (Blueprint du projet)']);
    // Seule une consigne générique (publique) reste publique.
    expect(classify([parts[0]!], 'confidential').level).toBe('public');
    // Un projet public ne baisse pas une donnée marquée interne.
    expect(classify([parts[1]!], 'public').level).toBe('internal');
  });

  it('une version ou une date ne sont pas des données personnelles', () => {
    expect(classify([{ text: 'Passer de 1.2.0 à 1.10.3 le 2026-12-15, 17 modules, 34 tests' }]).level).toBe('internal');
  });
});

describe('Registre des modèles', () => {
  it('estime taille, qualité, capacités et préversions', () => {
    expect(parameterBillions('qwen2.5:0.5b')).toBe(0.5);
    expect(parameterBillions('llama3.2:3b')).toBe(3);
    expect(parameterBillions('x', '494.03M')).toBeCloseTo(0.494);
    const coder = describeModel('ollama', 'qwen2.5-coder:7b', 'local');
    expect(coder.capabilities).toContain('code');
    expect(coder.quality).toBe(3);
    expect(coder.requirements?.memoryGb).toBeGreaterThan(4);
    expect(describeModel('cloud', 'gemini-3-flash-preview', 'cloud').stability).toBe('preview');
    expect(describeModel('ollama', 'nomic-embed-text', 'local').capabilities).toEqual(['embeddings']);
  });
});

// ---------------------------------------------------------------- Routage : sécurité

describe('Routage — règles de confidentialité (jamais contournées)', () => {
  const models = [local('qwen2.5:0.5b'), cloud('grand-modele')];

  it('un secret ne part vers aucun moteur, quel que soit le mode', () => {
    for (const mode of ['local-only', 'auto', 'cloud-only'] as const) {
      const d = route({ profile: profile({ sensitivity: 'secret' }), policy: policy({ mode, allowCloudFor: ['public', 'internal', 'confidential'] }), models, available: ALL, cloudApproved: true });
      expect(d.model).toBeNull();
      expect(d.candidates).toEqual([]);
      expect(d.blocked).toBe('secret');
      expect(d.requiresApproval).toBeUndefined();
    }
  });

  it('une tâche confidentielle reste locale, même si le distant est meilleur', () => {
    const d = route({ profile: profile({ sensitivity: 'confidential', complexity: 'complexe' }), policy: policy(), models, available: ALL });
    expect(d.model?.location).toBe('local');
    expect(d.candidates.every((m) => m.location === 'local')).toBe(true);
    expect(d.rejected).toContainEqual({ model: 'cloud:grand-modele', because: expect.stringContaining('confidentielles') });
  });

  it('confidentielle sans IA locale : rien n’est choisi, une approbation est requise', () => {
    const d = route({ profile: profile({ sensitivity: 'confidential' }), policy: policy(), models: [cloud('grand-modele')], available: ALL });
    expect(d.model).toBeNull();
    expect(d.requiresApproval?.kind).toBe('ai.cloud.sensitive');
  });

  it('en mode « distant uniquement », la confidentialité s’applique quand même', () => {
    const d = route({ profile: profile({ sensitivity: 'confidential' }), policy: policy({ mode: 'cloud-only' }), models, available: ALL });
    expect(d.model).toBeNull();
    expect(d.requiresApproval).toBeDefined();
  });

  it('en mode « local uniquement », aucune demande d’envoi n’est même proposée', () => {
    const d = route({ profile: profile({ sensitivity: 'confidential' }), policy: policy({ mode: 'local-only' }), models: [cloud('grand-modele')], available: ALL });
    expect(d.model).toBeNull();
    expect(d.requiresApproval).toBeUndefined();
  });

  it('avec une approbation explicite, le distant devient possible pour du confidentiel (jamais pour un secret)', () => {
    const d = route({ profile: profile({ sensitivity: 'confidential' }), policy: policy(), models: [cloud('grand-modele')], available: ALL, cloudApproved: true });
    expect(d.model?.id).toBe('cloud:grand-modele');
    expect(d.reason).toContain('approuvé');
  });

  it('préversions désactivées par défaut', () => {
    const d = route({ profile: profile({ sensitivity: 'public' }), policy: policy({ mode: 'cloud-only' }), models: [cloud('gemini-3-flash-preview')], available: ALL });
    expect(d.model).toBeNull();
    expect(d.reason).toContain('préversion');
    expect(route({ profile: profile({ sensitivity: 'public' }), policy: policy({ mode: 'cloud-only', allowPreview: true }), models: [cloud('gemini-3-flash-preview')], available: ALL }).model).not.toBeNull();
  });
});

describe('Routage — choix du moteur', () => {
  it('local d’abord en mode automatique', () => {
    const d = route({ profile: profile(), policy: policy(), models: [cloud('grand-modele'), local('llama3.1:8b')], available: ALL });
    expect(d.model?.id).toBe('ollama:llama3.1:8b');
    expect(d.candidates.map((m) => m.id)).toEqual(['ollama:llama3.1:8b', 'cloud:grand-modele']);
    expect(d.reason).toContain('IA locale privilégiée');
  });

  it('élimine moteurs indisponibles, capacités manquantes, contexte trop petit, mémoire et coût', () => {
    const models = [
      local('llama3.1:8b'),
      local('qwen2.5-coder:7b'),
      local('petit:1b', { contextTokens: 512 }),
      local('enorme:70b'),
      cloud('cher', { costPerMTokens: { input: 100, output: 100 } }),
    ];
    const d = route({ profile: profile({ needs: ['chat', 'code'] }), policy: policy({ maxCostPerTaskUsd: 0.01 }), models, available: new Set(['ollama', 'cloud']), memoryGb: 16 });
    const why = Object.fromEntries(d.rejected.map((r) => [r.model, r.because]));
    expect(d.model?.id).toBe('ollama:qwen2.5-coder:7b');
    expect(why['ollama:llama3.1:8b']).toBe('capacité manquante : code');
    expect(why['ollama:enorme:70b']).toMatch(/capacité|mémoire/);
    expect(why['cloud:cher']).toMatch(/capacité|coût/);
    const down = route({ profile: profile(), policy: policy(), models: [local('llama3.1:8b')], available: new Set() });
    expect(down.model).toBeNull();
    expect(down.reason).toContain('moteur indisponible');
  });

  it('modèle préféré pour un rôle', () => {
    const d = route({ profile: profile({ agent: 'architect' }), policy: policy({ preferredModels: { architect: 'ollama:mistral:7b' } }), models: [local('llama3.1:8b'), local('mistral:7b')], available: ALL });
    expect(d.model?.id).toBe('ollama:mistral:7b');
  });
});

// ---------------------------------------------------------------- Hub

describe('Hub', () => {
  it('fonctionne hors ligne avec une IA locale ; le journal ne contient jamais le contenu', async () => {
    const ollama = fakeProvider('ollama', 'local', ['qwen2.5:0.5b'], () => 'Bonjour !');
    const { hub, logs } = await makeHub([ollama]);
    const r = await hub.run({ agent: 'assistant', system: 'Sois bref', parts: [{ text: 'Question très privée sur Luciole' }] });
    expect(r.text).toBe('Bonjour !');
    expect(r.model.location).toBe('local');
    expect(ollama.received[0]?.messages).toEqual([
      { role: 'system', content: 'Sois bref' },
      { role: 'user', content: 'Question très privée sur Luciole' },
    ]);
    expect(logs[0]).toMatchObject({ outcome: 'ok', model: 'ollama:qwen2.5:0.5b', location: 'local', sensitivity: 'internal', inputTokens: 10 });
    expect(JSON.stringify(logs)).not.toContain('Luciole');
  });

  it('un secret n’est jamais envoyé, à aucun moteur', async () => {
    const ollama = fakeProvider('ollama', 'local', ['qwen2.5:0.5b']);
    const remote = fakeProvider('cloud', 'cloud', ['grand-modele']);
    const { hub, logs } = await makeHub([ollama, remote]);
    const err = await hub.run({ agent: 'assistant', parts: [{ text: 'mot de passe = hunter2hunter2' }] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HubRefusal);
    expect((err as HubRefusal).code).toBe('secret');
    expect(ollama.received).toEqual([]);
    expect(remote.received).toEqual([]);
    expect(JSON.stringify(logs)).not.toContain('hunter2');
  });

  it('confidentiel sans IA locale : l’envoi attend votre approbation ; refusé, rien ne part', async () => {
    const remote = fakeProvider('cloud', 'cloud', ['grand-modele']);
    const gate = scriptedGate([false, true]);
    const { hub } = await makeHub([remote], gate);
    const request = { agent: 'analyst' as const, parts: [{ text: 'Client : jean@example.com' }], projectId: 'prj_1' };

    await expect(hub.run(request)).rejects.toMatchObject({ code: 'rejected' });
    expect(remote.received).toEqual([]);
    expect(gate.asked[0]).toMatchObject({ kind: 'ai.cloud.sensitive', target: 'prj_1' });
    expect(JSON.stringify(gate.asked[0])).not.toContain('jean@example.com');

    const r = await hub.run(request);
    expect(r.model.location).toBe('cloud');
    // Le jeton à usage unique accompagne l'envoi : le backend le consomme et revérifie.
    expect(remote.received[0]).toMatchObject({ grant: 'jeton-unique', sensitivity: 'confidential' });
  });

  it('avec la vraie Forge Control : « ai.cloud.sensitive » est toujours demandé, et un agent IA ne peut pas l’approuver', async () => {
    const control = await Control.create({ brand: 'forge', storage: new MemoryStorage() });
    const agent = { kind: 'agent' as const, role: 'analyst' as const, sessionId: 's1' };
    const remote = fakeProvider('cloud', 'cloud', ['grand-modele']);
    const { hub } = await makeHub([remote], control.gate(agent));
    const pending = hub.run({ agent: 'analyst', parts: [{ text: 'IBAN FR76 3000 6000 0112 3456 7890 189' }] });
    await new Promise((r) => setTimeout(r, 0));
    const req = control.pending()[0]!;
    expect(req.kind).toBe('ai.cloud.sensitive');
    expect(() => control.decide(req.id, agent, 'approve')).toThrow();
    control.decide(req.id, LOCAL_USER, 'reject');
    await expect(pending).rejects.toBeInstanceOf(HubRefusal);
    expect(remote.received).toEqual([]);
    expect(control.audit.verify().ok).toBe(true);
  });

  it('repli uniquement vers des moteurs permis', async () => {
    const broken = fakeProvider('ollama', 'local', ['qwen2.5:0.5b'], () => new Error('panne'));
    const remote = fakeProvider('cloud', 'cloud', ['grand-modele']);
    const { hub, logs } = await makeHub([broken, remote]);
    // Interne : le distant est permis → repli possible.
    const r = await hub.run({ agent: 'assistant', parts: [{ text: 'idée de jeu' }] });
    expect(r.model.id).toBe('cloud:grand-modele');
    expect(r.decision.reason).toContain('repli');
    expect(logs.at(-1)?.fallbackFrom).toEqual(['ollama:qwen2.5:0.5b']);
    // Confidentiel : le distant n'est pas permis → pas de repli vers lui.
    remote.received.length = 0;
    await expect(hub.run({ agent: 'assistant', parts: [{ text: 'tel 06 12 34 56 78' }] })).rejects.toMatchObject({ code: 'failed' });
    expect(remote.received).toEqual([]);
  });

  it('cache pour les données internes seulement, cloisonné par marque', async () => {
    let n = 0;
    const ollama = fakeProvider('ollama', 'local', ['qwen2.5:0.5b'], () => `réponse ${++n}`);
    const { hub } = await makeHub([ollama]);
    const q = { agent: 'assistant' as const, parts: [{ text: 'Quel moteur pour un jeu 2D ?' }] };
    expect((await hub.run(q)).text).toBe('réponse 1');
    expect((await hub.run(q)).cached).toBe(true);
    const c = { agent: 'assistant' as const, parts: [{ text: 'écrire à a@b.fr' }] };
    await hub.run(c);
    expect((await hub.run(c)).cached).toBe(false);
  });

  it('se branche comme dernier niveau de la chaîne du cœur (sensibilité transmise)', async () => {
    const ollama = fakeProvider('ollama', 'local', ['qwen2.5:0.5b'], () => 'ok');
    const remote = fakeProvider('cloud', 'cloud', ['grand-modele']);
    ollama.up = false;
    const { hub } = await makeHub([ollama, remote]);
    const provider = hubProvider(hub, { agent: 'assistant' });
    expect(await provider.complete({ prompt: 'idée', sensitivity: 'public' })).toBe('réponse');
    await expect(provider.complete({ prompt: 'idée', sensitivity: 'confidential' })).rejects.toBeInstanceOf(HubRefusal);
  });
});

describe('Politique', () => {
  it('élargir l’accès au distant passe par Forge Control ; restreindre, non', async () => {
    const gate = scriptedGate([false, true]);
    const store = await PolicyStore.open(new MemoryStorage(), gate);
    await store.set({ mode: 'local-only' });
    expect(gate.asked).toEqual([]);
    await expect(store.set({ mode: 'auto' })).rejects.toBeInstanceOf(GateRefusedError);
    expect(store.get().mode).toBe('local-only');
    await store.set({ mode: 'auto' });
    expect(store.get().mode).toBe('auto');
    expect(gate.asked[0]?.kind).toBe('ai.cloud.sensitive');
  });

  it('par projet ; « secret » jamais permis ; déclasser un projet confidentiel est demandé', async () => {
    const gate = scriptedGate([true]);
    const store = await PolicyStore.open(new MemoryStorage(), gate);
    await store.set({ dataSensitivity: 'confidential' }, 'prj_1');
    expect(store.get('prj_1').dataSensitivity).toBe('confidential');
    expect(store.get().dataSensitivity).toBeUndefined();
    await expect(store.set({ allowCloudFor: ['public', 'secret'] })).rejects.toThrow();
    await store.set({ dataSensitivity: 'internal' }, 'prj_1');
    expect(gate.asked.map((r) => r.reason)).toEqual([expect.stringContaining('données du projet')]);
  });

  it('une politique trafiquée est remplacée par la politique par défaut', async () => {
    const storage = new MemoryStorage();
    await storage.set('ai.policy', JSON.stringify({ v: 1, d: { brand: { mode: 'cloud-only', allowCloudFor: ['secret'], allowPreview: true }, projects: {} } }));
    const store = await PolicyStore.open(storage, scriptedGate([]));
    expect(store.get()).toEqual(DEFAULT_AI_POLICY);
  });
});
