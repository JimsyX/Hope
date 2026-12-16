import { HubRefusal } from '@eco/ai-hub';
import { validateBlueprint } from '@eco/blueprint';
import type { BlueprintV1 } from '@eco/contracts';
import { bumpVersion, containsSecret } from '@eco/core';
import type { StagedChange, VerificationReport } from '@eco/evolution';
import { z } from 'zod';
import type { AgentToolbox } from './toolbox.ts';

/** Une amélioration que l'Architecte sait faire sans IA, à partir des conseils du Blueprint. */
export interface ArchitectFix {
  id: 'tests.manual' | 'tests.cover-done' | 'refs.dangling';
  title: string;
  explanation: string;
  apply(bp: BlueprintV1): BlueprintV1;
}

export interface ArchitectProposal {
  change: StagedChange;
  report: VerificationReport;
}

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
const clone = <T>(v: T): T => structuredClone(v);

function parseBlueprint(text: string): BlueprintV1 {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new Error('Le Blueprint est illisible : corrigez-le d’abord dans l’onglet Blueprint.');
  }
  const r = validateBlueprint(doc);
  if (!r.blueprint) throw new Error('Le Blueprint n’a pas une structure valide : corrigez-le d’abord dans l’onglet Blueprint.');
  return r.blueprint;
}

/** « Écran d'accueil » → « ecran-d-accueil ». */
export function slugify(text: string): string {
  return (
    text
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/, '') || 'element'
  );
}

function allIds(bp: BlueprintV1): Set<string> {
  return new Set([
    ...bp.goals.map((g) => g.id),
    ...(bp.features ?? []).map((f) => f.id),
    ...(bp.architecture?.layers ?? []).map((l) => l.id),
    ...(bp.architecture?.components ?? []).map((c) => c.id),
    ...(bp.modules ?? []).map((m) => m.id),
    ...(bp.tests?.suites ?? []).map((s) => s.id),
  ]);
}

function uniqueId(prefix: string, base: string, taken: Set<string>): string {
  let id = `${prefix}.${slugify(base)}`;
  for (let i = 2; taken.has(id); i++) id = `${prefix}.${slugify(base)}-${i}`;
  taken.add(id);
  return id;
}

const MANUAL_SUITE = (covers: string[]) => ({ id: 't.manuel', kind: 'manual' as const, paths: ['docs/verification.md'], covers });

/** Les améliorations sûres et déterministes qui s'appliquent à ce Blueprint. */
export function suggestFixes(text: string): ArchitectFix[] {
  const bp = parseBlueprint(text);
  const fixes: ArchitectFix[] = [];
  const done = (bp.features ?? []).filter((f) => f.status === 'done').map((f) => f.id);
  const suites = bp.tests?.suites ?? [];
  const covered = new Set(suites.flatMap((s) => s.covers ?? []));

  if (!suites.length) {
    fixes.push({
      id: 'tests.manual',
      title: 'Ajouter une vérification manuelle',
      explanation: 'Aucune suite de tests n’est déclarée. Une liste de vérifications manuelles couvrant les fonctionnalités terminées est un premier filet de sécurité.',
      apply(b) {
        const next = clone(b);
        next.tests = { strategy: next.tests?.strategy ?? 'Vérification manuelle guidée avant chaque version', suites: [MANUAL_SUITE(done)] };
        return next;
      },
    });
  } else {
    const untested = done.filter((id) => !covered.has(id));
    if (untested.length) {
      fixes.push({
        id: 'tests.cover-done',
        title: 'Couvrir les fonctionnalités terminées',
        explanation: `${untested.length} fonctionnalité(s) terminée(s) ne sont couvertes par aucune suite : elles sont ajoutées à la vérification manuelle.`,
        apply(b) {
          const next = clone(b);
          const tests = next.tests!;
          const manual = tests.suites.find((s) => s.kind === 'manual');
          if (manual) manual.covers = [...new Set([...(manual.covers ?? []), ...untested])];
          else tests.suites.push({ ...MANUAL_SUITE(untested), id: uniqueId('t', 'manuel', allIds(next)) });
          return next;
        },
      });
    }
  }

  const ids = allIds(bp);
  const dangling = validateBlueprint(bp).errors.filter((i) => i.code === 'ref.unknown' || i.code === 'ref.kind');
  if (dangling.length) {
    fixes.push({
      id: 'refs.dangling',
      title: 'Retirer les références cassées',
      explanation: `${dangling.length} référence(s) pointent vers des éléments qui n’existent pas. Elles sont retirées ; aucun élément n’est supprimé.`,
      apply(b) {
        const next = clone(b);
        const ok = (prefix: string) => (id: string) => ids.has(id) && id.startsWith(`${prefix}.`);
        for (const f of next.features ?? []) {
          if (f.goals) f.goals = f.goals.filter(ok('g'));
          if (f.modules) f.modules = f.modules.filter(ok('m'));
        }
        for (const l of next.architecture?.layers ?? []) l.components = l.components.filter(ok('c'));
        for (const s of next.tests?.suites ?? []) if (s.covers) s.covers = s.covers.filter(ok('f'));
        if (next.relations) next.relations = next.relations.filter((r) => ids.has(r.from) && ids.has(r.to));
        return next;
      },
    });
  }
  return fixes;
}

