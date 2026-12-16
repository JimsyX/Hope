import type { BlueprintV1 } from '@eco/contracts';
import { kindOf, RELATION_KINDS, RELATION_LABELS, type RelationKind } from './graph.ts';

/**
 * Une modification visuelle, exprimée en termes du Blueprint. Chaque modification est pure :
 * elle renvoie un **nouveau** Blueprint (l'original n'est jamais touché) ou une explication.
 */
export type VisualEdit =
  | { op: 'add-component'; name: string; layer?: string | null; paths?: string[]; description?: string }
  | { op: 'update-component'; id: string; name?: string; paths?: string[]; description?: string }
  | { op: 'move-component'; id: string; layer: string | null }
  | { op: 'remove-component'; id: string }
  | { op: 'add-layer'; name: string }
  | { op: 'rename-layer'; id: string; name: string }
  | { op: 'remove-layer'; id: string }
  | { op: 'connect'; from: string; to: string; kind: RelationKind }
  | { op: 'disconnect'; from: string; to: string; kind: RelationKind }
  | { op: 'change-relation'; from: string; to: string; kind: RelationKind; newKind: RelationKind };

export type EditResult =
  | { ok: true; blueprint: BlueprintV1; /** Identifiant créé (composant ou couche). */ created?: string; summary: string }
  | { ok: false; error: string };

const MAX_NAME = 120;
const MAX_PATHS = 20;

export const slug = (name: string): string =>
  name
    .replace(/œ/gi, 'oe')
    .replace(/æ/gi, 'ae')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');

/** Tous les identifiants déclarés (ils partagent un même espace de noms, cf. validateConsistency). */
export function declaredIds(bp: BlueprintV1): Set<string> {
  return new Set([
    ...bp.goals.map((g) => g.id),
    ...(bp.features ?? []).map((f) => f.id),
    ...(bp.architecture?.layers ?? []).map((l) => l.id),
    ...(bp.architecture?.components ?? []).map((c) => c.id),
    ...(bp.modules ?? []).map((m) => m.id),
    ...(bp.tests?.suites ?? []).map((s) => s.id),
  ]);
}

/** Identifiant libre et lisible : « c.moteur-physique », puis « c.moteur-physique-2 »… */
export function freshId(prefix: 'c' | 'l', name: string, taken: Set<string>): string {
  const base = `${prefix}.${slug(name) || (prefix === 'c' ? 'composant' : 'couche')}`;
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}

/** Y a-t-il déjà un chemin de dépendances de `from` vers `to` ? (une relation to → from ferait un cycle) */
export function dependsOn(bp: BlueprintV1, from: string, to: string): boolean {
  const next = new Map<string, string[]>();
  for (const r of bp.relations ?? []) if (r.kind === 'depends-on') next.set(r.from, [...(next.get(r.from) ?? []), r.to]);
  const stack = [from];
  const seen = new Set<string>();
  while (stack.length) {
    const n = stack.pop()!;
    if (n === to) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    stack.push(...(next.get(n) ?? []));
  }
  return false;
}

const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim();
const cleanPaths = (paths: string[]) => [...new Set(paths.map((p) => p.trim().replace(/\\/g, '/')).filter(Boolean))];

function checkName(name: string, what: string): string | null {
  if (!name) return `Donnez un nom ${what}.`;
  if (name.length > MAX_NAME) return `Nom trop long (${MAX_NAME} caractères au plus).`;
  return null;
}

function checkPaths(paths: string[]): string | null {
  if (paths.length > MAX_PATHS) return `${MAX_PATHS} chemins au plus.`;
  for (const p of paths) {
    if (p.startsWith('/') || /^[A-Za-z]:/.test(p) || p.split('/').includes('..')) return `Chemin « ${p} » : il doit rester dans le projet (relatif, sans « .. »).`;
  }
  return null;
}

const ensureArchitecture = (bp: BlueprintV1) => (bp.architecture ??= { style: 'modulaire', layers: [], components: [] });

