import { sha256 } from '@eco/core';
import { parseManifest, type ContractIssue, type ModuleManifestV2 } from './manifest.ts';

/**
 * Modules créés avec Forge Builder (phase 12e, ADR-108) : un dossier `modules/<nom>/` avec
 *   - `module.json` : la fiche (manifeste v2, identifiant `builder.<nom>`) ;
 *   - `index.ts`    : le module (aucun import, sauf les types de `../contract.ts` et ses propres fichiers) ;
 *   - `README.md`   : la notice ;
 *   - `<nom>.test.ts` (au moins un test).
 * Ce fichier est Forge Core : il décide ce qu'un module de Builder a le droit de déclarer et d'écrire.
 */

export const BUILDER_MODULES_DIR = 'modules';
export const BUILDER_PREFIX = 'builder.';
/** Nom de dossier : minuscules, chiffres, tirets ; il devient l'identifiant `builder.<nom>`. */
export const BUILDER_FOLDER = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
/** Le seul fichier extérieur qu'un module peut importer (types seulement). */
export const BUILDER_CONTRACT = '../contract.ts';

export type BuilderFiles = Record<string, string>;

export interface BuilderModuleCheck {
  folder: string;
  id: string;
  manifest: ModuleManifestV2 | null;
  problems: ContractIssue[];
  /** Empreinte du code et de la fiche : une activation vaut pour ce contenu exact. */
  digest: string;
}

const isTest = (name: string) => /\.test\.ts$/.test(name);
const isCode = (name: string) => /\.ts$/.test(name) && !isTest(name);