/** Nouvelle version, signée par l'agent. */
function finalize(bp: BlueprintV1, bump: 'patch' | 'minor', author: string, now: Date): string {
  const next = clone(bp);
  next.version = bumpVersion(bp.version, bump);
  next.provenance = { ...next.provenance, updatedBy: author, updatedAt: now.toISOString() };
  const r = validateBlueprint(next);
  if (!r.ok) throw new Error(`Proposition non valable : ${r.errors.map((e) => `${e.path} : ${e.message}`).join(' ; ')}`);
  return json(next);
}

/** Prépare (sans l'intégrer) une amélioration déterministe. */
export async function proposeFix(tools: AgentToolbox, fixId: ArchitectFix['id'], now = new Date()): Promise<ArchitectProposal> {
  const text = await tools.readBlueprint();
  const fix = suggestFixes(text).find((f) => f.id === fixId);
  if (!fix) throw new Error('Cette amélioration ne s’applique plus au Blueprint actuel.');
  const content = finalize(fix.apply(parseBlueprint(text)), 'patch', tools.author, now);
  return tools.proposeBlueprint(`Architecte : ${fix.title.toLowerCase()}`, content);
}

/** Ce que le modèle a le droit de répondre. Tout le reste est ignoré. */
export const FeaturePlanSchema = z.object({
  title: z.string().trim().min(3).max(120),
  explanation: z.string().trim().max(1500),
  features: z
    .array(z.object({ name: z.string().trim().min(2).max(80), description: z.string().trim().max(400).optional() }))
    .min(1)
    .max(6),
});
export type FeaturePlan = z.infer<typeof FeaturePlanSchema>;

const cut = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max).trim() : undefined);

/**
 * Remet en forme ce que les petits modèles font souvent : fonctionnalités en simple texte,
 * titre absent, textes trop longs. Le résultat est ensuite validé strictement.
 */
function normalizePlan(data: unknown, fallbackTitle: string): unknown {
  if (!data || typeof data !== 'object') return data;
  const d = data as Record<string, unknown>;
  const list = d.features;
  const features = Array.isArray(list)
    ? list
        .map((f) => (typeof f === 'string' ? { name: f } : f && typeof f === 'object' ? (f as Record<string, unknown>) : {}))
        .map((f) => ({ name: cut(f.name ?? f.title, 80), ...(cut(f.description, 400) && { description: cut(f.description, 400) }) }))
        .filter((f) => f.name)
        .slice(0, 6)
    : list;
  return { title: cut(d.title, 120) || cut(fallbackTitle, 120), explanation: cut(d.explanation, 1500) ?? '', features };
}

/** Extrait l'objet JSON d'une réponse (les petits modèles ajoutent parfois du texte autour). */
export function readPlan(text: string, fallbackTitle = 'Proposition'): FeaturePlan {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('La réponse de l’IA ne contient pas de proposition lisible.');
  let data: unknown;
  try {
    data = JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new Error('La réponse de l’IA n’est pas un JSON valide.');
  }
  const r = FeaturePlanSchema.safeParse(normalizePlan(data, fallbackTitle));
  if (!r.success) throw new Error(`Proposition de l’IA incomplète : ${r.error.issues[0]?.message ?? 'format inattendu'}.`);
  const all = [r.data.title, r.data.explanation, ...r.data.features.flatMap((f) => [f.name, f.description ?? ''])];
  if (all.some(containsSecret)) throw new Error('La proposition contient une valeur qui ressemble à un secret : elle est écartée.');
  return r.data;
}