/** Applique une modification visuelle. Ne modifie jamais `input`. */
export function applyEdit(input: BlueprintV1, edit: VisualEdit): EditResult {
  const bp = structuredClone(input);
  const fail = (error: string): EditResult => ({ ok: false, error });
  const component = (id: string) => bp.architecture?.components.find((c) => c.id === id);
  const layer = (id: string) => bp.architecture?.layers.find((l) => l.id === id);

  switch (edit.op) {
    case 'add-component': {
      const name = cleanName(edit.name);
      const paths = cleanPaths(edit.paths ?? []);
      const problem = checkName(name, 'au composant') ?? checkPaths(paths);
      if (problem) return fail(problem);
      if (edit.layer && !layer(edit.layer)) return fail(`La couche « ${edit.layer} » n'existe pas.`);
      const id = freshId('c', name, declaredIds(bp));
      const arch = ensureArchitecture(bp);
      arch.components.push({ id, name, ...(paths.length && { paths }), ...(edit.description?.trim() && { description: edit.description.trim() }) });
      if (edit.layer) arch.layers.find((l) => l.id === edit.layer)!.components.push(id);
      return { ok: true, blueprint: bp, created: id, summary: `Composant « ${name} » ajouté` };
    }
    case 'update-component': {
      const c = component(edit.id);
      if (!c) return fail(`Le composant « ${edit.id} » n'existe pas.`);
      if (edit.name !== undefined) {
        const name = cleanName(edit.name);
        const problem = checkName(name, 'au composant');
        if (problem) return fail(problem);
        c.name = name;
      }
      if (edit.paths !== undefined) {
        const paths = cleanPaths(edit.paths);
        const problem = checkPaths(paths);
        if (problem) return fail(problem);
        if (paths.length) c.paths = paths;
        else delete c.paths;
      }
      if (edit.description !== undefined) {
        if (edit.description.trim()) c.description = edit.description.trim();
        else delete c.description;
      }
      if (JSON.stringify(c) === JSON.stringify(input.architecture!.components.find((x) => x.id === edit.id))) return fail('Aucun changement.');
      return { ok: true, blueprint: bp, summary: `Composant « ${c.name} » modifié` };
    }
    case 'move-component': {
      const c = component(edit.id);
      if (!c) return fail(`Le composant « ${edit.id} » n'existe pas.`);
      if (edit.layer && !layer(edit.layer)) return fail(`La couche « ${edit.layer} » n'existe pas.`);
      const arch = bp.architecture!;
      const current = arch.layers.find((l) => l.components.includes(edit.id))?.id ?? null;
      if (current === edit.layer) return fail('Le composant est déjà dans cette couche.');
      for (const l of arch.layers) l.components = l.components.filter((x) => x !== edit.id);
      if (edit.layer) layer(edit.layer)!.components.push(edit.id);
      return { ok: true, blueprint: bp, summary: edit.layer ? `« ${c.name} » déplacé dans « ${layer(edit.layer)!.name} »` : `« ${c.name} » retiré de sa couche` };
    }
    case 'remove-component': {
      const c = component(edit.id);
      if (!c) return fail(`Le composant « ${edit.id} » n'existe pas.`);
      const arch = bp.architecture!;
      arch.components = arch.components.filter((x) => x.id !== edit.id);
      for (const l of arch.layers) l.components = l.components.filter((x) => x !== edit.id);
      const before = bp.relations?.length ?? 0;
      if (bp.relations) bp.relations = bp.relations.filter((r) => r.from !== edit.id && r.to !== edit.id);
      const dropped = before - (bp.relations?.length ?? 0);
      return { ok: true, blueprint: bp, summary: `Composant « ${c.name} » retiré du Blueprint${dropped ? ` avec ${dropped} relation(s)` : ''} (ses fichiers ne sont pas supprimés)` };
    }
    case 'add-layer': {
      const name = cleanName(edit.name);
      const problem = checkName(name, 'à la couche');
      if (problem) return fail(problem);
      const id = freshId('l', name, declaredIds(bp));
      ensureArchitecture(bp).layers.push({ id, name, components: [] });
      return { ok: true, blueprint: bp, created: id, summary: `Couche « ${name} » ajoutée` };
    }
    case 'rename-layer': {
      const l = layer(edit.id);
      if (!l) return fail(`La couche « ${edit.id} » n'existe pas.`);
      const name = cleanName(edit.name);
      const problem = checkName(name, 'à la couche');
      if (problem) return fail(problem);
      if (name === l.name) return fail('Aucun changement.');
      l.name = name;
      return { ok: true, blueprint: bp, summary: `Couche renommée « ${name} »` };
    }
    case 'remove-layer': {
      const l = layer(edit.id);
      if (!l) return fail(`La couche « ${edit.id} » n'existe pas.`);
      if ((bp.relations ?? []).some((r) => r.from === edit.id || r.to === edit.id)) return fail(`Des relations citent « ${l.name} » : retirez-les d'abord.`);
      bp.architecture!.layers = bp.architecture!.layers.filter((x) => x.id !== edit.id);
      return { ok: true, blueprint: bp, summary: `Couche « ${l.name} » retirée (${l.components.length} composant(s) sans couche)` };
    }
    case 'connect': {
      if (!(RELATION_KINDS as readonly string[]).includes(edit.kind)) return fail(`Type de relation inconnu : « ${edit.kind} ».`);
      const ids = declaredIds(bp);
      for (const end of [edit.from, edit.to]) if (!ids.has(end)) return fail(`« ${end} » n'existe pas dans ce Blueprint.`);
      if (edit.from === edit.to) return fail('Un élément ne peut pas être relié à lui-même.');
      if (kindOf(edit.from) === 'layer' || kindOf(edit.to) === 'layer') return fail('Les couches regroupent des composants : reliez plutôt les composants.');
      if ((bp.relations ?? []).some((r) => r.from === edit.from && r.to === edit.to && r.kind === edit.kind)) return fail('Cette relation existe déjà.');
      if (edit.kind === 'depends-on' && dependsOn(bp, edit.to, edit.from)) return fail('Dépendance circulaire : l’autre élément dépend déjà de celui-ci.');
      (bp.relations ??= []).push({ from: edit.from, to: edit.to, kind: edit.kind });
      return { ok: true, blueprint: bp, summary: `Relation ajoutée : ${edit.from} ${RELATION_LABELS[edit.kind]} ${edit.to}` };
    }
    case 'disconnect': {
      const i = (bp.relations ?? []).findIndex((r) => r.from === edit.from && r.to === edit.to && r.kind === edit.kind);
      if (i < 0) return fail('Cette relation n’existe pas.');
      bp.relations!.splice(i, 1);
      return { ok: true, blueprint: bp, summary: `Relation retirée : ${edit.from} ${RELATION_LABELS[edit.kind]} ${edit.to}` };
    }
    case 'change-relation': {
      if (edit.kind === edit.newKind) return fail('Aucun changement.');
      if (!(RELATION_KINDS as readonly string[]).includes(edit.newKind)) return fail(`Type de relation inconnu : « ${edit.newKind} ».`);
      const rel = (bp.relations ?? []).find((r) => r.from === edit.from && r.to === edit.to && r.kind === edit.kind);
      if (!rel) return fail('Cette relation n’existe pas.');
      if ((bp.relations ?? []).some((r) => r.from === edit.from && r.to === edit.to && r.kind === edit.newKind)) return fail('Cette relation existe déjà.');
      if (edit.newKind === 'depends-on' && dependsOn(bp, edit.to, edit.from)) return fail('Dépendance circulaire : l’autre élément dépend déjà de celui-ci.');
      rel.kind = edit.newKind;
      return { ok: true, blueprint: bp, summary: `Relation changée : ${edit.from} ${RELATION_LABELS[edit.newKind]} ${edit.to}` };
    }
  }
}
