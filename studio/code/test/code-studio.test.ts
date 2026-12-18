import { describe, expect, it } from 'vitest';
import { Control, LOCAL_USER } from '@eco/control';
import type { BlueprintV1 } from '@eco/contracts';
import { GateRefusedError, MemoryStorage, openGate, type Gate } from '@eco/core';
import { BLUEPRINT_FILE, blueprintChecks, Evolution, MemoryRepository } from '@eco/evolution';
import { CodeWorkspace, fileContext, languageFor, normalizePath, pathProblem, searchFiles, withVersionBump } from '../src/index.ts';

const json = (v: unknown) => `${JSON.stringify(v, null, 2)}\n`;
const AUTHOR = 'humain:local';
const NOW = new Date('2026-12-16T10:00:00Z');

const BP: BlueprintV1 = {
  $blueprint: '1.0.0',
  identity: { id: 'prj_1', slug: 'luciole', name: 'Luciole', brand: 'forge', kind: 'game' },
  version: '0.1.0',
  goals: [{ id: 'g.jouer', text: 'Jouer' }],
  features: [{ id: 'f.saut', name: 'Saut', status: 'in-progress', goals: ['g.jouer'] }],
  architecture: { style: 'simple', layers: [], components: [{ id: 'c.jeu', name: 'Jeu', paths: ['src/**'] }] },
  tests: { strategy: 'unitaires', suites: [{ id: 't.saut', kind: 'unit', paths: ['test/saut.test.ts'], covers: ['f.saut'] }] },
  provenance: { createdBy: AUTHOR, updatedBy: AUTHOR, updatedAt: '2026-12-01T00:00:00.000Z' },
};

async function setup(gate: Gate = openGate) {
  const repo = new MemoryRepository(new MemoryStorage());
  const evo = new Evolution({ repo, gate, target: 'prj_1', label: 'Luciole', checks: blueprintChecks() });
  await evo.init({ [BLUEPRINT_FILE]: json(BP), 'src/jeu.ts': 'export const vitesse = 1;\n', 'test/saut.test.ts': '// test\n' }, AUTHOR);
  const storage = new MemoryStorage();
  const ws = await CodeWorkspace.open({ evolution: evo, storage, now: () => NOW });
  return { evo, ws, storage, repo };
}

describe('Chemins', () => {
  it('relatifs, sans sortie du projet ni dossier réservé', () => {
    expect(normalizePath(' .\\src\\\\jeu.ts/ ')).toBe('src/jeu.ts');
    expect(pathProblem('src/jeu.ts')).toBeNull();
    expect(pathProblem('src/niveau 1 (forêt).json')).toBeNull();
    for (const bad of ['', '/etc/passwd', 'C:/x', '../x', 'a/../../b', '.git/config', 'node_modules/x.js', 'a/<b>.ts']) expect(pathProblem(bad)).not.toBeNull();
    expect(languageFor('src/App.tsx')).toBe('typescript');
    expect(languageFor('notes.txt')).toBe('plaintext');
  });
});

