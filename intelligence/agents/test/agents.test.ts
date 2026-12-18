import { describe, expect, it } from 'vitest';
import { describeModel, Hub, PolicyStore, type HubRequest, type ProviderAdapter, type ProviderRequest } from '@eco/ai-hub';
import { Control, LOCAL_USER } from '@eco/control';
import type { BlueprintV1, ModelInfo } from '@eco/contracts';
import { GateRefusedError, MemoryStorage, openGate } from '@eco/core';
import { BLUEPRINT_FILE, blueprintChecks, Evolution, MemoryRepository } from '@eco/evolution';
import {
  AGENTS,
  AgentToolDenied,
  analyzeBlueprint,
  applyPlan,
  designFromGoal,
  proposeFix,
  readPlan,
  runAnalyst,
  slugify,
  suggestFixes,
  toolbox,
  type AgentDeps,
} from '../src/index.ts';

const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;

const BASE: BlueprintV1 = {
  $blueprint: '1.0.0',
  identity: { id: 'prj_1', slug: 'luciole', name: 'Luciole', brand: 'forge', kind: 'app' },
  version: '0.1.0',
  goals: [{ id: 'g.partager', text: 'Partager des recettes' }],
  features: [
    { id: 'f.liste', name: 'Liste des recettes', status: 'done', goals: ['g.partager'] },
    { id: 'f.recherche', name: 'Recherche', status: 'planned' },
  ],
  provenance: { createdBy: 'humain:local', updatedBy: 'humain:local', updatedAt: '2026-12-01T00:00:00.000Z' },
};

async function project(bp: unknown = BASE) {
  const evo = new Evolution({ repo: new MemoryRepository(new MemoryStorage()), gate: openGate, target: 'prj_1', label: 'Luciole', checks: blueprintChecks() });
  await evo.init({ [BLUEPRINT_FILE]: json(bp) }, 'humain:local');
  const stable = async () => (await evo.current()).tree[BLUEPRINT_FILE] ?? '';
  return { evo, stable };
}

function fakeEngine(answer: (r: ProviderRequest) => string): ProviderAdapter & { received: ProviderRequest[] } {
  const p = {
    id: 'ollama',
    label: 'Ollama',
    location: 'local' as const,
    received: [] as ProviderRequest[],
    available: async () => true,
    listModels: async () => [{ ...describeModel('ollama', 'qwen2.5:7b', 'local') } as ModelInfo],
    async complete(r: ProviderRequest) {
      p.received.push(r);
      return { text: answer(r) };
    },
  };
  return p;
}

async function hubWith(providers: ProviderAdapter[]) {
  const policy = await PolicyStore.open(new MemoryStorage(), openGate);
  return new Hub({ brand: 'forge', providers, policy, gate: openGate });
}

async function deps(extra: Partial<AgentDeps> = {}): Promise<AgentDeps & { stable: () => Promise<string> }> {
  const { evo, stable } = await project();
  return { projectId: 'prj_1', readBlueprint: stable, evolution: evo, stable, ...extra };
}

describe('Rôles et outils', () => {
  it('six rôles déclarés ; l’Analyste, l’Architecte et le Développeur sont actifs', () => {
    expect(Object.keys(AGENTS)).toHaveLength(6);
    expect(Object.values(AGENTS).filter((a) => a.status === 'active').map((a) => a.role).sort()).toEqual(['analyst', 'architect', 'developer']);
    // Le Développeur ne peut jamais demander d'installer une dépendance, ni préparer seul une proposition.
    expect(AGENTS.developer.maxPermissions).toEqual(['project.edit']);
    expect(AGENTS.developer.tools).not.toContain('evolution.prepare');
    expect(AGENTS.analyst.maxPermissions).toEqual([]);
    expect(AGENTS.analyst.tools).not.toContain('evolution.prepare');
  });

  it('un agent ne reçoit que les outils de son rôle, et aucun ne peut intégrer', async () => {
    const d = await deps();
    const analyst = toolbox('analyst', d);
    await expect(analyst.proposeBlueprint('x', '{}')).rejects.toBeInstanceOf(AgentToolDenied);
    await expect(toolbox('tester', d).readBlueprint()).rejects.toBeInstanceOf(AgentToolDenied);
    expect(() => toolbox('architect', d).readFiles(['a.ts'])).toThrow(AgentToolDenied);
    await expect(toolbox('architect', d).writeDraft({ 'a.ts': 'x' })).rejects.toBeInstanceOf(AgentToolDenied);
    expect('integrate' in toolbox('architect', d)).toBe(false);
  });

  it('l’identité de l’agent et le projet sont imposés à chaque question', async () => {
    const seen: HubRequest[] = [];
    const d = await deps({ hub: { run: async (r) => (seen.push(r), { text: 'ok' } as never) } });
    await toolbox('analyst', d).ask({ parts: [{ text: 'bonjour' }], ...({ agent: 'architect', projectId: 'autre' } as object) });
    expect(seen[0]).toMatchObject({ agent: 'analyst', projectId: 'prj_1' });
    expect(seen[0]!.system).toContain('Analyste');
  });
});

