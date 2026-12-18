import { describe, expect, it } from 'vitest';
import { AUTO_DONE, checkId, doneFor, progressOf, resetProgressCache, setDone, stepId } from '../src/views/project/progress.ts';
import { DEFAULT_SECTION, isBeyond, LEGACY_SECTIONS, locate, sectionsFor, SPACES, spacesFor } from '../src/views/project/spaces.ts';

describe('espaces du projet (phase 13c)', () => {
  it('chaque section est dans exactement un espace', () => {
    const ids = SPACES.flatMap((s) => s.sections.map((x) => x.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(SPACES.map((s) => s.label)).toEqual(['Créer', 'Tester', 'Publier', 'Avancé']);
  });

  it('aucune des 17 sections d’avant n’est supprimée : chaque ancienne adresse mène à sa section', () => {
    expect(LEGACY_SECTIONS).toHaveLength(17);
    for (const id of LEGACY_SECTIONS) expect(locate(id).section.id).toBe(id);
  });

  it('une adresse sans section ou inconnue mène aux étapes', () => {
    expect(locate(undefined).section.id).toBe(DEFAULT_SECTION);
    expect(locate('nimporte-quoi').section.id).toBe(DEFAULT_SECTION);
    expect(locate(undefined).space.id).toBe('creer');
  });

  it('le mode Débutant montre trois espaces et seulement l’essentiel de chacun', () => {
    const spaces = spacesFor('beginner');
    expect(spaces.map((s) => s.id)).toEqual(['creer', 'tester', 'publier']);
    for (const s of spaces) expect(sectionsFor(s, 'beginner')).toHaveLength(1);
    expect(spaces.map((s) => sectionsFor(s, 'beginner')[0]!.id)).toEqual(['etapes', 'tests', 'diffuser']);
  });

  it('le mode Expert montre tout', () => {
    expect(spacesFor('expert')).toHaveLength(4);
    const shown = spacesFor('expert').flatMap((s) => sectionsFor(s, 'expert').map((x) => x.id));
    for (const id of LEGACY_SECTIONS) expect(shown).toContain(id);
    for (const id of shown) expect(isBeyond(id, 'expert')).toBe(false);
  });

  it('une section Expert ouverte en mode Débutant est signalée, jamais bloquée', () => {
    expect(isBeyond('blueprint', 'beginner')).toBe(true);
    expect(isBeyond('code', 'beginner')).toBe(true);
    expect(isBeyond('etapes', 'beginner')).toBe(false);
    expect(locate('blueprint').section.id).toBe('blueprint');
  });
});

const PLAN = [
  { id: 'prepare', title: 'Préparation', tasks: [{ title: 'Répondre au questionnaire' }, { title: 'Valider le plan et la vision', tool: 'Forge AI' }] },
  { id: 'data', title: 'Données', tasks: [] },
  { id: 'create', title: 'Création', tasks: [{ title: 'Dessiner les écrans', tool: 'Constructeur' }] },
];
const GROUPS = [{ name: 'Fonctionnel', checks: ['Ça démarre', 'Ça s’enregistre'] }];

describe('progression (phase 13c)', () => {
  it('le questionnaire compte d’office : le projet existe', () => {
    expect(AUTO_DONE.has(stepId('prepare', 'Répondre au questionnaire'))).toBe(true);
    const p = progressOf(PLAN, GROUPS, new Set());
    expect(p).toMatchObject({ done: 1, total: 5 });
    expect(p.next).toMatchObject({ title: 'Valider le plan et la vision', group: 'Préparation', tool: 'Forge AI' });
  });

  it('la prochaine étape suit l’ordre du plan ; les vérifications comptent dans l’avancement', () => {
    const done = new Set([stepId('prepare', 'Valider le plan et la vision'), checkId('Fonctionnel', 'Ça démarre')]);
    const p = progressOf(PLAN, GROUPS, done);
    expect(p.done).toBe(3);
    expect(p.ratio).toBeCloseTo(3 / 5);
    expect(p.next?.title).toBe('Dessiner les écrans');
  });

  it('tout fait : plus de prochaine étape, 100 %', () => {
    const done = new Set([stepId('prepare', 'Valider le plan et la vision'), stepId('create', 'Dessiner les écrans'), checkId('Fonctionnel', 'Ça démarre'), checkId('Fonctionnel', 'Ça s’enregistre')]);
    const p = progressOf(PLAN, GROUPS, done);
    expect(p.ratio).toBe(1);
    expect(p.next).toBeUndefined();
  });

  it('un projet vide est considéré comme terminé, sans division par zéro', () => {
    expect(progressOf([], [], new Set())).toMatchObject({ done: 0, total: 0, ratio: 1 });
  });

  it('cocher et décocher, projet par projet', () => {
    resetProgressCache();
    setDone('p1', 'a', true);
    setDone('p1', 'b', true);
    setDone('p2', 'a', true);
    setDone('p1', 'a', false);
    expect([...doneFor('p1')]).toEqual(['b']);
    expect([...doneFor('p2')]).toEqual(['a']);
    expect(doneFor('inconnu').size).toBe(0);
    // Même objet tant que rien ne change (évite de redessiner pour rien).
    expect(doneFor('p1')).toBe(doneFor('p1'));
  });
});