/**
 * Ajoute l'objectif (s'il est nouveau) et les fonctionnalités proposées, au statut « idée ».
 * Rien n'est supprimé ni modifié : uniquement des ajouts, avec des identifiants calculés par Forge.
 */
export function applyPlan(bp: BlueprintV1, goal: string, plan: FeaturePlan): BlueprintV1 {
  const next = clone(bp);
  const taken = allIds(next);
  const existing = next.goals.find((g) => g.text.trim().toLowerCase() === goal.trim().toLowerCase());
  const goalId = existing?.id ?? uniqueId('g', goal, taken);
  if (!existing) next.goals.push({ id: goalId, text: goal.trim() });
  const known = new Set((next.features ?? []).map((f) => f.name.trim().toLowerCase()));
  const added = plan.features
    .filter((f) => !known.has(f.name.toLowerCase()))
    .map((f) => ({ id: uniqueId('f', f.name, taken), name: f.name, status: 'idea' as const, goals: [goalId], ...(f.description && { description: f.description }) }));
  next.features = [...(next.features ?? []), ...added];
  return next;
}

const PLAN_FORMAT =
  'Réponds uniquement avec un objet JSON de cette forme : ' +
  '{"title": "titre court de la proposition", "explanation": "pourquoi, en 2 ou 3 phrases", ' +
  '"features": [{"name": "nom court", "description": "une phrase"}]}. Entre 1 et 5 fonctionnalités, sans doublon avec l’existant.';

/**
 * L'Architecte avec IA : à partir d'un objectif, propose des fonctionnalités. La réponse est
 * vérifiée (format, secrets, Blueprint valide) puis préparée comme proposition : vous décidez.
 */
export async function designFromGoal(
  tools: AgentToolbox,
  goal: string,
  options: { signal?: AbortSignal; now?: Date } = {},
): Promise<ArchitectProposal & { plan: FeaturePlan }> {
  const objective = goal.trim();
  if (objective.length < 5) throw new Error('Décrivez l’objectif en une phrase.');
  if (!tools.hasAI) throw new Error('Aucune IA n’est branchée : l’Architecte ne peut proposer que les améliorations sans IA.');
  const text = await tools.readBlueprint();
  const bp = parseBlueprint(text);
  const context = [
    `Projet : ${bp.identity.name}${bp.identity.description ? ` — ${bp.identity.description}` : ''}.`,
    `Objectifs actuels : ${bp.goals.map((g) => g.text).join(' ; ')}.`,
    bp.features?.length ? `Déjà présentes (ne pas les reproposer) : ${bp.features.map((f) => f.name).join(' ; ')}.` : '',
  ]
    .filter(Boolean)
    .join('\n');
  let answer: string;
  try {
    const result = await tools.ask(
      {
        parts: [
          { label: 'consigne', text: PLAN_FORMAT, sensitivity: 'public' },
          { label: 'projet', text: context, sensitivity: 'internal' },
          { label: 'objectif', text: `Objectif à atteindre : ${objective}` },
        ],
        json: true,
        complexity: 'moyenne',
        maxTokens: 700,
      },
      options.signal,
    );
    answer = result.text;
  } catch (e) {
    if (e instanceof HubRefusal) throw new Error(e.message);
    throw e;
  }
  const plan = readPlan(answer, objective);
  const next = applyPlan(bp, objective, plan);
  if ((next.features?.length ?? 0) === (bp.features?.length ?? 0)) {
    throw new Error('L’IA n’a proposé que des fonctionnalités qui existent déjà : rien à préparer. Reformulez l’objectif.');
  }
  const content = finalize(next, 'minor', tools.author, options.now ?? new Date());
  return { plan, ...(await tools.proposeBlueprint(`Architecte : ${plan.title}`, content)) };
}
