/**
 * Zones de Forge (dogfooding, phase 12) : ce que Forge a le droit de modifier en lui-même.
 *
 *   - Builder : les outils de création (interface, studios, agents, domaine, futurs modules).
 *     Forge peut y proposer des changements, toujours soumis à l'approbation humaine.
 *   - Core : le moteur, la gestion des modules, la sécurité, les sauvegardes, les versions,
 *     et le moteur de Forge Lab (l'arbitre qui juge les changements). Forge ne le modifie jamais.
 *
 * Règle de base : un chemin est Core sauf s'il est explicitement dans Builder. Un fichier inconnu,
 * un nouveau dossier, un chemin mal formé ou une autre marque (Hope, Boreal) est donc protégé.
 *
 * Ce fichier ne dépend de rien et n'utilise que du TypeScript « effaçable » : la garde GitHub
 * l'exécute tel quel avec Node, depuis la branche main, sans installer de dépendances.
 */

export type Zone = 'core' | 'builder';

export interface ZoneMap {
  format: 1;
  /** Ce que Forge peut modifier : « dossier/ » (tout son contenu) ou « chemin/exact.ext ». Respecte la casse. */
  builder: string[];
  /**
   * Toujours Core, même à l'intérieur d'un dossier Builder : « chemin/exact.ext », « dossier/ » ou « ** /nom »
   * (ce nom de fichier à n'importe quelle profondeur). Comparé sans tenir compte de la casse, pour qu'une
   * variante (« security.md ») ne puisse pas remplacer le fichier protégé sur un disque insensible à la casse.
   */
  protect: string[];
  /** Qui est « Forge » pour la garde GitHub. */
  guard: { forgeBranches: string[]; forgeAuthors: string[] };
}

export interface ZoneVerdict {
  path: string;
  zone: Zone;
  reason: string;
}

/** Un changement de fichier ; `previousPath` pour un renommage (les deux chemins doivent être autorisés). */
export interface FileChange {
  path: string;
  previousPath?: string;
}

// ── Chemins ──────────────────────────────────────────────────────────────────

/** Raison pour laquelle un chemin est refusé, ou null s'il est bien formé (relatif, « / », sans « . » ni « .. »). */
export function pathProblem(path: string): string | null {
  if (typeof path !== 'string' || path.length === 0) return 'chemin vide';
  if (path.length > 4096) return 'chemin trop long';
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return 'caractère interdit dans le chemin';
  if (path.startsWith('/')) return 'chemin absolu';
  for (const seg of path.split('/')) {
    if (seg === '') return 'segment vide dans le chemin';
    if (seg === '.' || seg === '..') return 'segment « . » ou « .. » dans le chemin';
    if (/[. ]$/.test(seg)) return 'segment terminé par un point ou une espace';
    if (seg.toLowerCase() === '.git') return 'dossier .git';
  }
  return null;
}

function patternProblem(pattern: string): string | null {
  if (typeof pattern !== 'string') return 'motif non textuel';
  const body = pattern.startsWith('**/') ? pattern.slice(3) : pattern.endsWith('/') ? pattern.slice(0, -1) : pattern;
  if (pattern.startsWith('**/') && body.includes('/')) return `« ${pattern} » : après « **/ », un seul nom de fichier`;
  if (body.includes('*')) return `« ${pattern} » : seuls « dossier/ », « chemin exact » et « **/nom » sont acceptés`;
  const p = pathProblem(body);
  return p ? `« ${pattern} » : ${p}` : null;
}

function matches(pattern: string, path: string, ignoreCase: boolean): boolean {
  const pat = ignoreCase ? pattern.toLowerCase() : pattern;
  const p = ignoreCase ? path.toLowerCase() : path;
  if (pat.startsWith('**/')) {
    const name = pat.slice(3);
    return p === name || p.endsWith(`/${name}`);
  }
  if (pat.endsWith('/')) return p.startsWith(pat);
  return p === pat;
}

// ── Carte des zones ──────────────────────────────────────────────────────────