describe('Analyste (lecture seule)', () => {
  it('constats déterministes : fonctionnalité terminée sans test, pas de suite', () => {
    const r = analyzeBlueprint(json(BASE));
    expect(r.ok).toBe(true);
    expect(r.counts).toMatchObject({ goals: 1, features: 2, done: 1, suites: 0 });
    expect(r.findings.some((f) => f.level === 'risk' && f.text.includes('Aucune suite'))).toBe(true);
    expect(analyzeBlueprint('pas du json').ok).toBe(false);
  });

  it('résumé par un modèle local, sans rien modifier', async () => {
    const engine = fakeEngine(() => 'Un projet de recettes, à tester davantage.');
    const d = await deps({ hub: await hubWith([engine]) });
    const before = await d.stable();
    const r = await runAnalyst(toolbox('analyst', d), { summarize: true });
    expect(r.summary).toMatchObject({ text: 'Un projet de recettes, à tester davantage.', location: 'local' });
    expect(await d.stable()).toBe(before);
    expect(engine.received[0]!.messages.map((m) => m.content).join('\n')).toContain('Luciole');
  });

  it('sans modèle disponible : le rapport reste utile, avec une explication', async () => {
    const d = await deps({ hub: await hubWith([]) });
    const r = await runAnalyst(toolbox('analyst', d), { summarize: true });
    expect(r.summary).toBeUndefined();
    expect(r.summaryNote).toBeTruthy();
    expect(r.findings.length).toBeGreaterThan(0);
  });
});

