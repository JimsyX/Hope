import { transform } from 'sucrase';

/**
 * Résolution des `import` du code isolé. Seuls les fichiers fournis au moteur sont accessibles,
 * par des chemins relatifs qui restent dans le projet. Réseau, modules du système et paquets
 * externes sont refusés : rien n'est téléchargé ni installé.
 */

export const TEST_MODULE = 'forge:test';
const TEST_ALIASES = new Set(['vitest', '@forge/test', TEST_MODULE, 'node:test']);
const EXTENSIONS = ['', '.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs', '/index.ts', '/index.tsx', '/index.js', '/index.mjs'];

export class ModuleRefused extends Error {
  override name = 'ModuleRefused';
}

const dirname = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');

/** Chemin du projet à partir d'un chemin relatif ; null s'il sort du projet. */
export function joinPath(base: string, relative: string): string | null {
  const parts = base ? base.split('/') : [];
  for (const seg of relative.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join('/');
}

/**
 * Nom canonique d'un module demandé depuis `base` (un fichier du projet, ou « forge:… »).
 * Lève ModuleRefused, avec une explication, pour tout ce qui n'est pas un fichier fourni.
 */
export function resolveModule(base: string, requested: string, files: Record<string, string>): string {
  if (TEST_ALIASES.has(requested)) return TEST_MODULE;
  if (/^[a-z][a-z0-9+.-]*:/i.test(requested)) {
    throw new ModuleRefused(`« ${requested} » : le Runtime n’a ni réseau ni accès au système.`);
  }
  if (requested.startsWith('/')) throw new ModuleRefused(`« ${requested} » : utilisez un chemin relatif (./…) à l’intérieur du projet.`);
  if (!requested.startsWith('./') && !requested.startsWith('../')) {
    throw new ModuleRefused(`« ${requested} » : paquet externe non disponible dans le Runtime (rien n’est installé ni téléchargé).`);
  }
  const from = base.startsWith('forge:') ? '' : dirname(base);
  const joined = joinPath(from, requested);
  if (joined === null || joined === '') throw new ModuleRefused(`« ${requested} » sort du projet.`);
  for (const ext of EXTENSIONS) {
    const candidate = joined + ext;
    if (candidate in files) return candidate;
  }
  throw new ModuleRefused(`« ${requested} » (depuis ${base}) : fichier introuvable ou non accessible au code exécuté.`);
}

/** Retire les types TypeScript (sans rien exécuter). */
export function toJavaScript(path: string, source: string): string {
  const ts = /\.(ts|mts|cts|tsx)$/.test(path);
  const jsx = /\.(tsx|jsx)$/.test(path);
  if (!ts && !jsx) return source;
  return transform(source, {
    transforms: [...(ts ? (['typescript'] as const) : []), ...(jsx ? (['jsx'] as const) : [])],
    filePath: path,
    disableESTransforms: true,
    preserveDynamicImport: true,
    keepUnusedImports: false,
    production: true,
  }).code;
}
