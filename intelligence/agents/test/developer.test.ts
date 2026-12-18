import { describe, expect, it } from 'vitest';
import { describeModel, Hub, PolicyStore, type ProviderAdapter, type ProviderRequest } from '@eco/ai-hub';
import type { ModelInfo } from '@eco/contracts';
import { MemoryStorage, openGate } from '@eco/core';
import { AgentWriteDenied, applyToDraft, developChange, readDeveloperAnswer, toolbox, type AgentDeps } from '../src/index.ts';

function engine(answer: (r: ProviderRequest) => string, location: 'local' | 'cloud' = 'local'): ProviderAdapter & { received: ProviderRequest[] } {
  const p = {
    id: location === 'local' ? 'ollama' : 'openai',
    label: location === 'local' ? 'Ollama' : 'OpenAI',
    location,
    received: [] as ProviderRequest[],
    available: async () => true,
    listModels: async () => [{ ...describeModel(location === 'local' ? 'ollama' : 'openai', 'qwen2.5-coder:7b', location) } as ModelInfo],
    async complete(r: ProviderRequest) {
      p.received.push(r);
      return { text: answer(r) };
    },
  };
  return p;
}

async function hubWith(providers: ProviderAdapter[]) {
  return new Hub({ brand: 'forge', providers, policy: await PolicyStore.open(new MemoryStorage(), openGate), gate: openGate });
}

function draft(files: Record<string, string>, canWrite?: (p: string) => boolean) {
  const tree = { ...files };
  return {
    tree,
    files: () => Object.keys(tree).sort(),
    read: (p: string) => tree[p],
    write: async (p: string, c: string) => void (tree[p] = c),
    ...(canWrite && { canWrite }),
  };
}

const FILES = {
  'src/liste.ts': 'export const items: string[] = [];\n',
  'src/app.ts': 'import { items } from "./liste.ts";\nconsole.log(items);\n',
  'package.json': '{ "name": "luciole" }\n',
};
const answer = (files: { path: string; content: string }[], summary = 'Ajout de la fonction vider.') => JSON.stringify({ summary, files });

async function setup(reply: string, canWrite?: (p: string) => boolean) {
  const e = engine(() => reply);
  const d = draft(FILES, canWrite);
  const deps: AgentDeps = { projectId: 'prj_1', readBlueprint: async () => '{}', hub: await hubWith([e]), draft: d };
  return { e, d, tools: toolbox('developer', deps) };
}

describe('Développeur : propose dans le brouillon, tu décides', () => {
  it('propose une modification des fichiers montrés, par un modèle local ; rien n’est écrit avant ton clic', async () => {
    const after = 'export const items: string[] = [];\nexport const vider = () => items.splice(0);\n';
    const { e, d, tools } = await setup('```json\n' + answer([{ path: 'src/liste.ts', content: after }]) + '\n```');
    const p = await developChange(tools, { goal: 'ajouter une fonction pour vider la liste', paths: ['src/liste.ts'] });
    expect(p.problems).toEqual([]);
    expect(p.files).toEqual([{ path: 'src/liste.ts', before: FILES['src/liste.ts'], after }]);
    expect(d.tree['src/liste.ts']).toBe(FILES['src/liste.ts']);
    // Seuls les fichiers montrés partent vers l'IA (locale ici), avec la consigne du Développeur.
    const sent = e.received[0]!.messages.map((m) => m.content).join('\n');
    expect(sent).toContain('--- src/liste.ts');
    expect(sent).not.toContain('console.log');
    expect(sent).toContain('Développeur');

    expect(await applyToDraft(tools, p)).toEqual(['src/liste.ts']);
    expect(d.tree['src/liste.ts']).toBe(after);
  });

  it('jamais de dépendance, jamais un fichier qui ne lui a pas été montré, jamais vider un fichier', async () => {
    const { d, tools } = await setup(answer([
      { path: 'package.json', content: '{ "name": "luciole", "dependencies": { "x": "1" } }\n' },
      { path: 'src/app.ts', content: 'tout réécrit\n' },
      { path: 'src/liste.ts', content: '' },
    ]));
    const p = await developChange(tools, { goal: 'ajouter une bibliothèque', paths: ['src/liste.ts', 'package.json'] });
    const all = p.problems.join('\n');
    expect(all).toMatch(/package\.json.*dépendances/);
    expect(all).toMatch(/src\/app\.ts.*ne lui a pas été montré/);
    expect(all).toMatch(/src\/liste\.ts.*vidé/);
    await expect(applyToDraft(tools, p)).rejects.toThrow(/problèmes/);
    expect(d.tree).toEqual(FILES);
    // Même en contournant la vérification, la boîte à outils refuse d'écrire.
    await expect(tools.writeDraft({ 'package.json': '{}' })).rejects.toBeInstanceOf(AgentWriteDenied);
    await expect(tools.writeDraft({ '../hors.ts': 'x' })).rejects.toBeInstanceOf(AgentWriteDenied);
  });

  it('aucun secret, JSON lisible, chemins sûrs', async () => {
    const { tools } = await setup(answer([
      { path: 'src/cle.ts', content: 'export const KEY = "sk-proj-abcdefghijklmnopqrstuvwxyz0123456789ABCD";\n' },
      { path: 'src/donnees.json', content: '{ pas du json' },
      { path: '/etc/passwd', content: 'x' },
    ]));
    const p = await developChange(tools, { goal: 'ajouter une configuration', paths: ['src/liste.ts'] });
    const all = p.problems.join('\n');
    expect(all).toMatch(/secret/);
    expect(all).toMatch(/JSON invalide/);
    expect(all).toMatch(/chemin invalide/);
  });

  it('pour Forge : le brouillon décide ce qui est modifiable (Forge Core en lecture seule)', async () => {
    const { tools } = await setup(answer([{ path: 'src/app.ts', content: 'modifié\n' }]), (p) => p !== 'src/app.ts');
    const p = await developChange(tools, { goal: 'modifier le point d’entrée', paths: ['src/app.ts'] });
    expect(p.problems.join('\n')).toMatch(/src\/app\.ts.*lecture seule/);
  });

  it('nouveau fichier : signalé, et accepté', async () => {
    const { tools, d } = await setup(answer([{ path: 'src/vider.ts', content: 'export const vider = () => {};\n' }]));
    const p = await developChange(tools, { goal: 'créer un fichier pour vider', paths: ['src/liste.ts'] });
    expect(p.problems).toEqual([]);
    expect(p.warnings).toContain('Nouveau fichier : src/vider.ts');
    await applyToDraft(tools, p);
    expect(d.tree['src/vider.ts']).toBeDefined();
  });

  it('sans IA, sans fichier, ou avec une réponse illisible : une explication claire', async () => {
    const d = draft(FILES);
    const noAI = toolbox('developer', { projectId: 'prj_1', readBlueprint: async () => '{}', draft: d });
    await expect(developChange(noAI, { goal: 'ajouter un bouton', paths: ['src/liste.ts'] })).rejects.toThrow(/Aucune IA/);
    const { tools } = await setup('Je ne sais pas.');
    await expect(developChange(tools, { goal: 'ajouter un bouton', paths: [] })).rejects.toThrow(/au moins un fichier/);
    await expect(developChange(tools, { goal: 'ajouter un bouton', paths: ['src/absent.ts'] })).rejects.toThrow(/Introuvable/);
    await expect(developChange(tools, { goal: 'ajouter un bouton', paths: ['src/liste.ts'] })).rejects.toThrow(/illisible/);
    expect(() => readDeveloperAnswer('{"files": [{"path": 1}]}')).toThrow(/incomplète/);
  });
});
