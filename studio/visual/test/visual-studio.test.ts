import { describe, expect, it } from 'vitest';
import { checkCode, memoryProbe, validateBlueprint } from '@eco/blueprint';
import { CodeWorkspace } from '@eco/code-studio';
import type { BlueprintV1 } from '@eco/contracts';
import { MemoryStorage, openGate } from '@eco/core';
import { BLUEPRINT_FILE, blueprintChecks, Evolution, MemoryRepository } from '@eco/evolution';
import {
  analyseDraft,
  applyEdit,
  applyToDraft,
  blueprintText,
  blueprintToGraph,
  focusGraph,
  laneAt,
  laneLayer,
  layoutGraph,
  NO_LAYER,
  readDraftBlueprint,
  starterFile,
  undoStep,
  type VisualEdit,
} from '../src/index.ts';

const AUTHOR = 'humain:local';
const NOW = new Date('2026-12-16T10:00:00Z');

const BP: BlueprintV1 = {
  $blueprint: '1.0.0',
  identity: { id: 'prj_1', slug: 'luciole', name: 'Luciole', brand: 'forge', kind: 'game' },
  version: '0.1.0',
  goals: [{ id: 'g.jouer', text: 'Jouer' }],
  features: [{ id: 'f.saut', name: 'Saut', status: 'in-progress', goals: ['g.jouer'] }],
  architecture: {
    style: 'simple',
    layers: [
      { id: 'l.jeu', name: 'Jeu', components: ['c.jeu'] },
      { id: 'l.moteur', name: 'Moteur', components: ['c.rendu'] },
    ],
    components: [
      { id: 'c.jeu', name: 'Jeu', paths: ['src/jeu/**'] },
      { id: 'c.rendu', name: 'Rendu', paths: ['src/rendu.ts'] },
    ],
  },
  modules: [{ id: 'm.forge.render', ref: 'forge.render', version: '^1.0.0' }],
  relations: [
    { from: 'c.jeu', to: 'c.rendu', kind: 'depends-on' },
    { from: 'c.rendu', to: 'm.forge.render', kind: 'uses' },
    { from: 'c.jeu', to: 'f.saut', kind: 'implements' },
  ],
  tests: { strategy: 'unitaires', suites: [{ id: 't.saut', kind: 'unit', paths: ['test/saut.test.ts'], covers: ['f.saut'] }] },
  provenance: { createdBy: AUTHOR, updatedBy: AUTHOR, updatedAt: '2026-12-01T00:00:00.000Z' },
  'x-intake': { garde: 'tout' },
};

const FILES = { 'src/jeu/index.ts': 'export const vitesse = 1;\n', 'src/rendu.ts': 'export {};\n', 'test/saut.test.ts': '// test\n' };

async function setup(bp: BlueprintV1 = BP) {
  const evo = new Evolution({ repo: new MemoryRepository(new MemoryStorage()), gate: openGate, target: 'prj_1', label: 'Luciole', checks: blueprintChecks() });
  await evo.init({ [BLUEPRINT_FILE]: blueprintText(bp), ...FILES }, AUTHOR);
  const ws = await CodeWorkspace.open({ evolution: evo, storage: new MemoryStorage(), now: () => NOW });
  return { evo, ws };
}

