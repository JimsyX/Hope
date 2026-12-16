/** Chemins de fichiers d'un projet : relatifs, avec « / », sans sortie du projet. */

export const MAX_FILE_BYTES = 1024 * 1024;
export const MAX_FILES = 2000;
const SEGMENT = /^[\p{L}\p{N} ._()+-]+$/u;
const RESERVED = new Set(['.git', 'node_modules', '.forge']);

/** Nettoie un chemin saisi (« \\ » → « / », espaces et « / » superflus). */
export function normalizePath(input: string): string {
  return input
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/{2,}/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/$/, '');
}

/** Renvoie la raison du refus, ou null si le chemin est acceptable. */
export function pathProblem(path: string): string | null {
  if (!path) return 'nom de fichier vide';
  if (path.length > 200) return 'chemin trop long (200 caractères au plus)';
  if (path.startsWith('/') || /^[a-zA-Z]:/.test(path)) return 'le chemin doit être relatif au projet';
  const parts = path.split('/');
  if (parts.length > 12) return 'trop de dossiers imbriqués';
  for (const p of parts) {
    if (p === '.' || p === '..') return 'le chemin ne peut pas sortir du projet';
    if (RESERVED.has(p)) return `« ${p} » est réservé`;
    if (!SEGMENT.test(p) || p.trim() !== p) return `nom non valable : « ${p} »`;
  }
  return null;
}

export function assertPath(input: string): string {
  const path = normalizePath(input);
  const problem = pathProblem(path);
  if (problem) throw new Error(`Chemin refusé (${input}) : ${problem}.`);
  return path;
}

const LANGUAGES: [RegExp, string][] = [
  [/\.(ts|mts|cts)$/i, 'typescript'],
  [/\.tsx$/i, 'typescript'],
  [/\.(js|mjs|cjs|jsx)$/i, 'javascript'],
  [/\.json$/i, 'json'],
  [/\.(md|markdown)$/i, 'markdown'],
  [/\.css$/i, 'css'],
  [/\.(html|htm)$/i, 'html'],
  [/\.rs$/i, 'rust'],
  [/\.toml$/i, 'ini'],
  [/\.(ya?ml)$/i, 'yaml'],
  [/\.py$/i, 'python'],
];

/** Langage d'un fichier, pour la coloration (« plaintext » par défaut). */
export function languageFor(path: string): string {
  return LANGUAGES.find(([re]) => re.test(path))?.[1] ?? 'plaintext';
}
