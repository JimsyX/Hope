import { describe, expect, it, vi } from 'vitest';
import { createKernel } from '../src/kernel.ts';
import type { ModuleDefinition } from '../src/registry.ts';
import { MemoryStorage } from '../src/storage.ts';
import { staticSource } from '../src/updates.ts';

const base = (version: string, greet = 'bonjour'): ModuleDefinition<{ greet: () => string; version: string }> => ({
  manifest: { id: 'demo.base', name: 'Base', version },
  setup: () => ({ greet: () => greet, version }),
});

const consumer: ModuleDefinition<{ hello: () => string }> = {
  manifest: { id: 'demo.consumer', name: 'Consommateur', version: '1.0.0', dependencies: { 'demo.base': '^1.0.0' } },
  setup: (ctx) => {
    const b = ctx.use<{ greet: () => string }>('demo.base');
    return { hello: () => `${b.greet()} !` };
  },
};

describe('ModuleRegistry', () => {
  it('active les dépendances en premier et charge à la demande', async () => {
    const load = vi.fn(async () => base('1.0.0'));
    const k = createKernel({
      app: 'shared',
      storage: new MemoryStorage(),
      modules: [consumer, { manifest: base('1.0.0').manifest, load }],
    });
    expect(load).not.toHaveBeenCalled();
    await k.start({ activate: ['demo.consumer'] });
    expect(load).toHaveBeenCalledTimes(1);
    expect(k.registry.api<{ hello: () => string }>('demo.consumer').hello()).toBe('bonjour !');
  });

  it('détecte dépendances manquantes et cycles', () => {
    const k = createKernel({
      app: 'shared',
      storage: new MemoryStorage(),
      modules: [
        { manifest: { id: 'a', name: 'A', version: '1.0.0', dependencies: { b: '*' } }, setup: () => null },
        { manifest: { id: 'b', name: 'B', version: '1.0.0', dependencies: { a: '*' } }, setup: () => null },
        { manifest: { id: 'c', name: 'C', version: '1.0.0', dependencies: { z: '^1.0.0' } }, setup: () => null },
      ],
    });
    const kinds = k.registry.validate().map((p) => p.kind).sort();
    expect(kinds).toEqual(['cycle', 'missing-dependency']);
  });

  it('refuse une mise à jour qui casserait un dépendant', async () => {
    const k = createKernel({ app: 'shared', storage: new MemoryStorage(), modules: [base('1.0.0'), consumer] });
    await k.start();
    await expect(k.registry.replace(base('2.0.0'))).rejects.toThrow(/casserait/);
  });
});

describe('Mises à jour des modules', () => {
  it('met à jour à chaud, migre, persiste, et revient en arrière', async () => {
    const storage = new MemoryStorage();
    const migrate = vi.fn();
    const v11 = { ...base('1.1.0', 'salut'), migrate };
    const releases = [
      { targetId: 'demo.base', version: '1.1.0', notes: 'Nouveau salut', payload: v11 },
      { targetId: 'demo.base', version: '1.2.0-beta.1', channel: 'beta' as const, payload: base('1.2.0-beta.1', 'yo') },
    ];
    const k = createKernel({ app: 'shared', storage, modules: [base('1.0.0'), consumer], updateSources: [staticSource('feed', releases)] });
    await k.start();

    const available = await k.updates.check();
    expect(available.map((u) => u.release.version)).toEqual(['1.1.0']); // canal stable : pas de bêta

    await k.updates.apply('demo.base');
    expect(migrate).toHaveBeenCalledWith('1.0.0', expect.anything());
    expect(k.registry.api<{ hello: () => string }>('demo.consumer').hello()).toBe('salut !');
    expect(k.updates.get('demo.base')?.version).toBe('1.1.0');

    // Redémarrage : la mise à jour installée est restaurée.
    const k2 = createKernel({ app: 'shared', storage, modules: [base('1.0.0'), consumer], updateSources: [staticSource('feed', releases)] });
    await k2.start();
    expect(k2.registry.manifest('demo.base')?.version).toBe('1.1.0');
    expect(k2.registry.api<{ hello: () => string }>('demo.consumer').hello()).toBe('salut !');

    await k2.updates.rollback('demo.base');
    expect(k2.registry.manifest('demo.base')?.version).toBe('1.0.0');
    expect(k2.registry.api<{ hello: () => string }>('demo.consumer').hello()).toBe('bonjour !');

    await k2.updates.setChannel('demo.base', 'beta');
    expect((await k2.updates.check()).map((u) => u.release.version)).toEqual(['1.2.0-beta.1']);
  });

  it('suit les changements locaux de projets avec retour arrière', async () => {
    const k = createKernel({ app: 'forge', storage: new MemoryStorage() });
    const restored: unknown[] = [];
    k.updates.setInstaller('project', {
      install: async () => undefined,
      rollback: async (_t, entry) => { restored.push(entry.snapshot); },
    });
    await k.start();
    await k.updates.track({ id: 'p1', kind: 'project', name: 'Mon jeu', version: '0.1.0' });
    await k.updates.recordChange('p1', '0.2.0', { snapshot: { title: 'v1' } });
    await k.updates.recordChange('p1', '0.3.0', { snapshot: { title: 'v2' } });
    await k.updates.rollback('p1');
    await k.updates.rollback('p1');
    expect(k.updates.get('p1')?.version).toBe('0.1.0');
    expect(restored).toEqual([{ title: 'v2' }, { title: 'v1' }]);
    await expect(k.updates.rollback('p1')).rejects.toThrow(/Aucune version/);
  });
});

describe('Annonces de mises à jour', () => {
  it("n'annonce chaque nouvelle version qu'une fois", async () => {
    const k = createKernel({
      app: 'shared',
      storage: new MemoryStorage(),
      modules: [base('1.0.0')],
      updateSources: [staticSource('feed', [{ targetId: 'demo.base', version: '1.1.0', payload: base('1.1.0') }])],
    });
    const seen = vi.fn();
    k.bus.on('update:available', seen);
    await k.start();
    await k.updates.check();
    await k.updates.check();
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
