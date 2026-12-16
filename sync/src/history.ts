import { canonicalJson, sha256 } from '@eco/core';

/**
 * L'historique d'un projet (format du dépôt en base d'Evolution) : des commits immuables,
 * identifiés par leur empreinte, et des références (`main`, `staging/…`, `backup/…`).
 *
 * Fusion sans perte : les commits sont réunis (un commit ne change jamais) ; une référence
 * qui a avancé d'un seul côté est avancée ; si la version stable (`main`) a divergé sur les deux
 * appareils, c'est un conflit : l'humain choisit laquelle devient courante, et l'autre est
 * **gardée en sauvegarde** (`backup/sync-…`), visible et restaurable depuis Evolution.
 */
export interface StoredCommit {
  parent: string | null;
  tree: Record<string, string>;
  message: string;
  author: string;
  at: string;
}
export interface HistoryContent {
  refs: Record<string, string>;
  commits: Record<string, StoredCommit>;
}

const HASH = /^[0-9a-f]{64}$/;
const REF = /^(main|staging\/[A-Za-z0-9_.-]{1,120}|backup\/[A-Za-z0-9_.:-]{1,160})$/;
const MAX_COMMITS = 5_000;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Vérifie un historique reçu : chaque commit correspond à son empreinte, chaque référence existe. */
export function validateHistory(content: unknown): string | null {
  if (!isRecord(content) || !isRecord(content.refs) || !isRecord(content.commits)) return 'historique illisible';
  const commits = Object.entries(content.commits);
  if (commits.length > MAX_COMMITS) return `historique trop long (${MAX_COMMITS} versions au plus)`;
  for (const [id, c] of commits) {
    if (!HASH.test(id) || !isRecord(c)) return 'version illisible';
    if (!(c.parent === null || (typeof c.parent === 'string' && c.parent in content.commits))) return `version ${id.slice(0, 8)} : version précédente absente`;
    if (typeof c.message !== 'string' || typeof c.author !== 'string' || typeof c.at !== 'string' || !isRecord(c.tree)) return `version ${id.slice(0, 8)} illisible`;
    if (Object.values(c.tree).some((v) => typeof v !== 'string')) return `version ${id.slice(0, 8)} illisible`;
    const canonical: StoredCommit = { parent: c.parent, tree: c.tree as Record<string, string>, message: c.message, author: c.author, at: c.at };
    if (Object.keys(c).length !== 5 || sha256(canonicalJson(canonical)) !== id) return `version ${id.slice(0, 8)} altérée (empreinte incorrecte)`;
  }
  for (const [name, target] of Object.entries(content.refs)) {
    if (!REF.test(name)) return `référence « ${name.slice(0, 40)} » refusée`;
    if (typeof target !== 'string' || !(target in content.commits)) return `référence « ${name} » vers une version absente`;
  }
  return null;
}

/** Vrai si `ancestor` est `id` ou l'une de ses versions précédentes. */
export function isAncestor(commits: Record<string, StoredCommit>, ancestor: string, id: string): boolean {
  let cur: string | null = id;
  for (let guard = 0; cur && guard <= MAX_COMMITS; guard++) {
    if (cur === ancestor) return true;
    cur = commits[cur]?.parent ?? null;
  }
  return false;
}

export type HistoryMerge = { content: HistoryContent } | { conflict: string; resolutions: { local: HistoryContent; remote: HistoryContent } };

export function mergeHistories(local: HistoryContent, remote: HistoryContent, stamp: string): HistoryMerge {
  const commits = { ...local.commits, ...remote.commits };
  const reach = (ref: string | undefined, id: string) => !!ref && isAncestor(commits, id, ref);
  const lm = local.refs.main;
  const rm = remote.refs.main;

  // Références autres que « main » : réunies (même nom, versions différentes : les deux sont gardées).
  const others: Record<string, string> = {};
  const add = (name: string, id: string) => {
    if (!(name in others)) others[name] = id;
    else if (others[name] !== id) others[`${name}-${id.slice(0, 8)}`] = id;
  };
  for (const [name, id] of Object.entries(local.refs)) if (name !== 'main') add(name, id);
  for (const [name, id] of Object.entries(remote.refs)) if (name !== 'main') add(name, id);

  const withMain = (main: string | undefined, kept?: { id: string; side: string }): HistoryContent => {
    const refs: Record<string, string> = {};
    // Une proposition déjà intégrée à la version stable retenue n'a plus lieu d'être.
    for (const [name, id] of Object.entries(others)) if (!(name.startsWith('staging/') && reach(main, id))) refs[name] = id;
    if (main) refs.main = main;
    if (kept) refs[`backup/sync-${stamp}-${kept.side}-${kept.id.slice(0, 8)}`] = kept.id;
    return { refs, commits };
  };

  if (!lm || !rm || lm === rm) return { content: withMain(lm ?? rm) };
  if (isAncestor(commits, lm, rm)) return { content: withMain(rm) };
  if (isAncestor(commits, rm, lm)) return { content: withMain(lm) };
  return {
    conflict: 'La version stable a changé sur les deux appareils : choisissez celle qui devient courante (l’autre est gardée en sauvegarde).',
    resolutions: { local: withMain(lm, { id: rm, side: 'autre' }), remote: withMain(rm, { id: lm, side: 'ici' }) },
  };
}
