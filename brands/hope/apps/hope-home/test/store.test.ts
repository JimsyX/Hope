import { describe, it, expect } from 'vitest';
import { MemoryStorage } from '@eco/core';
import { HopeStore, LEGACY_KEYS } from '../data/hopeStore';

const item = { id: '1', name: 'Lait', location: 'Frigo', quantity: 1, unit: 'L', expiryDate: '2026-12-20', addedDate: '2026-12-16', userId: '1' };

describe('données de Hope (espace de la marque HOPE)', () => {
  it('reprend les anciennes données sans les effacer', async () => {
    const root = new MemoryStorage();
    await root.set(LEGACY_KEYS.inventory, JSON.stringify([item]));
    await root.set(LEGACY_KEYS.stats, JSON.stringify({ coins: 250, avatar: { base: 'Felix' } }));
    const first = await new HopeStore(root).load();
    expect(first.imported.sort()).toEqual(['inventory', 'stats']);
    expect(first.data.inventory).toEqual([item]);
    expect(first.data.stats).toMatchObject({ coins: 250 });
    // Les anciennes clés restent : revenir à une ancienne version de Hope ne perd rien.
    expect(await root.get(LEGACY_KEYS.inventory)).toBe(JSON.stringify([item]));
    // Rangé dans l'espace de la marque, au format versionné du cerveau commun.
    expect(JSON.parse((await root.get('eco:hope:home:inventory'))!)).toEqual({ v: 1, d: [item] });
    // Au lancement suivant, rien n'est repris une seconde fois.
    const second = await new HopeStore(root).load();
    expect(second.imported).toEqual([]);
    expect(second.data.inventory).toEqual([item]);
  });

  it('les nouvelles données priment sur les anciennes clés', async () => {
    const root = new MemoryStorage();
    await root.set(LEGACY_KEYS.inventory, JSON.stringify([item]));
    const store = new HopeStore(root);
    await store.load();
    await store.save('inventory', []);
    const again = await new HopeStore(root).load();
    expect(again.data.inventory).toEqual([]);
    expect(again.imported).toEqual([]);
  });

  it('laisse intactes des anciennes données illisibles, sans les reprendre', async () => {
    const root = new MemoryStorage();
    await root.set(LEGACY_KEYS.tasks, '{pas du json');
    await root.set(LEGACY_KEYS.shopping, JSON.stringify({ pas: 'une liste' }));
    const r = await new HopeStore(root).load();
    expect(r.unreadable.sort()).toEqual(['shopping', 'tasks']);
    expect(r.data).toEqual({});
    expect(await root.get(LEGACY_KEYS.tasks)).toBe('{pas du json');
  });

  it('n’écrit que dans son espace « eco:hope »', async () => {
    const root = new MemoryStorage();
    const store = new HopeStore(root);
    await store.load();
    await store.save('inventory', [item as never]);
    await store.save('tasks', []);
    expect((await root.keys()).every((k) => k.startsWith('eco:hope:'))).toBe(true);
  });
});
