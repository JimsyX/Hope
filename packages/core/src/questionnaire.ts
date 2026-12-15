import { evaluate, type AnswerValue, type Condition, type Facts } from './conditions.ts';
import { err, ok, type Result } from './result.ts';

/**
 * Moteur de questionnaires adaptatifs.
 * Forge l'utilise pour déterminer les technologies d'un projet ; Hope peut l'utiliser
 * pour un bilan de bien-être et Boreal pour un profil de joueur. Les questionnaires
 * sont de simples données : on peut les créer et les mettre à jour sans coder.
 */

export interface QuestionOption {
  value: string;
  label: string;
  description?: string;
  icon?: string;
  /** Étiquettes ajoutées aux faits quand cette option est choisie. */
  tags?: string[];
  /** Points ajoutés aux scores quand cette option est choisie. */
  scores?: Record<string, number>;
}

export type QuestionKind = 'single' | 'multi' | 'boolean' | 'scale' | 'text';

export interface Question {
  id: string;
  text: string;
  kind: QuestionKind;
  help?: string;
  section?: string;
  options?: QuestionOption[];
  /** Obligatoire par défaut. */
  required?: boolean;
  /** La question n'est posée que si la condition est vraie. */
  when?: Condition;
  /** Questions « boolean » : étiquettes ajoutées si la réponse est oui. */
  tagsIfTrue?: string[];
  /** Questions « scale » : bornes et score alimenté par la valeur choisie. */
  min?: number;
  max?: number;
  scaleScore?: string;
  /** Questions « multi » : nombre maximal de choix. */
  maxChoices?: number;
}

export interface QuestionnaireDefinition {
  id: string;
  version: string;
  title: string;
  description?: string;
  questions: Question[];
}

export interface QuestionnaireSnapshot {
  questionnaireId: string;
  version: string;
  answers: Record<string, AnswerValue>;
}

export function validateAnswer(q: Question, value: AnswerValue): Result<AnswerValue, string> {
  const optionValues = q.options?.map((o) => o.value);
  switch (q.kind) {
    case 'single':
      if (typeof value !== 'string') return err('Une seule réponse attendue.');
      if (optionValues && !optionValues.includes(value)) return err(`Option inconnue : ${value}`);
      return ok(value);
    case 'multi': {
      if (!Array.isArray(value)) return err('Une liste de réponses est attendue.');
      const unique = [...new Set(value)];
      if (optionValues) {
        const bad = unique.find((v) => !optionValues.includes(v));
        if (bad) return err(`Option inconnue : ${bad}`);
      }
      if (q.maxChoices && unique.length > q.maxChoices) return err(`${q.maxChoices} choix au maximum.`);
      return ok(unique);
    }
    case 'boolean':
      return typeof value === 'boolean' ? ok(value) : err('Oui ou non attendu.');
    case 'scale': {
      if (typeof value !== 'number' || Number.isNaN(value)) return err('Un nombre est attendu.');
      const min = q.min ?? 1;
      const max = q.max ?? 5;
      return value < min || value > max ? err(`Valeur entre ${min} et ${max}.`) : ok(value);
    }
    case 'text':
      return typeof value === 'string' ? ok(value.trim().slice(0, 2000)) : err('Texte attendu.');
  }
}

/** Calcule étiquettes et scores à partir des réponses. */
export function computeFacts(def: QuestionnaireDefinition, answers: Record<string, AnswerValue>): Facts {
  const tags = new Set<string>();
  const scores: Record<string, number> = {};
  const addScores = (s?: Record<string, number>) => {
    if (s) for (const k in s) scores[k] = (scores[k] ?? 0) + (s[k] ?? 0);
  };
  for (const q of def.questions) {
    const a = answers[q.id];
    if (a === undefined) continue;
    if (q.kind === 'single' || q.kind === 'multi') {
      const chosen = Array.isArray(a) ? a : [a];
      for (const o of q.options ?? []) {
        if (chosen.includes(o.value)) {
          o.tags?.forEach((t) => tags.add(t));
          addScores(o.scores);
        }
      }
    } else if (q.kind === 'boolean' && a === true) {
      q.tagsIfTrue?.forEach((t) => tags.add(t));
    } else if (q.kind === 'scale' && q.scaleScore && typeof a === 'number') {
      addScores({ [q.scaleScore]: a });
    }
  }
  return { answers, tags, scores };
}

export class QuestionnaireSession {
  private answers: Record<string, AnswerValue>;
  private cachedFacts: Facts | null = null;

  constructor(
    readonly definition: QuestionnaireDefinition,
    initial: Record<string, AnswerValue> = {},
  ) {
    this.answers = {};
    for (const [id, v] of Object.entries(initial)) {
      const q = this.question(id);
      if (q && validateAnswer(q, v).ok) this.answers[id] = v;
    }
    this.prune();
  }

  static restore(def: QuestionnaireDefinition, snap: QuestionnaireSnapshot): QuestionnaireSession {
    if (snap.questionnaireId !== def.id) throw new Error('Questionnaire différent.');
    return new QuestionnaireSession(def, snap.answers);
  }

  question(id: string): Question | undefined {
    return this.definition.questions.find((q) => q.id === id);
  }

  get facts(): Facts {
    return (this.cachedFacts ??= computeFacts(this.definition, this.answers));
  }

  getAnswer(id: string): AnswerValue | undefined {
    return this.answers[id];
  }

  getAnswers(): Readonly<Record<string, AnswerValue>> {
    return this.answers;
  }

  /** Questions visibles compte tenu des réponses actuelles, dans l'ordre. */
  visibleQuestions(): Question[] {
    const facts = this.facts;
    return this.definition.questions.filter((q) => evaluate(q.when, facts));
  }

  /** Prochaine question obligatoire sans réponse, ou null si le questionnaire est complet. */
  current(): Question | null {
    return this.visibleQuestions().find((q) => q.required !== false && this.answers[q.id] === undefined) ?? null;
  }

  answer(id: string, value: AnswerValue): Result<AnswerValue, string> {
    const q = this.question(id);
    if (!q) return err(`Question inconnue : ${id}`);
    const valid = validateAnswer(q, value);
    if (!valid.ok) return valid;
    this.answers = { ...this.answers, [id]: valid.value };
    this.cachedFacts = null;
    this.prune();
    return valid;
  }

  clear(id: string): void {
    if (!(id in this.answers)) return;
    const { [id]: _removed, ...rest } = this.answers;
    this.answers = rest;
    this.cachedFacts = null;
    this.prune();
  }

  progress(): { answered: number; total: number; ratio: number } {
    const visible = this.visibleQuestions().filter((q) => q.required !== false);
    const answered = visible.filter((q) => this.answers[q.id] !== undefined).length;
    return { answered, total: visible.length, ratio: visible.length ? answered / visible.length : 1 };
  }

  isComplete(): boolean {
    return this.current() === null;
  }

  snapshot(): QuestionnaireSnapshot {
    return { questionnaireId: this.definition.id, version: this.definition.version, answers: { ...this.answers } };
  }

  /** Retire les réponses aux questions devenues invisibles (jusqu'à stabilité). */
  private prune(): void {
    for (let guard = 0; guard < this.definition.questions.length + 1; guard++) {
      const visible = new Set(this.visibleQuestions().map((q) => q.id));
      const stale = Object.keys(this.answers).filter((id) => !visible.has(id));
      if (!stale.length) return;
      const next = { ...this.answers };
      for (const id of stale) delete next[id];
      this.answers = next;
      this.cachedFacts = null;
    }
  }
}
