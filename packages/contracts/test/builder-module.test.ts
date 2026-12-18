import { describe, expect, it } from 'vitest';
import { builderDigest, checkBuilderModule, newBuilderModule, type BuilderFiles } from '../src/index.ts';

const base = (): BuilderFiles => {
  const files = newBuilderModule({ folder: 'minuteur', name: 'Minuteur', description: 'Compte le temps de concentration.', icon: '⏱️' });
  return Object.fromEntries(Object.entries(files).map(([p, c]) => [p.replace('modules/minuteur/', ''), c]));
};
const withManifest = (files: BuilderFiles, patch: Record<string, unknown>): BuilderFiles => ({
  ...files,
  'module.json': JSON.stringify({ ...JSON.parse(files['module.json']!), ...patch }),
});
const messages = (folder: string, files: BuilderFiles) => checkBuilderModule(folder, files).problems.map((p) => `${p.path} : ${p.message}`);

describe('Modules créés avec Forge Builder : la fiche et le code', () => {
  it('le modèle de « Nouveau module » est accepté tel quel', () => {
    const files = newBuilderModule({ folder: 'minuteur', name: 'Minuteur', description: 'Compte le temps.' });
    expect(Object.keys(files).sort()).toEqual(['modules/minuteur/README.md', 'modules/minuteur/index.ts', 'modules/minuteur/minuteur.test.ts', 'modules/minuteur/module.json']);
    const r = checkBuilderModule('minuteur', base());
    expect(r.problems).toEqual([]);
    expect(r.id).toBe('builder.minuteur');
    expect(r.manifest?.permissions).toEqual([]);
  });

  it('refuse un nom de dossier invalide, dans le modèle comme à la vérification', () => {
    expect(() => newBuilderModule({ folder: 'Mon Module', name: 'x', description: 'y' })).toThrow(/Nom du dossier/);
    expect(messages('A', base()).join('\n')).toMatch(/nom de dossier/);
  });

  it('l’identifiant doit être « builder.<dossier> », pour l’application Forge seulement', () => {
    expect(messages('minuteur', withManifest(base(), { id: 'forge.core' })).join('\n')).toMatch(/id : doit être « builder\.minuteur »/);
    expect(messages('minuteur', withManifest(base(), { apps: ['forge', 'hope'] })).join('\n')).toMatch(/apps/);
  });

  it('aucune permission, aucune dépendance hors de Builder, aucune signature', () => {
    const all = messages('minuteur', withManifest(base(), {
      permissions: [{ kind: 'system.exec', reason: 'lancer un programme' }],
      dependencies: { 'forge.core': '^1.0.0' },
      signature: 'ed25519:abc',
    })).join('\n');
    expect(all).toMatch(/ne demande aucune permission/);
    expect(all).toMatch(/ne dépend que d’autres modules de Builder/);
    expect(all).toMatch(/n’est pas signé/);
    expect(messages('minuteur', withManifest(base(), { dependencies: { 'builder.autre': '^0.1.0' } }))).toEqual([]);
  });

  it('une fiche illisible, sans manifeste v2, ou incomplète est refusée', () => {
    expect(messages('minuteur', { ...base(), 'module.json': '{' }).join('\n')).toMatch(/JSON invalide/);
    expect(messages('minuteur', { ...base(), 'module.json': '{"id":"builder.minuteur"}' }).join('\n')).toMatch(/manifeste v2/);
    const { 'README.md': _r, 'minuteur.test.ts': _t, ...rest } = base();
    const all = messages('minuteur', rest).join('\n');
    expect(all).toMatch(/notice manquante/);
    expect(all).toMatch(/introuvable/);
    expect(messages('minuteur', withManifest(base(), { tests: [] })).join('\n')).toMatch(/au moins un test/);
    expect(messages('minuteur', withManifest(base(), { docs: 'docs/SECURITY.md' })).join('\n')).toMatch(/docs/);
  });

  it('le code n’importe que ses propres fichiers et les types du contrat', () => {
    const code = (text: string) => messages('minuteur', { ...base(), 'index.ts': text }).join('\n');
    expect(code(`import type { BuilderModule } from '../contract.ts';\nimport { aide } from './aide.ts';\nexport default {} as BuilderModule;`)).toBe('');
    expect(code(`import { testContext } from '../contract.ts';`)).toMatch(/import type/);
    expect(code(`import { Control } from '@eco/control';`)).toMatch(/import interdit : « @eco\/control »/);
    expect(code(`import x from '../../apps/forge-web/src/desktop.ts';`)).toMatch(/import interdit/);
    expect(code(`export * from '../autre/index.ts';`)).toMatch(/import interdit/);
    expect(code(`import { a } from './minuteur.test.ts';`)).toMatch(/import interdit/);
  });

  it('ni réseau, ni stockage du navigateur, ni exécution de texte, ni backend', () => {
    const code = (text: string) => messages('minuteur', { ...base(), 'aide.ts': text }).join('\n');
    expect(code('fetch("https://exemple.org")')).toMatch(/réseau/);
    expect(code('new WebSocket(url)')).toMatch(/réseau/);
    expect(code('localStorage.getItem("x")')).toMatch(/stockage/);
    expect(code('eval("1+1")')).toMatch(/texte comme du code/);
    expect(code('await import("./x.ts")')).toMatch(/import dynamique/);
    expect(code('window.__TAURI_INTERNALS__')).toMatch(/backend/);
    expect(code('globalThis.x = 1')).toMatch(/sortir de son contexte/);
    // Les tests du module peuvent importer ce qu'il faut pour tester : ils ne sont pas embarqués comme code.
    expect(messages('minuteur', { ...base(), 'minuteur.test.ts': `import { testContext } from '../contract.ts';\nimport { describe } from 'vitest';` })).toEqual([]);
  });

  it('pas de sous-dossier, pas de nom de fichier étrange', () => {
    expect(messages('minuteur', { ...base(), 'sous/a.ts': '' }).join('\n')).toMatch(/sous-dossier/);
  });

  it('l’empreinte couvre la fiche et le code, pas la notice ni les tests', () => {
    const files = base();
    const d = builderDigest(files);
    expect(d).toMatch(/^[0-9a-f]{64}$/);
    expect(builderDigest({ ...files, 'README.md': 'autre' })).toBe(d);
    expect(builderDigest({ ...files, 'minuteur.test.ts': 'autre' })).toBe(d);
    expect(builderDigest({ ...files, 'index.ts': `${files['index.ts']}\n` })).not.toBe(d);
    expect(builderDigest({ ...files, 'module.json': files['module.json']!.replace('0.1.0', '0.1.1') })).not.toBe(d);
    expect(builderDigest({ ...files, 'aide.ts': '' })).not.toBe(d);
  });
});