const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Lit et vérifie forge.zones.json. Lève une erreur claire si la carte est invalide (la garde refuse alors tout). */
export function parseZoneMap(input: unknown): ZoneMap {
  const o = input as Record<string, unknown> | null;
  if (!o || typeof o !== 'object') throw new Error('carte des zones : objet attendu');
  if (o['format'] !== 1) throw new Error('carte des zones : format 1 attendu');
  const guard = o['guard'] as Record<string, unknown> | undefined;
  if (!isStringList(o['builder']) || !isStringList(o['protect'])) throw new Error('carte des zones : « builder » et « protect » doivent être des listes de chemins');
  if (!guard || !isStringList(guard['forgeBranches']) || !isStringList(guard['forgeAuthors'])) {
    throw new Error('carte des zones : « guard.forgeBranches » et « guard.forgeAuthors » doivent être des listes');
  }
  if (guard['forgeBranches'].length === 0) throw new Error('carte des zones : au moins un préfixe de branche Forge est requis');
  for (const pattern of [...o['builder'], ...o['protect']]) {
    const problem = patternProblem(pattern);
    if (problem) throw new Error(`carte des zones : ${problem}`);
  }
  for (const pattern of o['builder']) {
    if (pattern.startsWith('**/')) throw new Error(`carte des zones : « ${pattern} » : Builder n'accepte que des chemins précis`);
  }
  return {
    format: 1,
    builder: [...o['builder']],
    protect: [...o['protect']],
    guard: { forgeBranches: [...guard['forgeBranches']], forgeAuthors: [...guard['forgeAuthors']] },
  };
}

/** Zone d'un chemin du dépôt. */
export function zoneOf(path: string, map: ZoneMap): ZoneVerdict {
  const problem = pathProblem(path);
  if (problem) return { path, zone: 'core', reason: problem };
  const shielded = map.protect.find((p) => matches(p, path, true));
  if (shielded) return { path, zone: 'core', reason: `fichier protégé (${shielded})` };
  if (map.builder.some((p) => matches(p, path, false))) return { path, zone: 'builder', reason: 'Forge Builder' };
  return { path, zone: 'core', reason: 'hors de Builder : protégé par défaut' };
}

/** Les changements qui touchent le Core (vide si tout est dans Builder). Un renommage vérifie les deux chemins. */
export function coreChanges(changes: readonly FileChange[], map: ZoneMap): ZoneVerdict[] {
  const out: ZoneVerdict[] = [];
  for (const c of changes) {
    for (const p of c.previousPath !== undefined && c.previousPath !== c.path ? [c.previousPath, c.path] : [c.path]) {
      const v = zoneOf(p, map);
      if (v.zone === 'core') out.push(v);
    }
  }
  return out;
}

// ── Garde GitHub ─────────────────────────────────────────────────────────────

export interface PullRequestInfo {
  headRef: string;
  author: string;
  /** La demande vient d'une copie du dépôt (« fork ») ou d'un dépôt supprimé. */
  fromFork: boolean;
  /** Nombre de fichiers annoncé par GitHub, pour détecter une liste incomplète. */
  changedFiles: number;
}

export interface GuardDecision {
  /** La demande vient de Forge (ou d'un fork) : le Core lui est interdit. */
  strict: boolean;
  ok: boolean;
  /** Fichiers Core touchés (bloquants si strict, à relire par un humain sinon). */
  core: ZoneVerdict[];
  problems: string[];
}

/** Décision de la garde du noyau pour une demande de fusion. */
export function guardDecision(map: ZoneMap, pr: PullRequestInfo, changes: readonly FileChange[]): GuardDecision {
  const strict =
    pr.fromFork ||
    map.guard.forgeAuthors.some((a) => a.toLowerCase() === pr.author.toLowerCase()) ||
    map.guard.forgeBranches.some((prefix) => pr.headRef.startsWith(prefix));
  const core = coreChanges(changes, map);
  const problems: string[] = [];
  if (changes.length < pr.changedFiles) problems.push(`liste des fichiers incomplète (${changes.length} sur ${pr.changedFiles})`);
  if (strict && core.length) problems.push(`${core.length} fichier(s) du Core modifié(s) par une demande venant de Forge`);
  return { strict, ok: !strict || problems.length === 0, core, problems };
}
