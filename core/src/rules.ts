import { evaluate, type Condition, type Facts } from './conditions.ts';

/**
 * Moteur de règles déterministe : premier niveau de décision, avant toute IA.
 * Une règle = une condition + des conclusions. Les règles sont des données.
 */
export interface Rule<R> {
  id: string;
  when: Condition;
  then: R[] | ((facts: Facts) => R[]);
  /** Plus la priorité est haute, plus la règle est évaluée tôt (défaut 0). */
  priority?: number;
  /** Explication lisible, affichée à l'utilisateur (« pourquoi cet outil ? »). */
  because?: string;
}

export interface Conclusion<R> {
  value: R;
  ruleId: string;
  because?: string;
}

export class RuleEngine<R> {
  private rules: Rule<R>[] = [];
  private sorted = true;

  constructor(rules: Rule<R>[] = []) {
    this.addAll(rules);
  }

  add(rule: Rule<R>): this {
    this.rules = this.rules.filter((r) => r.id !== rule.id);
    this.rules.push(rule);
    this.sorted = false;
    return this;
  }

  addAll(rules: Rule<R>[]): this {
    rules.forEach((r) => this.add(r));
    return this;
  }

  remove(id: string): boolean {
    const before = this.rules.length;
    this.rules = this.rules.filter((r) => r.id !== id);
    return this.rules.length !== before;
  }

  get size(): number {
    return this.rules.length;
  }

  /** Renvoie toutes les conclusions des règles satisfaites, avec leur justification. */
  run(facts: Facts): Conclusion<R>[] {
    if (!this.sorted) {
      this.rules.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
      this.sorted = true;
    }
    const out: Conclusion<R>[] = [];
    for (const rule of this.rules) {
      if (!evaluate(rule.when, facts)) continue;
      const values = typeof rule.then === 'function' ? rule.then(facts) : rule.then;
      for (const value of values) out.push({ value, ruleId: rule.id, because: rule.because });
    }
    return out;
  }
}