describe('Architecte (propose, n’intègre jamais)', () => {
  it('améliorations sans IA : préparées à part, vérifiées, la version stable ne bouge pas', async () => {
    const d = await deps();
    expect(suggestFixes(await d.stable()).map((f) => f.id)).toEqual(['tests.manual']);
    const before = await d.stable();
    const { change, report } = await proposeFix(toolbox('architect', d), 'tests.manual', new Date('2026-12-15T10:00:00Z'));
    expect(change.author).toBe('agent:architect');
    expect(report.ok).toBe(true);
    expect(await d.stable()).toBe(before);
    expect(JSON.parse(before).version).toBe('0.1.0');
  });

  it('références cassées retirées sans supprimer d’élément', () => {
    const broken = { ...BASE, features: [{ ...BASE.features![0]!, goals: ['g.partager', 'g.inconnu'] }, BASE.features![1]!] };
    const fix = suggestFixes(json(broken)).find((f) => f.id === 'refs.dangling')!;
    const next = fix.apply(broken as BlueprintV1);
    expect(next.features![0]!.goals).toEqual(['g.partager']);
    expect(next.features).toHaveLength(2);
  });

  it('avec un objectif : l’IA propose, Forge vérifie, et tu décides', async () => {
    const engine = fakeEngine(
      () => 'Voici :\n```json\n{"title":"Favoris","explanation":"Pour retrouver ses recettes.","features":[{"name":"Favoris","description":"Marquer une recette"},{"name":"Liste des recettes"}],"extra":1}\n```',
    );
    const d = await deps({ hub: await hubWith([engine]) });
    const before = await d.stable();
    const r = await designFromGoal(toolbox('architect', d), 'Retrouver vite ses recettes préférées', { now: new Date('2026-12-15T10:00:00Z') });
    expect(r.report.ok).toBe(true);
    expect(r.change.author).toBe('agent:architect');
    expect(await d.stable()).toBe(before);
    const staged = await (d.evolution as Evolution).staged();
    expect(staged).toHaveLength(1);
    expect(engine.received[0]!.json).toBe(true);
  });

  it('applyPlan : uniquement des ajouts, au statut « idée », identifiants calculés par Forge', () => {
    const next = applyPlan(BASE, 'Retrouver vite ses recettes', { title: 't', explanation: 'e', features: [{ name: 'Écran « Favoris »' }, { name: 'Liste des recettes' }] });
    expect(next.goals).toHaveLength(2);
    expect(next.features).toHaveLength(3);
    expect(next.features![2]).toMatchObject({ id: 'f.ecran-favoris', status: 'idea', goals: [next.goals[1]!.id] });
    expect(slugify('Écran d’accueil !')).toBe('ecran-d-accueil');
  });

  it('réponse de l’IA refusée : format inattendu ou valeur secrète', () => {
    expect(() => readPlan('je ne sais pas')).toThrow();
    expect(() => readPlan('{"title":"x"}')).toThrow();
    // Format approximatif d'un petit modèle : remis en forme, puis validé.
    expect(readPlan('{"features":["Favoris",{"title":"Partage"}]}', 'Mon objectif')).toEqual({
      title: 'Mon objectif',
      explanation: '',
      features: [{ name: 'Favoris' }, { name: 'Partage' }],
    });
    expect(() =>
      readPlan(JSON.stringify({ title: 'Connexion', explanation: 'utiliser sk-proj-ABCDEFGHIJKLMNOPQRSTUV123456', features: [{ name: 'API' }] })),
    ).toThrow(/secret/);
  });

  it('l’intégration d’une proposition d’agent passe par toi (Control)', async () => {
    const control = await Control.create({ brand: 'forge', storage: new MemoryStorage() });
    const repo = new MemoryRepository(new MemoryStorage());
    const evo = new Evolution({ repo, gate: openGate, target: 'prj_1', checks: blueprintChecks() });
    await evo.init({ [BLUEPRINT_FILE]: json(BASE) }, 'humain:local');
    const d: AgentDeps = { projectId: 'prj_1', readBlueprint: async () => (await evo.current()).tree[BLUEPRINT_FILE]!, evolution: evo };
    const { change } = await proposeFix(toolbox('architect', d), 'tests.manual');
    // L'agent ne peut pas intégrer lui-même : sa porte demande à un humain, et le refus ne change rien.
    const agentEvo = new Evolution({ repo, gate: control.gate({ kind: 'agent', role: 'architect', sessionId: 's1' }), target: 'prj_1', checks: blueprintChecks() });
    const pending = agentEvo.integrate(change);
    await new Promise((r) => setTimeout(r, 0));
    const request = control.pending()[0]!;
    expect(request.actor).toMatchObject({ kind: 'agent', role: 'architect' });
    control.decide(request.id, LOCAL_USER, 'reject');
    await expect(pending).rejects.toBeInstanceOf(GateRefusedError);
  });
});

// Avec un vrai Ollama (OLLAMA_TEST_URL=http://127.0.0.1:11434) : de bout en bout, sans simulation.
describe.skipIf(!process.env.OLLAMA_TEST_URL)('Avec un vrai modèle local', () => {
  it('l’Analyste résume et l’Architecte propose (ou explique pourquoi il ne peut pas)', async () => {
    const { ollama } = await import('@eco/ai-providers');
    const hub = await hubWith([ollama({ baseUrl: process.env.OLLAMA_TEST_URL! })]);
    const d = await deps({ hub });
    const analysis = await runAnalyst(toolbox('analyst', d), { summarize: true });
    expect(analysis.summary?.location).toBe('local');
    expect(analysis.summary?.text.length).toBeGreaterThan(10);
    try {
      const r = await designFromGoal(toolbox('architect', d), 'Retrouver vite ses recettes préférées');
      expect(r.change.author).toBe('agent:architect');
      console.info(`Architecte (${analysis.summary?.model}) : ${r.plan.title} → ${r.plan.features.map((f) => f.name).join(', ')}`);
    } catch (e) {
      // Un très petit modèle peut répondre hors format : c'est alors refusé proprement, rien n'est préparé.
      expect(String(e)).toMatch(/IA|Proposition/);
      expect(await (d.evolution as Evolution).staged()).toHaveLength(0);
      console.info(`Architecte : réponse écartée (${(e as Error).message})`);
    }
  }, 120_000);
});
