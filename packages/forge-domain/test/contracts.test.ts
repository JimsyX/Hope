import { describe, expect, it } from 'vitest';
import { ModuleManifestV1Schema, parseManifest } from '@eco/contracts';
import { BUILTIN_RELEASES, MANIFESTS } from '../src/index.ts';

// Les manifestes réels de Forge respectent les contrats de @eco/contracts.
describe('Forge — contrats des manifestes', () => {
  it('les 17 manifestes de Forge respectent le contrat v1', () => {
    const all = Object.values(MANIFESTS);
    expect(all).toHaveLength(17);
    for (const m of all) {
      const r = ModuleManifestV1Schema.safeParse(m);
      expect(r.success, `${m.id} : ${r.error?.message}`).toBe(true);
    }
  });

  it('les manifestes livrés dans les mises à jour respectent le contrat', () => {
    const withManifest = BUILTIN_RELEASES.flatMap((r) => {
      const p = r.payload as { manifest?: unknown } | undefined;
      return p?.manifest ? [p.manifest] : [];
    });
    expect(withManifest.length).toBeGreaterThan(0);
    for (const m of withManifest) expect(ModuleManifestV1Schema.safeParse(m).success).toBe(true);
  });

  it('chaque manifeste de Forge migre en v2 valide, avec des valeurs prudentes', () => {
    for (const m of Object.values(MANIFESTS)) {
      const r = parseManifest(m);
      expect(r.ok, m.id).toBe(true);
      if (!r.ok) continue;
      expect(r.value.manifestVersion).toBe(2);
      expect(r.value.permissions).toEqual([]); // aucune permission accordée par défaut
      expect(r.value.compatibility.platforms).toEqual(['web']); // seulement ce qui est vérifié
      expect(r.value.contract.consumes).toEqual(Object.keys(m.dependencies ?? {}));
    }
  });

});