const SPEC = /(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+|\brequire\s*\(\s*|\bexport\s+\*\s+from\s*)['"]([^'"]+)['"]/gm;

/**
 * Ce qu'un module de Builder n'écrit jamais. Contrôle sur le texte : il attrape les erreurs et
 * les tentatives visibles, il ne remplace ni la relecture, ni la Garde du noyau, ni ton autorisation.
 */
const FORBIDDEN: [RegExp, string][] = [
  [/\beval\s*\(|\bnew\s+Function\s*\(|\bFunction\s*\(\s*['"`]/, 'exécuter du texte comme du code'],
  [/\bimport\s*\(/, 'charger du code à la demande (import dynamique)'],
  [/\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b/, 'accès au réseau'],
  [/\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\bdocument\.cookie\b/, 'stockage hors de son espace (utiliser ctx.storage)'],
  [/@tauri-apps\/|__TAURI|\bipc\b/, 'accès direct au backend du système'],
  [/\bglobalThis\b|\bwindow\s*\.\s*(parent|top|opener)\b|\bpostMessage\s*\(/, 'sortir de son contexte'],
  [/\bprocess\s*\.\s*(env|exit)|\bchild_process\b|['"]node:/, 'accès au système'],
];

const issue = (path: string, message: string): ContractIssue => ({ path, message });

/** Imports autorisés dans le code d'un module : ses propres fichiers, et les types du contrat. */
function importProblems(name: string, text: string): ContractIssue[] {
  const out: ContractIssue[] = [];
  for (const m of text.matchAll(SPEC)) {
    const spec = m[1]!;
    const statement = text.slice(Math.max(0, text.lastIndexOf('\n', m.index) + 1), m.index + m[0].length);
    if (spec === BUILDER_CONTRACT) {
      if (!/^\s*(import|export)\s+type\b/.test(statement)) out.push(issue(name, `« ${BUILDER_CONTRACT} » s’importe avec « import type » seulement`));
      continue;
    }
    if (/^\.\/[a-z0-9][a-z0-9._-]*\.ts$/.test(spec) && !isTest(spec.slice(2))) continue;
    out.push(issue(name, `import interdit : « ${spec} » (un module de Builder n’importe que ses propres fichiers et les types de ${BUILDER_CONTRACT})`));
  }
  return out;
}

/** Empreinte stable du dossier : fiche et code (pas la notice ni les tests). */
export function builderDigest(files: BuilderFiles): string {
  const names = Object.keys(files)
    .filter((n) => n === 'module.json' || isCode(n))
    .sort();
  return sha256(['forge-builder-module/1', ...names.map((n) => `${n}\t${sha256(files[n]!)}`)].join('\n') + '\n');
}

/** Vérifie un dossier `modules/<folder>/` ; `files` : nom relatif au dossier → contenu. */
export function checkBuilderModule(folder: string, files: BuilderFiles): BuilderModuleCheck {
  const id = `${BUILDER_PREFIX}${folder}`;
  const problems: ContractIssue[] = [];
  const at = (name: string) => `${BUILDER_MODULES_DIR}/${folder}/${name}`;
  if (!BUILDER_FOLDER.test(folder)) problems.push(issue(at(''), 'nom de dossier : 3 à 32 caractères, minuscules, chiffres et tirets'));

  for (const name of Object.keys(files)) {
    if (name.includes('/')) problems.push(issue(at(name), 'pas de sous-dossier dans un module de Builder'));
    else if (!/^[a-z0-9][a-z0-9._-]*$/i.test(name)) problems.push(issue(at(name), 'nom de fichier invalide'));
  }

  let manifest: ModuleManifestV2 | null = null;
  const raw = files['module.json'];
  if (raw === undefined) problems.push(issue(at('module.json'), 'fiche manquante'));
  else {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      problems.push(issue(at('module.json'), 'JSON invalide'));
    }
    if (json !== undefined) {
      if (typeof json !== 'object' || json === null || (json as { manifestVersion?: unknown }).manifestVersion !== 2) {
        problems.push(issue(at('module.json'), 'manifeste v2 attendu (« manifestVersion »: 2)'));
      } else {
        const r = parseManifest(json);
        if (!r.ok) problems.push(...r.error.map((e) => issue(`${at('module.json')} › ${e.path}`, e.message)));
        else manifest = r.value;
      }
    }
  }

  if (manifest) {
    const p = (field: string, message: string) => problems.push(issue(`${at('module.json')} › ${field}`, message));
    if (manifest.id !== id) p('id', `doit être « ${id} » (le nom du dossier)`);
    if (manifest.kind && manifest.kind !== 'module' && manifest.kind !== 'tool') p('kind', '« module » ou « tool »');
    if (manifest.parent && !manifest.parent.startsWith(BUILDER_PREFIX)) p('parent', 'seulement un autre module de Builder');
    if (!manifest.apps || manifest.apps.length !== 1 || manifest.apps[0] !== 'forge') p('apps', 'doit être ["forge"]');
    for (const dep of Object.keys(manifest.dependencies)) {
      if (!dep.startsWith(BUILDER_PREFIX)) p('dependencies', `« ${dep} » : un module de Builder ne dépend que d’autres modules de Builder`);
    }
    if (manifest.permissions.length > 0) p('permissions', 'un module de Builder ne demande aucune permission (première version, ADR-108)');
    for (const c of manifest.contract.consumes) {
      if (!(c in manifest.dependencies)) p('contract.consumes', `« ${c} » n’est pas une dépendance déclarée`);
    }
    if (manifest.signature) p('signature', 'un module de Builder n’est pas signé : il est relu et éprouvé par Forge Lab');
    if (manifest.docs !== at('README.md')) p('docs', `doit être « ${at('README.md')} »`);
    if (manifest.tests.length === 0) p('tests', 'au moins un test');
    for (const t of manifest.tests) {
      const name = t.startsWith(at('')) ? t.slice(at('').length) : null;
      if (!name || !isTest(name) || name.includes('/')) p('tests', `« ${t} » : un fichier « ${at('…')}.test.ts »`);
      else if (files[name] === undefined) p('tests', `« ${t} » est introuvable`);
    }
  }

  if (!files['README.md']?.trim()) problems.push(issue(at('README.md'), 'notice manquante ou vide'));
  if (files['index.ts'] === undefined) problems.push(issue(at('index.ts'), 'code du module manquant'));
  for (const [name, text] of Object.entries(files)) {
    if (!isCode(name)) continue;
    problems.push(...importProblems(at(name), text));
    for (const [re, why] of FORBIDDEN) if (re.test(text)) problems.push(issue(at(name), `interdit dans un module de Builder : ${why}`));
  }
  return { folder, id, manifest, problems, digest: builderDigest(files) };
}

export interface NewBuilderModuleInput {
  folder: string;
  name: string;
  description: string;
  icon?: string;
}

const quote = (s: string) => JSON.stringify(s);

/** Les fichiers d'un nouveau module, prêts à être mis dans le brouillon (chemins depuis la racine du dépôt). */
export function newBuilderModule(input: NewBuilderModuleInput): Record<string, string> {
  const folder = input.folder.trim();
  if (!BUILDER_FOLDER.test(folder)) throw new Error('Nom du dossier : 3 à 32 caractères, minuscules, chiffres et tirets (ex. « minuteur »).');
  const name = input.name.trim() || folder;
  const description = input.description.trim() || name;
  const id = `${BUILDER_PREFIX}${folder}`;
  const dir = `${BUILDER_MODULES_DIR}/${folder}`;
  const manifest = {
    manifestVersion: 2,
    id,
    name,
    version: '0.1.0',
    description,
    kind: 'module',
    apps: ['forge'],
    dependencies: {},
    tags: ['builder'],
    icon: input.icon?.trim() || '🧩',
    permissions: [],
    config: { schema: { type: 'object', properties: {}, additionalProperties: false }, defaults: {} },
    contract: { provides: [id], consumes: [] },
    docs: `${dir}/README.md`,
    tests: [`${dir}/${folder}.test.ts`],
    compatibility: { core: '^0.1.0', platforms: ['web', 'linux', 'windows', 'android'] },
  };
  const index = `import type { BuilderModule } from ${quote(BUILDER_CONTRACT)};

/** ${name} : ${description} */
export interface Api {
  /** Compte une utilisation et renvoie le total. */
  compter(): Promise<number>;
}

const module: BuilderModule<Api> = {
  setup(ctx) {
    ctx.log('prêt');
    return {
      async compter() {
        const total = Number((await ctx.storage.get('total')) ?? 0) + 1;
        await ctx.storage.set('total', total);
        ctx.emit('compte', { total });
        return total;
      },
    };
  },
};

export default module;
`;
  const test = `import { describe, expect, it } from 'vitest';
import { testContext } from ${quote(BUILDER_CONTRACT)};
import module from './index.ts';

describe(${quote(name)}, () => {
  it('compte et garde le total dans son propre stockage', async () => {
    const ctx = testContext(${quote(id)});
    const api = await module.setup(ctx);
    expect(await api.compter()).toBe(1);
    expect(await api.compter()).toBe(2);
    expect(ctx.events).toEqual([
      { event: ${quote(`${id}:compte`)}, payload: { total: 1 } },
      { event: ${quote(`${id}:compte`)}, payload: { total: 2 } },
    ]);
  });
});
`;
  const readme = `# ${manifest.icon} ${name}

${description}

- Identifiant : \`${id}\`
- Créé avec Forge Builder. Il démarre **désactivé** : son activation te sera demandée (« Activer un module créé avec Forge »).
- Ce qu'il peut faire : garder ses données dans son propre stockage, émettre des messages \`${id}:…\`, écouter les siens.
- Ce qu'il ne peut pas faire : accéder au réseau, aux fichiers, aux autres modules de Forge ou à tes secrets.

## Utilisation

Décris ici ce que fait le module et comment s'en servir.
`;
  return {
    [`${dir}/module.json`]: `${JSON.stringify(manifest, null, 2)}\n`,
    [`${dir}/index.ts`]: index,
    [`${dir}/${folder}.test.ts`]: test,
    [`${dir}/README.md`]: readme,
  };
}
