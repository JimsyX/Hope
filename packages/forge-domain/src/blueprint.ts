import { computeFacts, RuleEngine, type AnswerValue, type Facts } from '@eco/core';
import type { ForgeCatalogs } from './catalog/index.ts';
import { FORGE_QUESTIONNAIRE } from './questionnaire.ts';
import { FORGE_RULES, type Recommendation } from './rules.ts';
import type { Blueprint, ForgeModuleId, ProjectTypeId, Reason, Recommended, Warning } from './types.ts';

class Collector<T> {
  private readonly map = new Map<string, Recommended<T>>();
  add(key: string, item: T | undefined, reason: Reason): void {
    if (item === undefined) return;
    const existing = this.map.get(key);
    if (existing) {
      if (!existing.reasons.some((r) => r.ruleId === reason.ruleId)) existing.reasons.push(reason);
    } else this.map.set(key, { item, reasons: [reason] });
  }
  values(): Recommended<T>[] {
    return [...this.map.values()];
  }
}

/** Transforme les réponses au questionnaire en plan technique, de façon déterministe et explicable. */
export function createBlueprint(
  answers: Record<string, AnswerValue>,
  catalogs: ForgeCatalogs,
  engine: RuleEngine<Recommendation> = new RuleEngine(FORGE_RULES),
): Blueprint {
  const facts: Facts = computeFacts(FORGE_QUESTIONNAIRE, answers);
  const projectType = answers.type as ProjectTypeId | undefined;
  if (!projectType || !catalogs.projectTypes.get(projectType)) {
    throw new Error('Le type de projet est requis pour créer un plan.');
  }

  const tools = new Collector<NonNullable<ReturnType<typeof catalogs.tools.get>>>();
  const techs = new Collector<NonNullable<ReturnType<typeof catalogs.technologies.get>>>();
  const modules = new Collector<ForgeModuleId>();
  const targets = new Collector<NonNullable<ReturnType<typeof catalogs.publishTargets.get>>>();
  const warnings: Warning[] = [];

  for (const c of engine.run(facts)) {
    const reason: Reason = { ruleId: c.ruleId, because: c.because };
    const r = c.value;
    switch (r.kind) {
      case 'tool': {
        const tool = catalogs.tools.get(r.id);
        tools.add(r.id, tool, reason);
        // Un outil entraîne ses technologies et le module qui l'héberge.
        if (tool) {
          for (const t of tool.technologies) techs.add(t, catalogs.technologies.get(t), { ruleId: r.id, because: `Utilisé par ${tool.name}` });
          modules.add(tool.module, tool.module, { ruleId: r.id, because: `Héberge ${tool.name}` });
        }
        break;
      }
      case 'tech':
        techs.add(r.id, catalogs.technologies.get(r.id), reason);
        break;
      case 'module':
        modules.add(r.id, r.id, reason);
        break;
      case 'publish':
        targets.add(r.id, catalogs.publishTargets.get(r.id), reason);
        break;
      case 'warning':
        if (!warnings.some((w) => w.text === r.warning.text)) warnings.push(r.warning);
        break;
    }
  }

  return {
    questionnaireVersion: FORGE_QUESTIONNAIRE.version,
    projectType,
    answers: { ...answers },
    tags: [...facts.tags].sort(),
    scores: { ...facts.scores },
    tools: tools.values(),
    technologies: techs.values(),
    modules: modules.values(),
    publishTargets: targets.values(),
    warnings,
    createdAt: new Date().toISOString(),
  };
}

export const hasTag = (bp: Blueprint, tag: string) => bp.tags.includes(tag);
export const hasTool = (bp: Blueprint, id: string) => bp.tools.some((t) => t.item.id === id);
export const hasModule = (bp: Blueprint, id: ForgeModuleId) => bp.modules.some((m) => m.item === id);
export const answerOf = (bp: Blueprint, id: string) => bp.answers[id];