describe('Brouillon', () => {
  it('modifier ne touche jamais la version stable, et le brouillon survit à un rechargement', async () => {
    const { evo, ws, storage } = await setup();
    await ws.write('src/jeu.ts', 'export const vitesse = 2;\n');
    await ws.create('src/niveau.ts', 'export const niveau = 1;\n');
    expect(ws.status('src/jeu.ts')).toBe('modified');
    expect(ws.status('src/niveau.ts')).toBe('added');
    expect((await evo.current()).tree['src/jeu.ts']).toBe('export const vitesse = 1;\n');
    const again = await CodeWorkspace.open({ evolution: evo, storage });
    expect(again.read('src/jeu.ts')).toBe('export const vitesse = 2;\n');
    expect(again.changes().files.map((f) => f.path)).toEqual(['src/jeu.ts', 'src/niveau.ts']);
  });

  it('revenir au contenu d’origine efface le changement ; renommer, supprimer', async () => {
    const { ws } = await setup();
    await ws.write('src/jeu.ts', 'x');
    await ws.write('src/jeu.ts', 'export const vitesse = 1;\n');
    expect(ws.dirty).toBe(false);
    await ws.rename('src/jeu.ts', 'src/moteur.ts');
    expect(ws.files()).toContain('src/moteur.ts');
    expect(ws.status('src/jeu.ts')).toBe('removed');
    await expect(ws.remove(BLUEPRINT_FILE)).rejects.toThrow(/Blueprint/);
    await expect(ws.create('src/moteur.ts')).rejects.toThrow(/existe déjà/);
    await expect(ws.write('../dehors.ts', 'x')).rejects.toThrow(/refusé/);
    await expect(ws.write('gros.txt', 'x'.repeat(1024 * 1024 + 1))).rejects.toThrow(/1 Mo/);
  });

  it('recherche dans tous les fichiers du brouillon', async () => {
    const { ws } = await setup();
    await ws.create('src/niveau.ts', 'const VITESSE_MAX = 3;\n');
    expect(ws.search('vitesse').map((h) => `${h.path}:${h.line}`)).toEqual(['src/jeu.ts:1', 'src/niveau.ts:1']);
    expect(searchFiles({ a: 'Vitesse' }, 'vitesse', { caseSensitive: true })).toEqual([]);
  });
});

describe('Lien avec le Blueprint', () => {
  it('un fichier connaît son composant, ses tests et les fonctionnalités couvertes', () => {
    expect(fileContext(json(BP), 'src/jeu.ts').components).toEqual([{ id: 'c.jeu', name: 'Jeu' }]);
    const t = fileContext(json(BP), 'test/saut.test.ts');
    expect(t.suites).toEqual([{ id: 't.saut', kind: 'unit' }]);
    expect(t.features.map((f) => f.name)).toEqual(['Saut']);
    expect(fileContext('illisible', 'src/jeu.ts').components).toEqual([]);
  });
});

