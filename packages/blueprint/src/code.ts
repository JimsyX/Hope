import { satisfies } from '@eco/core';
import type { BlueprintV1 } from '@eco/contracts';
import { globToRegExp, isGlob } from './glob.ts';
import { report, type Issue, type Report } from './validate.ts';

/**
 * Accès en lecture au code d'un projet. Implémentations : Node (node.ts), Tauri (desktop),
 * ou en mémoire (tests, web). Les chemins sont relatifs à la racine du projet, avec « / ».
 */
export interface CodeProbe {
  /** Tous les fichiers du projet (hors dépendances et fichiers générés). */
  files(): Promise<string[]>;
  readText(path: string): Promise<string | null>;
}

export interface CodeCheckOptions {
  /** Versions des modules Forge installés, pour vérifier `modules[].version`. */
  installedModules?: Record<string, string>;
  /** Dossiers de code dont chaque fichier devrait appartenir à un composant (ex. ['core/src']). */
  sourceRoots?: string[];
}

const SOURCE = /\.(ts|tsx|js|jsx|rs|py|go|vue|svelte)$/;

/** Niveau 3 : le Blueprint correspond-il au code réel ? */
export async function checkCode(bp: BlueprintV1, probe: CodeProbe, options: CodeCheckOptions = {}): Promise<Report> {
  const issues: Issue[] = [];
  const files = await probe.files();
  const fileSet = new Set(files);
  const matches = (pattern: string) => (isGlob(pattern) ? files.filter((f) => globToRegExp(pattern).test(f)) : fileSet.has(pattern) ? [pattern] : files.filter((f) => f.startsWith(`${pattern.replace(/\/$/, '')}/`)));

  // Chemins des composants et des tests.
  const owned = new Set<string>();
  bp.architecture?.components.forEach((c, i) =>
    c.paths?.forEach((p, j) => {
      const found = matches(p);
      if (!found.length) issues.push({ level: 'error', path: `architecture.components.${i}.paths.${j}`, code: 'code.missing', message: `aucun fichier ne correspond à « ${p} »` });
      found.forEach((f) => owned.add(f));
    }),
  );
  bp.tests?.suites.forEach((s, i) =>
    s.paths.forEach((p, j) => {
      if (!matches(p).length) issues.push({ level: 'error', path: `tests.suites.${i}.paths.${j}`, code: 'code.missing', message: `aucun test ne correspond à « ${p} »` });
    }),
  );

  // Dépendances : la version déclarée doit être celle du manifeste réel.
  const manifests = new Map<string, Record<string, string> | null>();
  const declared = async (manifest: string): Promise<Record<string, string> | null> => {
    if (!manifests.has(manifest)) {
      const text = await probe.readText(manifest);
      manifests.set(manifest, text === null ? null : manifest.endsWith('.toml') ? parseCargo(text) : parsePackageJson(text));
    }
    return manifests.get(manifest)!;
  };
  for (const [i, d] of (bp.dependencies ?? []).entries()) {
    if (d.kind !== 'npm' && d.kind !== 'cargo') continue;
    const manifest = d.manifest ?? (d.kind === 'npm' ? 'package.json' : 'Cargo.toml');
    const deps = await declared(manifest);
    const path = `dependencies.${i}`;
    if (!deps) issues.push({ level: 'error', path: `${path}.manifest`, code: 'code.manifest', message: `manifeste « ${manifest} » introuvable` });
    else if (!(d.name in deps)) issues.push({ level: 'error', path, code: 'code.dependency.absent', message: `« ${d.name} » n'est pas déclaré dans ${manifest}` });
    else if (deps[d.name] !== d.version) {
      issues.push({ level: 'error', path: `${path}.version`, code: 'code.dependency.version', message: `${manifest} déclare « ${deps[d.name]} », le Blueprint « ${d.version} »` });
    }
  }

  // Modules Forge installés dans une version compatible.
  if (options.installedModules) {
    bp.modules?.forEach((m, i) => {
      const installed = options.installedModules![m.ref];
      if (!installed) issues.push({ level: 'error', path: `modules.${i}.ref`, code: 'code.module.absent', message: `module « ${m.ref} » non installé` });
      else if (!satisfies(installed, m.version, true)) {
        issues.push({ level: 'error', path: `modules.${i}.version`, code: 'code.module.version', message: `« ${m.ref} » installé en ${installed}, le Blueprint demande ${m.version}` });
      }
    });
  }

  // Fichiers source qui n'appartiennent à aucun composant.
  for (const root of options.sourceRoots ?? []) {
    const orphans = files.filter((f) => f.startsWith(`${root}/`) && SOURCE.test(f) && !owned.has(f));
    if (orphans.length) {
      issues.push({
        level: 'warning',
        path: 'architecture.components',
        code: 'code.orphan',
        message: `${orphans.length} fichier(s) de ${root} sans composant : ${orphans.slice(0, 5).join(', ')}${orphans.length > 5 ? '…' : ''}`,
      });
    }
  }
  return report(issues, bp);
}

function parsePackageJson(text: string): Record<string, string> | null {
  try {
    const p = JSON.parse(text) as Record<string, Record<string, string> | undefined>;
    return { ...p.peerDependencies, ...p.optionalDependencies, ...p.devDependencies, ...p.dependencies };
  } catch {
    return null;
  }
}

/** Lecture simple des sections [dependencies] d'un Cargo.toml (« nom = "x" » ou « nom = { version = "x" … } »). */
function parseCargo(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  let inDeps = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      inDeps = /^\[(.+\.)?(dev-|build-)?dependencies\]$/.test(line);
      continue;
    }
    if (!inDeps || !line || line.startsWith('#')) continue;
    const m = /^([A-Za-z0-9_-]+)\s*=\s*(?:"([^"]+)"|\{.*?version\s*=\s*"([^"]+)".*\})/.exec(line);
    if (m) out[m[1]!] = (m[2] ?? m[3])!;
  }
  return out;
}

/** Sonde en mémoire : utile pour les tests et pour le web (fichiers d'un projet importé). */
export function memoryProbe(files: Record<string, string>): CodeProbe {
  return {
    files: async () => Object.keys(files).sort(),
    readText: async (p) => files[p] ?? null,
  };
}
