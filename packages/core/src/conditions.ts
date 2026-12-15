/**
 * Conditions déclaratives (données JSON pures, donc sérialisables et modifiables sans code).
 * Elles servent à afficher ou non une question et à déclencher des règles.
 */

export type AnswerValue = string | number | boolean | string[];

export interface Facts {
  answers: Readonly<Record<string, AnswerValue | undefined>>;
  tags: ReadonlySet<string>;
  scores: Readonly<Record<string, number>>;
}

export type Condition =
  | { all: Condition[] }
  | { any: Condition[] }
  | { not: Condition }
  | { tag: string }
  | { score: string; gte?: number; lte?: number }
  | {
      q: string;
      eq?: string | number | boolean;
      in?: (string | number)[];
      /** Pour les questions à choix multiples : la réponse contient cette valeur. */
      includes?: string;
      /** Pour les questions à choix multiples : la réponse contient au moins une de ces valeurs. */
      includesAny?: string[];
      gte?: number;
      lte?: number;
      answered?: boolean;
    };

export function evaluate(condition: Condition | undefined, facts: Facts): boolean {
  if (!condition) return true;
  if ('all' in condition) return condition.all.every((c) => evaluate(c, facts));
  if ('any' in condition) return condition.any.some((c) => evaluate(c, facts));
  if ('not' in condition) return !evaluate(condition.not, facts);
  if ('tag' in condition) return facts.tags.has(condition.tag);
  if ('score' in condition) {
    const s = facts.scores[condition.score] ?? 0;
    return (condition.gte === undefined || s >= condition.gte) && (condition.lte === undefined || s <= condition.lte);
  }

  const a = facts.answers[condition.q];
  const answered = a !== undefined && !(Array.isArray(a) && a.length === 0) && a !== '';
  if (condition.answered !== undefined && condition.answered !== answered) return false;
  if (!answered) return condition.answered === false;

  if (condition.eq !== undefined && a !== condition.eq) return false;
  if (condition.in !== undefined && !condition.in.includes(a as string | number)) return false;
  if (condition.includes !== undefined && !(Array.isArray(a) && a.includes(condition.includes))) return false;
  if (condition.includesAny !== undefined) {
    if (!Array.isArray(a) || !condition.includesAny.some((v) => a.includes(v))) return false;
  }
  if (condition.gte !== undefined && !(typeof a === 'number' && a >= condition.gte)) return false;
  if (condition.lte !== undefined && !(typeof a === 'number' && a <= condition.lte)) return false;
  return true;
}
