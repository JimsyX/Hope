import { HubRefusal } from '@eco/ai-hub';
import { validateBlueprint, type Issue } from '@eco/blueprint';
import type { BlueprintV1 } from '@eco/contracts';
import type { AgentToolbox } from './toolbox.ts';

export interface AnalysisReport {
  ok: boolean;
  name: string;
  version: string;
  counts: { goals: number; features: number; done: number; components: number; modules: number; dependencies: number; suites: number };
  byStatus: Record<string, number>;
  errors: Issue[];
  warnings: Issue[];
  /** Constats déterministes, lisibles. */
  findings: { level: 'info' | 'warning' | 'risk'; text: string }[];
  /** Résumé rédigé par un modèle (facultatif). */
  summary?: { text: string; model: string; location: 'local' | 'cloud' };
  /** Pourquoi il n'y a pas de résumé (aucun modèle, refus…). */
  summaryNote?: string;
}

/** Rapport sans IA : ce que l'on peut dire avec certitude à partir du Blueprint. */
export function analyzeBlueprint(text: string): AnalysisReport {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    doc = undefined;
  }
  const r = validateBlueprint(doc);
  const bp = r.blueprint as BlueprintV1 | undefined;
  const features = bp?.features ?? [];
  const byStatus: Record<string, number> = {};
  for (const f of features) byStatus[f.status] = (byStatus[f.status] ?? 0) + 1;
  const suites = bp?.tests?.suites ?? [];
  const covered = new Set(suites.flatMap((s) => s.covers ?? []));
  const findings: AnalysisReport['findings'] = [];
  if (!bp) findings.push({ level: 'risk', text: 'Le Blueprint est illisible : rien d’autre ne peut être analysé.' });
  else {
    findings.push({ level: 'info', text: `${bp.goals.length} objectif(s), ${features.length} fonctionnalité(s), dont ${byStatus.done ?? 0} terminée(s).` });
    const orphanGoals = bp.goals.filter((g) => !features.some((f) => f.goals?.includes(g.id)));
    if (orphanGoals.length) findings.push({ level: 'warning', text: `Objectif(s) sans fonctionnalité associée : ${orphanGoals.map((g) => `« ${g.text} »`).join(', ')}.` });
    const untested = features.filter((f) => f.status === 'done' && !covered.has(f.id));
    if (untested.length) findings.push({ level: 'risk', text: `Fonctionnalité(s) terminée(s) sans test : ${untested.map((f) => f.name).join(', ')}.` });
    if (!suites.length) findings.push({ level: 'risk', text: 'Aucune suite de tests : une modification peut tout casser sans que personne ne le voie.' });
    if (bp.configurations?.secrets?.length) findings.push({ level: 'info', text: `${bp.configurations.secrets.length} secret(s) référencé(s), stockés à part (jamais dans le Blueprint).` });
    if (!bp.architecture) findings.push({ level: 'warning', text: 'Architecture non décrite : l’Architecte peut vous aider à la poser.' });
  }
  if (r.errors.length) findings.push({ level: 'risk', text: `${r.errors.length} erreur(s) de cohérence à corriger.` });
  return {
    ok: r.ok,
    name: bp?.identity.name ?? '?',
    version: bp?.version ?? '?',
    counts: {
      goals: bp?.goals.length ?? 0,
      features: features.length,
      done: byStatus.done ?? 0,
      components: bp?.architecture?.components.length ?? 0,
      modules: bp?.modules?.length ?? 0,
      dependencies: bp?.dependencies?.length ?? 0,
      suites: suites.length,
    },
    byStatus,
    errors: r.errors,
    warnings: r.warnings,
    findings,
  };
}

/**
 * L'Analyste : lecture seule. Le rapport déterministe d'abord ; un résumé par l'IA ensuite,
 * seulement si on le demande et si un modèle est permis pour ce projet.
 */
export async function runAnalyst(tools: AgentToolbox, options: { summarize?: boolean; signal?: AbortSignal } = {}): Promise<AnalysisReport> {
  const text = await tools.readBlueprint();
  const report = analyzeBlueprint(text);
  if (!options.summarize) return report;
  if (!tools.hasAI) return { ...report, summaryNote: 'Aucune IA branchée : rapport sans résumé.' };
  try {
    const result = await tools.ask(
      {
        parts: [
          {
            label: 'consigne',
            text: 'Résume ce projet en 4 à 6 phrases simples : à quoi il sert, où il en est, et les 2 ou 3 points à surveiller en priorité.',
            sensitivity: 'public',
          },
          { label: 'constats', text: report.findings.map((f) => `- ${f.text}`).join('\n'), sensitivity: 'internal' },
          { label: 'Blueprint du projet', text, sensitivity: 'internal' },
        ],
        complexity: 'moyenne',
        maxTokens: 400,
      },
      options.signal,
    );
    return { ...report, summary: { text: result.text.trim(), model: result.model.name, location: result.model.location } };
  } catch (e) {
    if (e instanceof HubRefusal) return { ...report, summaryNote: e.message };
    throw e;
  }
}
