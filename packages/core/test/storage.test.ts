import { describe, expect, it } from 'vitest';
import { Catalog } from '../src/catalog.ts';
import { EventBus } from '../src/events.ts';
import { MemoryStorage, namespaced, VersionedStore } from '../src/storage.ts';

describe('VersionedStore', () => {
  it('migre les données anciennes', async () => {
    const mem = new MemoryStorage();
    await mem.set('k', JSON.stringify({ name: 'Ancien' })); // non versionné (v0)
    const store = new VersionedStore<{ title: string; tags: string[] }>(mem, 'k', {
      version: 2,
      defaults: () => ({ title: '', tags: [] }),
      migrations: {
        1: (d) => ({ title: (d as { name: string }).name }),
        2: (d) => ({ ...(d as object), tags: [] }),
      },
    });
    expect(await store.load()).toEqual({ title: 'Ancien', tags: [] });
    expect(JSON.parse((await mem.get('k')) as string).v).toBe(2);
  });

  it('regroupe les écritures', async () => {
    const mem = new MemoryStorage();
    let writes = 0;
    const counting = { ...mem, get: mem.get.bind(mem), keys: mem.keys.bind(mem), delete: mem.delete.bind(mem),
      set: async (k: string, v: string) => { writes++; await mem.set(k, v); } };
    const store = new VersionedStore<number>(counting, 'n', { version: 1, defaults: () => 0 });
    await store.load();
    await Promise.all([store.set(1), store.set(2), store.set(3)]);
    expect(writes).toBe(1);
    expect(JSON.parse((await mem.get('n')) as string).d).toBe(3);
  });

  it('isole les espaces de noms', async () => {
    const mem = new MemoryStorage();
    const a = namespaced(mem, 'forge');
    const b = namespaced(mem, 'hope');
    await a.set('x', '1');
    expect(await b.get('x')).toBeNull();
    expect(await a.keys()).toEqual(['x']);
  });
});

describe('EventBus', () => {
  it('isole les erreurs et se désabonne', () => {
    const errors: unknown[] = [];
    const bus = new EventBus<{ ping: number }>((e) => errors.push(e));
    const got: number[] = [];
    bus.on('ping', () => { throw new Error('x'); });
    const off = bus.on('ping', (n) => got.push(n));
    bus.once('ping', (n) => got.push(n * 10));
    bus.emit('ping', 1);
    off();
    bus.emit('ping', 2);
    expect(got).toEqual([1, 10]);
    expect(errors).toHaveLength(2);
  });
});

describe('Catalog', () => {
  const cat = new Catalog([
    { id: 'blender', name: 'Blender', tags: ['3d', 'open-source'] },
    { id: 'godot', name: 'Godot', tags: ['game', '3d', 'open-source'] },
    { id: 'ableton', name: 'Ableton Live', tags: ['audio'], description: 'Musique électronique' },
  ]);
  it('cherche par étiquettes et par texte', () => {
    expect(cat.withAll(['3d', 'game']).map((i) => i.id)).toEqual(['godot']);
    expect(cat.withAny(['game', '3d'])[0]?.id).toBe('godot');
    expect(cat.search('electronique')[0]?.id).toBe('ableton');
    cat.remove('godot');
    expect(cat.withAll(['game'])).toEqual([]);
  });
});
