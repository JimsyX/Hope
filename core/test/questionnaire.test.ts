import { describe, expect, it } from 'vitest';
import { QuestionnaireSession, type QuestionnaireDefinition } from '../src/questionnaire.ts';
import { RuleEngine } from '../src/rules.ts';

const def: QuestionnaireDefinition = {
  id: 'demo',
  version: '1.0.0',
  title: 'Démo',
  questions: [
    {
      id: 'type',
      text: 'Type ?',
      kind: 'single',
      options: [
        { value: 'game', label: 'Jeu', tags: ['interactive'], scores: { complexity: 3 } },
        { value: 'music', label: 'Musique', tags: ['audio'], scores: { complexity: 1 } },
      ],
    },
    { id: 'multiplayer', text: 'Multijoueur ?', kind: 'boolean', when: { q: 'type', eq: 'game' }, tagsIfTrue: ['network'] },
    { id: 'platforms', text: 'Plateformes', kind: 'multi', options: [{ value: 'web', label: 'Web' }, { value: 'ios', label: 'iOS' }] },
    { id: 'notes', text: 'Notes', kind: 'text', required: false },
  ],
};

describe('questionnaire', () => {
  it('pose les questions selon les réponses et calcule les faits', () => {
    const s = new QuestionnaireSession(def);
    expect(s.current()?.id).toBe('type');
    s.answer('type', 'game');
    expect(s.current()?.id).toBe('multiplayer');
    s.answer('multiplayer', true);
    expect(s.facts.tags.has('network')).toBe(true);
    expect(s.facts.scores.complexity).toBe(3);
    s.answer('platforms', ['web', 'web', 'ios']);
    expect(s.getAnswer('platforms')).toEqual(['web', 'ios']);
    expect(s.isComplete()).toBe(true);
    expect(s.progress()).toEqual({ answered: 3, total: 3, ratio: 1 });
  });

  it('retire les réponses devenues hors sujet', () => {
    const s = new QuestionnaireSession(def, { type: 'game', multiplayer: true });
    s.answer('type', 'music');
    expect(s.getAnswer('multiplayer')).toBeUndefined();
    expect(s.facts.tags.has('network')).toBe(false);
  });

  it('valide les réponses', () => {
    const s = new QuestionnaireSession(def);
    expect(s.answer('type', 'film').ok).toBe(false);
    expect(s.answer('multiplayer', true).ok).toBe(true); // valide, mais invisible : retirée
    expect(s.getAnswer('multiplayer')).toBeUndefined();
    expect(s.answer('inconnue', 'x').ok).toBe(false);
  });

  it('se restaure depuis un instantané', () => {
    const s = new QuestionnaireSession(def, { type: 'music' });
    const r = QuestionnaireSession.restore(def, s.snapshot());
    expect(r.getAnswer('type')).toBe('music');
  });

  it('alimente le moteur de règles', () => {
    const engine = new RuleEngine<string>([
      { id: 'net', when: { tag: 'network' }, then: ['forge.network'], because: 'Multijoueur' },
      { id: 'cx', when: { score: 'complexity', gte: 3 }, then: ['forge.ai.architecture'], priority: 5 },
    ]);
    const s = new QuestionnaireSession(def, { type: 'game', multiplayer: true });
    expect(engine.run(s.facts).map((c) => c.value)).toEqual(['forge.ai.architecture', 'forge.network']);
  });
});