const ok = (bp: BlueprintV1, edit: VisualEdit) => {
  const r = applyEdit(bp, edit);
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe('Blueprint → graphe', () => {
  it('composants rangés par couche, modules, éléments cités, relations', () => {
    const g = blueprintToGraph(BP);
    expect(g.layers.map((l) => l.id)).toEqual(['l.jeu', 'l.moteur']);
    expect(g.nodes.map((n) => [n.id, n.kind, n.layer])).toEqual([
      ['c.jeu', 'component', 'l.jeu'],
      ['c.rendu', 'component', 'l.moteur'],
      ['m.forge.render', 'module', null],
      ['f.saut', 'feature', null],
    ]);
    expect(g.nodes.find((n) => n.id === 'f.saut')?.label).toBe('Saut');
    expect(g.edges.map((e) => e.id)).toEqual(['c.jeu→c.rendu:depends-on', 'c.rendu→m.forge.render:uses', 'c.jeu→f.saut:implements']);
  });

  it('vue allégée : seuls les modules reliés à un composant sont dessinés', () => {
    const bp = { ...BP, modules: [...BP.modules!, { id: 'm.forge.audio', ref: 'forge.audio', version: '^1.0.0' }, { id: 'm.forge.data', ref: 'forge.data', version: '^1.0.0' }], relations: [...BP.relations!, { from: 'm.forge.audio', to: 'm.forge.data', kind: 'depends-on' as const }] };
    const g = blueprintToGraph(bp);
    const light = focusGraph(g, { modules: 'linked' });
    expect(light.nodes.filter((n) => n.kind === 'module').map((n) => n.id)).toEqual(['m.forge.render']);
    expect(light.hidden).toBe(2);
    expect(light.edges.map((e) => e.id)).not.toContain('m.forge.audio→m.forge.data:depends-on');
    expect(focusGraph(g, { modules: 'all' }).nodes).toHaveLength(g.nodes.length);
  });

  it('un élément cité mais non déclaré est marqué « manquant »', () => {
    const g = blueprintToGraph({ ...BP, relations: [{ from: 'c.jeu', to: 'c.fantome', kind: 'uses' }] });
    expect(g.nodes.find((n) => n.id === 'c.fantome')).toMatchObject({ missing: true, kind: 'component' });
  });

  it('disposition déterministe : une bande par couche, puis sans couche, modules, autres', () => {
    const l = layoutGraph(blueprintToGraph(BP));
    expect(l.lanes.map((x) => [x.id, x.nodes])).toEqual([
      ['l.jeu', ['c.jeu']],
      ['l.moteur', ['c.rendu']],
      [NO_LAYER, []],
      [':modules', ['m.forge.render']],
      [':autres', ['f.saut']],
    ]);
    expect(layoutGraph(blueprintToGraph(BP))).toEqual(l);
    const moteur = l.lanes[1]!;
    expect(laneLayer(laneAt(l, { x: 10, y: moteur.y + 10 })!)).toBe('l.moteur');
    expect(laneAt(l, { x: 10, y: l.lanes[3]!.y + 10 })).toBeUndefined(); // on ne dépose pas un composant chez les modules
    const many = { ...BP, architecture: { ...BP.architecture!, components: Array.from({ length: 12 }, (_, i) => ({ id: `c.x${i}`, name: `X${i}` })), layers: [] } };
    const wide = layoutGraph(blueprintToGraph(many));
    expect(new Set(Object.entries(wide.positions).filter(([id]) => id.startsWith('c.x')).map(([, p]) => p.y)).size).toBe(3); // 5 par ligne
  });
});

describe('Modifications visuelles → Blueprint', () => {
  it('ajouter un composant : identifiant lisible et unique, couche, chemins', () => {
    const a = ok(BP, { op: 'add-component', name: '  Moteur physique ', layer: 'l.moteur', paths: ['src/physique/**'] });
    expect(a.created).toBe('c.moteur-physique');
    expect(a.blueprint.architecture!.layers[1]!.components).toEqual(['c.rendu', 'c.moteur-physique']);
    const b = ok(a.blueprint, { op: 'add-component', name: 'Moteur physique' });
    expect(b.created).toBe('c.moteur-physique-2');
    expect(ok(BP, { op: 'add-component', name: 'Écran d’accueil' }).created).toBe('c.ecran-d-accueil');
    expect(BP.architecture!.components).toHaveLength(2); // l'original n'est jamais modifié
    expect(validateBlueprint(b.blueprint).ok).toBe(true);
  });

  it('refuse ce qui casserait le Blueprint, avec une explication', () => {
    const refusals: VisualEdit[] = [
      { op: 'add-component', name: '   ' },
      { op: 'add-component', name: 'X', paths: ['../hors-projet/**'] },
      { op: 'add-component', name: 'X', layer: 'l.inconnue' },
      { op: 'connect', from: 'c.jeu', to: 'c.jeu', kind: 'uses' },
      { op: 'connect', from: 'c.jeu', to: 'c.inconnu', kind: 'uses' },
      { op: 'connect', from: 'c.jeu', to: 'c.rendu', kind: 'depends-on' }, // existe déjà
      { op: 'connect', from: 'c.rendu', to: 'c.jeu', kind: 'depends-on' }, // cycle
      { op: 'connect', from: 'c.jeu', to: 'l.moteur', kind: 'uses' },
      { op: 'remove-layer', id: 'l.inconnue' },
      { op: 'move-component', id: 'c.jeu', layer: 'l.jeu' },
      { op: 'disconnect', from: 'c.rendu', to: 'c.jeu', kind: 'uses' },
    ];
    for (const edit of refusals) {
      const r = applyEdit(BP, edit);
      expect(r.ok, JSON.stringify(edit)).toBe(false);
      if (!r.ok) expect(r.error.length).toBeGreaterThan(5);
    }
  });

  it('déplacer, renommer, relier, changer, retirer : toujours valide', () => {
    let bp = BP;
    const steps: VisualEdit[] = [
      { op: 'add-layer', name: 'Données' },
      { op: 'move-component', id: 'c.rendu', layer: 'l.donnees' },
      { op: 'rename-layer', id: 'l.donnees', name: 'Données et rendu' },
      { op: 'update-component', id: 'c.jeu', name: 'Jeu principal', description: 'boucle de jeu' },
      { op: 'connect', from: 'c.rendu', to: 'f.saut', kind: 'implements' },
      { op: 'change-relation', from: 'c.rendu', to: 'm.forge.render', kind: 'uses', newKind: 'depends-on' },
      { op: 'move-component', id: 'c.jeu', layer: null },
      { op: 'remove-layer', id: 'l.jeu' },
    ];
    for (const edit of steps) {
      bp = ok(bp, edit).blueprint;
      expect(validateBlueprint(bp).errors, JSON.stringify(edit)).toEqual([]);
    }
    const g = blueprintToGraph(bp);
    expect(g.layers.map((l) => [l.id, l.name, l.components])).toEqual([
      ['l.moteur', 'Moteur', []],
      ['l.donnees', 'Données et rendu', ['c.rendu']],
    ]);
    expect(g.nodes.find((n) => n.id === 'c.jeu')).toMatchObject({ label: 'Jeu principal', layer: null, description: 'boucle de jeu' });
    expect(g.edges.map((e) => e.id)).toContain('c.rendu→m.forge.render:depends-on');

    const removed = ok(bp, { op: 'remove-component', id: 'c.rendu' });
    expect(removed.summary).toContain('3 relation(s)');
    expect(removed.blueprint.relations).toEqual([{ from: 'c.jeu', to: 'f.saut', kind: 'implements' }]);
    expect(validateBlueprint(removed.blueprint).errors).toEqual([]);
    expect(removed.blueprint['x-intake']).toEqual({ garde: 'tout' }); // les extensions sont conservées
  });

  it('un Blueprint sans architecture en reçoit une au premier composant', () => {
    const bare: BlueprintV1 = { ...BP, architecture: undefined, relations: [] };
    delete (bare as Partial<BlueprintV1>).architecture;
    const r = ok(bare, { op: 'add-component', name: 'Cœur' });
    expect(r.blueprint.architecture).toEqual({ style: 'modulaire', layers: [], components: [{ id: 'c.coeur', name: 'Cœur' }] });
  });
});

describe('Fichiers de départ', () => {
  it('rend un chemin de composant réel, sans jamais sortir du projet', () => {
    expect(starterFile('src/physique/**', 'Physique')?.path).toBe('src/physique/index.ts');
    expect(starterFile('lib/**/*.rs', 'Moteur')?.path).toBe('lib/index.rs');
    expect(starterFile('docs/guide.md', 'Guide')).toEqual({ path: 'docs/guide.md', content: '# Guide\n\nComposant décrit dans le Blueprint (forge.blueprint.json).\n' });
    expect(starterFile('src/ui', 'Interface')?.path).toBe('src/ui/index.ts');
    for (const bad of ['**/*.ts', '../x/**', '.git/**', 'node_modules/a/**', '']) expect(starterFile(bad, 'X'), bad).toBeNull();
  });
});

describe('Aller-retour visuel → Blueprint → code (exigence de la phase 8)', () => {
  it('le brouillon partagé avec le Code Studio reçoit le Blueprint et le fichier de départ ; le validateur confirme', async () => {
    const { ws, evo } = await setup();
    expect(readDraftBlueprint(ws).blueprint?.identity.slug).toBe('luciole');

    // 1. Visuel → Blueprint (+ code) : un nouveau composant, avec son fichier de départ.
    const r = await applyToDraft(ws, { op: 'add-component', name: 'Physique', layer: 'l.moteur', paths: ['src/physique/**'] }, { starter: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.step.starter?.path).toBe('src/physique/index.ts');
    expect(ws.status(BLUEPRINT_FILE)).toBe('modified');
    expect(ws.status('src/physique/index.ts')).toBe('added');
    await applyToDraft(ws, { op: 'connect', from: 'c.jeu', to: 'c.physique', kind: 'depends-on' });

    // 2. Le validateur (3 niveaux) sur tout le brouillon : cohérent.
    const analysis = await analyseDraft(ws.tree());
    expect(analysis.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(analysis.ok).toBe(true);

    // 3. Blueprint → graphe : le dessin relit exactement ce qui a été écrit.
    const g = analysis.graph!;
    expect(g.nodes.find((n) => n.id === 'c.physique')).toMatchObject({ layer: 'l.moteur', paths: ['src/physique/**'] });
    expect(g.edges.map((e) => e.id)).toContain('c.jeu→c.physique:depends-on');
    expect(blueprintToGraph(JSON.parse(ws.read(BLUEPRINT_FILE)!) as BlueprintV1)).toEqual(g);

    // 4. Code → graphe : un changement fait dans l'onglet Code apparaît dans le graphe.
    await ws.write(BLUEPRINT_FILE, ws.read(BLUEPRINT_FILE)!.replace('"Physique"', '"Physique des objets"'));
    expect((await analyseDraft(ws.tree())).graph!.nodes.find((n) => n.id === 'c.physique')?.label).toBe('Physique des objets');

    // 5. Proposer et vérifier dans Evolution : version augmentée automatiquement, contrôles au vert.
    const { report } = await ws.propose('Ajouter la physique', AUTHOR);
    expect(report.ok).toBe(true);
    expect(report.diff.files.map((f) => f.path).sort()).toEqual([BLUEPRINT_FILE, 'src/physique/index.ts']);
    const staged = (await evo.staged()).find((c) => c.title === 'Ajouter la physique');
    expect(staged).toBeDefined();
    const stable = await evo.current();
    expect(stable.tree['src/physique/index.ts']).toBeUndefined(); // rien n'est intégré sans vous
  });

  it('sans fichier de départ, le validateur signale le chemin vide sur le bon composant', async () => {
    const { ws } = await setup();
    await applyToDraft(ws, { op: 'add-component', name: 'Audio', paths: ['src/audio/**'] });
    const a = await analyseDraft(ws.tree());
    expect(a.ok).toBe(false);
    expect(a.issues.find((i) => i.code === 'code.missing')).toMatchObject({ node: 'c.audio', level: 'error' });
    // Une relation vers un élément inconnu (écrite à la main) est rattachée à sa relation.
    const bp = JSON.parse(ws.read(BLUEPRINT_FILE)!) as BlueprintV1;
    bp.relations!.push({ from: 'c.audio', to: 'c.absent', kind: 'uses' });
    await ws.write(BLUEPRINT_FILE, blueprintText(bp));
    expect((await analyseDraft(ws.tree())).issues.find((i) => i.code === 'ref.unknown')).toMatchObject({ edge: 'c.audio→c.absent:uses' });
  });

  it('annuler : le Blueprint et le fichier de départ reviennent ; jamais si le Blueprint a changé depuis', async () => {
    const { ws } = await setup();
    const r = await applyToDraft(ws, { op: 'add-component', name: 'Réseau', paths: ['src/reseau/**'] }, { starter: true });
    if (!r.ok) throw new Error(r.error);
    expect(await undoStep(ws, r.step)).toEqual({ ok: true });
    expect(ws.dirty).toBe(false);

    const again = await applyToDraft(ws, { op: 'add-layer', name: 'Réseau' });
    if (!again.ok) throw new Error(again.error);
    await ws.write(BLUEPRINT_FILE, ws.read(BLUEPRINT_FILE)!.replace('"Réseau"', '"Réseau en ligne"'));
    const refused = await undoStep(ws, again.step);
    expect(refused.ok).toBe(false);
    expect(ws.read(BLUEPRINT_FILE)).toContain('Réseau en ligne');
  });

  it('un Blueprint illisible dans le brouillon bloque les modifications visuelles, sans rien écraser', async () => {
    const { ws } = await setup();
    await ws.write(BLUEPRINT_FILE, '{ "oups": ');
    const r = await applyToDraft(ws, { op: 'add-layer', name: 'X' });
    expect(r.ok).toBe(false);
    expect(ws.read(BLUEPRINT_FILE)).toBe('{ "oups": ');
    expect((await analyseDraft(ws.tree())).error).toMatch(/JSON/);
  });

  it('le Blueprint du dépôt se dessine sans élément manquant', async () => {
    const { readFileSync } = await import('node:fs');
    const repoBp = validateBlueprint(JSON.parse(readFileSync(new URL('../../../forge.blueprint.json', import.meta.url), 'utf8'))).blueprint!;
    const g = blueprintToGraph(repoBp);
    expect(g.nodes.filter((n) => n.missing)).toEqual([]);
    expect(g.nodes.filter((n) => n.kind === 'component').every((n) => n.layer)).toBe(true);
    expect((await checkCode(repoBp, memoryProbe({}))).ok).toBe(false); // sanity : la sonde vide ne valide rien
  });
});