describe('Vérifier et proposer', () => {
  it('la version du projet augmente d’elle-même si vous ne l’avez pas fait', () => {
    const stable = { [BLUEPRINT_FILE]: json(BP), a: '1' };
    const next = withVersionBump(stable, { ...stable, a: '2' }, AUTHOR, NOW);
    expect(JSON.parse(next[BLUEPRINT_FILE]!)).toMatchObject({ version: '0.1.1', provenance: { updatedBy: AUTHOR, updatedAt: NOW.toISOString() } });
    const already = { ...stable, [BLUEPRINT_FILE]: json({ ...BP, version: '0.2.0' }) };
    expect(withVersionBump(stable, already, AUTHOR, NOW)).toBe(already);
    expect(withVersionBump(stable, stable, AUTHOR, NOW)).toBe(stable);
  });

  it('sans augmentation de version quand le projet le demande (projet « Forge » : version gérée par le Core)', async () => {
    const { evo } = await setup();
    const ws = await CodeWorkspace.open({ evolution: evo, storage: new MemoryStorage(), now: () => NOW, versionBump: false });
    await ws.write('src/jeu.ts', 'export const vitesse = 2;\n');
    expect(ws.proposal(AUTHOR)[BLUEPRINT_FILE]).toBe(json(BP));
    const { report } = await ws.propose('Vitesse', AUTHOR);
    expect(report.diff.files.map((f) => f.path)).toEqual(['src/jeu.ts']);
  });

  it('vérification du brouillon : secrets et JSON invalides bloquent, rien n’est enregistré', async () => {
    const { evo, ws } = await setup();
    await ws.write('src/jeu.ts', 'export const vitesse = 2;\n');
    expect((await ws.check(AUTHOR)).ok).toBe(true);
    await ws.create('config.json', '{ pas du json');
    await ws.create('src/api.ts', `const cle = "sk-proj-${'A'.repeat(30)}";\n`);
    const r = await ws.check(AUTHOR);
    expect(r.ok).toBe(false);
    const errors = r.checks.flatMap((c) => c.issues.filter((i) => i.level === 'error').map((i) => i.message)).join('\n');
    expect(errors).toMatch(/config\.json : JSON invalide/);
    expect(errors).toMatch(/src\/api\.ts contient une valeur qui ressemble à un secret/);
    expect(await evo.staged()).toHaveLength(0);
  });

  it('les liens Blueprint ↔ fichiers manquants sont signalés comme conseils', async () => {
    const { ws } = await setup();
    await ws.remove('test/saut.test.ts');
    const r = await ws.check(AUTHOR);
    expect(r.ok).toBe(true);
    expect(r.checks.find((c) => c.name.startsWith('Cohérence'))!.issues[0]!.message).toMatch(/aucun test ne correspond/);
  });

  it('proposer → vérifier → intégrer ; supprimer un fichier demande votre accord, un refus ne change rien', async () => {
    const control = await Control.create({ brand: 'forge', storage: new MemoryStorage() });
    const { evo, ws } = await setup(control.gate(LOCAL_USER));
    await ws.write('src/jeu.ts', 'export const vitesse = 2;\n');
    const first = await ws.propose('Plus rapide', AUTHOR);
    expect(first.report.ok).toBe(true);
    expect(first.report.diff.files.map((f) => f.path).sort()).toEqual([BLUEPRINT_FILE, 'src/jeu.ts']);
    expect(ws.dirty).toBe(false);
    // Modifier un projet : permis à l'utilisateur par la politique, et journalisé.
    await evo.integrate(first.change);
    expect(JSON.parse((await evo.current()).tree[BLUEPRINT_FILE]!).version).toBe('0.1.1');
    expect(control.audit.list().some((e) => e.type === 'allowed' && e.kind === 'project.edit')).toBe(true);

    await ws.refresh();
    await ws.remove('src/jeu.ts');
    const { change, report } = await ws.propose('Retirer le moteur', AUTHOR);
    expect(report.kinds).toContain('fs.delete');
    const pending = async () => {
      for (let i = 0; i < 50 && !control.pending().length; i++) await new Promise((r) => setTimeout(r, 1));
      return control.pending()[0]!.id;
    };
    const refused = evo.integrate(change);
    control.decide(await pending(), LOCAL_USER, 'reject');
    await expect(refused).rejects.toBeInstanceOf(GateRefusedError);
    expect((await evo.current()).tree['src/jeu.ts']).toBe('export const vitesse = 2;\n');
  });

  it('aucun écrasement silencieux : si la version stable change, le conflit est signalé', async () => {
    const { evo, ws, storage } = await setup();
    await ws.write('src/jeu.ts', 'export const vitesse = 2;\n');
    await ws.write('test/saut.test.ts', '// test modifié\n');
    // Quelqu'un intègre une autre modification du même fichier entre-temps.
    const other = await evo.prepare({ title: 'Autre', author: 'agent:architect', changes: { 'src/jeu.ts': 'export const vitesse = 9;\n', [BLUEPRINT_FILE]: json({ ...BP, version: '0.1.1' }) } });
    await evo.integrate(other);
    const reopened = await CodeWorkspace.open({ evolution: evo, storage });
    expect(reopened.conflicts()).toEqual(['src/jeu.ts']);
    expect(reopened.status('test/saut.test.ts')).toBe('modified');
    await expect(reopened.propose('Ma version', AUTHOR)).rejects.toThrow(/a changé/);
    // Vous choisissez : garder votre version, en connaissance de cause.
    await reopened.keepMine('src/jeu.ts');
    const { report } = await reopened.propose('Ma version', AUTHOR);
    expect(report.ok).toBe(true);
    expect(JSON.parse(reopened.stableContent(BLUEPRINT_FILE)!).version).toBe('0.1.1');
  });
});
