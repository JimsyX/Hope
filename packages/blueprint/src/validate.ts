import { containsSecret, isValidRange } from '@eco/core';
import { BlueprintV1Schema, type BlueprintV1 } from '@eco/contracts';

export interface Issue {
  level: 'error' | 'warning';
  /** Emplacement exact dans le fichier, ex. « features.2.goals.0 ». */
  path: string;
  code: string;
  message: string;
}

export interface Report {
  ok: boolean;
  errors: Issue[];
  warnings: Issue[];
  /** Le Blueprint typé, si la structure est valide. */
  blueprint?: BlueprintV1;
}

export const report = (issues: Issue[], blueprint?: BlueprintV1): Report => {
  const errors = issues.filter((i) => i.level === 'error');
  return { ok: errors.length === 0, errors, warnings: issues.filter((i) => i.level === 'warning'), ...(blueprint && { blueprint }) };
};

const err = (path: string, code: string, message: string): Issue => ({ level: 'error', path, code, message });
const warn = (path: string, code: string, message: string): Issue => ({ level: 'warning', path, code, message });

/** Niveau 1 : la structure (types, champs obligatoires, formats). */
export function validateStructure(input: unknown): { blueprint?: BlueprintV1; issues: Issue[] } {
  const r = BlueprintV1Schema.safeParse(input);
  if (r.success) return { blueprint: r.data, issues: [] };
  return {
    issues: r.error.issues.map((i) => err(i.path.map(String).join('.') || '(racine)', `structure.${i.code}`, i.message)),
  };
}

/** Niveau 2 : la cohérence interne (identifiants, références, cycles, secrets, isolation des marques). */
export function validateConsistency(bp: BlueprintV1): Issue[] {
  const issues: Issue[] = [];

  // Identifiants uniques dans tout le fichier.
  const seen = new Map<string, string>();
  const declare = (id: string, path: string) => {
    const first = seen.get(id);
    if (first) issues.push(err(path, 'id.duplicate', `identifiant « ${id} » déjà utilisé (${first})`));
    else seen.set(id, path);
  };
  bp.goals.forEach((g, i) => declare(g.id, `goals.${i}.id`));
  bp.features?.forEach((f, i) => declare(f.id, `features.${i}.id`));
  bp.architecture?.layers.forEach((l, i) => declare(l.id, `architecture.layers.${i}.id`));
  bp.architecture?.components.forEach((c, i) => declare(c.id, `architecture.components.${i}.id`));
  bp.modules?.forEach((m, i) => declare(m.id, `modules.${i}.id`));
  bp.tests?.suites.forEach((s, i) => declare(s.id, `tests.suites.${i}.id`));

  // Toute référence doit pointer vers un élément existant.
  const ref = (id: string, path: string, prefix?: string) => {
    if (!seen.has(id)) issues.push(err(path, 'ref.unknown', `« ${id} » n'existe pas dans ce Blueprint`));
    else if (prefix && !id.startsWith(`${prefix}.`)) issues.push(err(path, 'ref.kind', `« ${id} » n'est pas du bon type (attendu « ${prefix}.… »)`));
  };
  bp.features?.forEach((f, i) => {
    f.goals?.forEach((g, j) => ref(g, `features.${i}.goals.${j}`, 'g'));
    f.modules?.forEach((m, j) => ref(m, `features.${i}.modules.${j}`, 'm'));
  });
  bp.architecture?.layers.forEach((l, i) => l.components.forEach((c, j) => ref(c, `architecture.layers.${i}.components.${j}`, 'c')));
  bp.relations?.forEach((r, i) => {
    ref(r.from, `relations.${i}.from`);
    ref(r.to, `relations.${i}.to`);
  });
  bp.tests?.suites.forEach((s, i) => s.covers?.forEach((f, j) => ref(f, `tests.suites.${i}.covers.${j}`, 'f')));

  // Pas de cycle dans les dépendances déclarées.
  const graph = new Map<string, string[]>();
  for (const r of bp.relations ?? []) if (r.kind === 'depends-on') graph.set(r.from, [...(graph.get(r.from) ?? []), r.to]);
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (n: string, trail: string[]): string[] | null => {
    if (state.get(n) === 'done') return null;
    if (state.get(n) === 'visiting') return [...trail.slice(trail.indexOf(n)), n];
    state.set(n, 'visiting');
    for (const m of graph.get(n) ?? []) {
      const cycle = visit(m, [...trail, n]);
      if (cycle) return cycle;
    }
    state.set(n, 'done');
    return null;
  };
  for (const n of graph.keys()) {
    const cycle = visit(n, []);
    if (cycle) {
      issues.push(err('relations', 'relations.cycle', `dépendance circulaire : ${cycle.join(' → ')}`));
      break;
    }
  }

  // Versions des dépendances lisibles (npm et cargo).
  bp.dependencies?.forEach((d, i) => {
    if ((d.kind === 'npm' || d.kind === 'cargo') && !isValidRange(d.version) && !d.version.startsWith('workspace:')) {
      issues.push(err(`dependencies.${i}.version`, 'dependency.range', `version « ${d.version} » illisible`));
    }
  });

  // Isolation des marques : un projet ne référence que les secrets de sa marque.
  bp.configurations?.secrets?.forEach((s, i) => {
    if (!s.ref.startsWith(`secret://${bp.identity.brand}/`)) {
      issues.push(err(`configurations.secrets.${i}.ref`, 'brand.isolation', `secret d'une autre marque que « ${bp.identity.brand} »`));
    }
  });

  // Aucune valeur qui ressemble à un secret, nulle part.
  const scan = (value: unknown, path: string) => {
    if (typeof value === 'string') {
      if (containsSecret(value)) issues.push(err(path, 'secret.inline', 'valeur qui ressemble à un secret : utiliser une référence secret://'));
    } else if (Array.isArray(value)) value.forEach((v, i) => scan(v, `${path}.${i}`));
    else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) scan(v, path ? `${path}.${k}` : k);
    }
  };
  scan(bp, '');

  // Conseils (non bloquants).
  if (!bp.features?.length) issues.push(warn('features', 'advice.features', 'aucune fonctionnalité décrite'));
  if (!bp.tests?.suites.length) issues.push(warn('tests', 'advice.tests', 'aucune suite de tests déclarée'));
  bp.features?.forEach((f, i) => {
    if (f.status === 'done' && bp.tests && !bp.tests.suites.some((s) => s.covers?.includes(f.id))) {
      issues.push(warn(`features.${i}`, 'advice.untested', `« ${f.name} » est terminée mais aucune suite ne la couvre`));
    }
  });
  return issues;
}

/** Niveaux 1 et 2 réunis. */
export function validateBlueprint(input: unknown): Report {
  const { blueprint, issues } = validateStructure(input);
  if (!blueprint) return report(issues);
  return report(validateConsistency(blueprint), blueprint);
}
