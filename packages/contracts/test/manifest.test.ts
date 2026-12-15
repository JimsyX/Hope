import { describe, expect, expectTypeOf, it } from 'vitest';
import { createKernel, MemoryStorage, type ModuleManifest } from '@eco/core';
import {
  ModuleManifestV1Schema,
  ModuleManifestV2Schema,
  manifestJsonSchema,
  parseManifest,
  upgradeManifest,
  type ModuleManifestV1,
  type ModuleManifestV2,
} from '../src/index.ts';

const valid: ModuleManifestV1 = {
  id: 'demo.base',
  name: 'Base',
  version: '1.0.0',
  dependencies: { 'demo.other': '^1.0.0' },
};

describe('contrat ModuleManifest — compatibilité avec l’existant', () => {
  it('le type v1 est exactement celui du cœur', () => {
    expectTypeOf<ModuleManifestV1>().toEqualTypeOf<ModuleManifest>();
    // Un manifeste v2 reste utilisable partout où le cœur attend un manifeste.
    expectTypeOf<ModuleManifestV2>().toExtend<ModuleManifest>();
  });

  it('un module au manifeste v2 s’active dans le noyau actuel', async () => {
    const manifest: ModuleManifest = upgradeManifest(valid, { core: '^0.1.0' });
    const k = createKernel({
      app: 'shared',
      storage: new MemoryStorage(),
      modules: [
        { manifest: { id: 'demo.other', name: 'Autre', version: '1.2.0' }, setup: () => ({}) },
        { manifest, setup: () => ({ ok: true }) },
      ],
    });
    await k.start({ activate: ['demo.base'] });
    expect(k.registry.api<{ ok: boolean }>('demo.base').ok).toBe(true);
  });
});

describe('contrat ModuleManifest — refus', () => {
  const issues = (input: unknown) => {
    const r = parseManifest(input);
    return r.ok ? [] : r.error;
  };

  it('refuse une version ou une plage illisible', () => {
    expect(issues({ ...valid, version: '1.0' })[0]?.path).toBe('version');
    expect(issues({ ...valid, dependencies: { 'demo.other': 'latest' } })[0]?.path).toBe('dependencies.demo.other');
  });

  it('refuse un identifiant mal formé et une dépendance sur soi-même', () => {
    expect(issues({ ...valid, id: 'Demo Base' })[0]?.path).toBe('id');
    expect(issues({ ...valid, dependencies: { 'demo.base': '^1.0.0' } })[0]?.message).toMatch(/lui-même/);
  });

  it('refuse les champs inconnus (aucune permission cachée)', () => {
    expect(issues({ ...valid, permisions: [] })[0]?.message).toBeTruthy();
    const v2 = upgradeManifest(valid);
    expect(ModuleManifestV2Schema.safeParse({ ...v2, extra: true }).success).toBe(false);
  });

  it('refuse une permission inconnue ou sans raison', () => {
    const v2 = upgradeManifest(valid);
    expect(parseManifest({ ...v2, permissions: [{ kind: 'root', reason: 'tout faire' }] }).ok).toBe(false);
    expect(parseManifest({ ...v2, permissions: [{ kind: 'fs.delete', reason: '' }] }).ok).toBe(false);
    expect(parseManifest({ ...v2, permissions: [{ kind: 'fs.delete', reason: 'nettoyer le cache' }] }).ok).toBe(true);
  });

  it('exige au moins une plateforme et une signature bien formée', () => {
    const v2 = upgradeManifest(valid);
    expect(parseManifest({ ...v2, compatibility: { ...v2.compatibility, platforms: [] } }).ok).toBe(false);
    expect(parseManifest({ ...v2, signature: 'pas une signature' }).ok).toBe(false);
    expect(parseManifest({ ...v2, signature: 'ed25519:QUJDRA==' }).ok).toBe(true);
  });
});

describe('contrat ModuleManifest — JSON Schema', () => {
  it('exporte un JSON Schema utilisable par des outils externes', () => {
    const s = manifestJsonSchema() as { type?: string; required?: string[]; properties?: Record<string, { const?: unknown }> };
    expect(s.type).toBe('object');
    expect(s.required).toEqual(expect.arrayContaining(['manifestVersion', 'id', 'version', 'permissions', 'compatibility']));
    expect(s.properties?.manifestVersion?.const).toBe(2);
  });
});
