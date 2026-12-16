import { createKernel, defaultStorage, namespaced, VersionedStore, type Kernel, type StorageAdapter } from '@eco/core';
import type { CleaningTask, InventoryItem, ShoppingItem, UserGameStats } from '../types';

/**
 * Données de Hope, rangées dans l'espace de la marque HOPE du cerveau commun (`eco:hope:…`).
 * Forge et Boreal ont leurs propres espaces : aucune des deux ne lit ni n'écrit ici.
 *
 * Les données des anciennes versions (clés `frigosmart_*`) sont reprises au premier lancement,
 * sans être effacées : rien n'est perdu, même si l'on revient à une ancienne version de Hope.
 */
export const LEGACY_KEYS = {
  inventory: 'frigosmart_inventory',
  shopping: 'frigosmart_shopping',
  stats: 'frigosmart_stats',
  tasks: 'frigosmart_tasks',
} as const;

export interface HopeData {
  inventory: InventoryItem[];
  shopping: ShoppingItem[];
  stats: UserGameStats;
  tasks: CleaningTask[];
}
export type HopeCollection = keyof HopeData;
const COLLECTIONS = Object.keys(LEGACY_KEYS) as HopeCollection[];

export interface LoadReport {
  /** Ce qui a été trouvé ; une collection absente n'a encore jamais été enregistrée. */
  data: Partial<HopeData>;
  /** Collections reprises des anciennes clés lors de ce chargement. */
  imported: HopeCollection[];
  /** Anciennes données illisibles : laissées telles quelles, non reprises. */
  unreadable: HopeCollection[];
}

const FORMAT = 1;

function looksValid(c: HopeCollection, value: unknown): boolean {
  if (c === 'stats') return !!value && typeof value === 'object' && !Array.isArray(value);
  return Array.isArray(value);
}

export class HopeStore {
  readonly kernel: Kernel;
  private readonly stores = new Map<HopeCollection, VersionedStore<unknown>>();

  constructor(private readonly root: StorageAdapter = defaultStorage()) {
    this.kernel = createKernel({ app: 'hope', storage: root });
    const space = namespaced(this.kernel.storage, 'home');
    for (const c of COLLECTIONS) this.stores.set(c, new VersionedStore<unknown>(space, c, { version: FORMAT, defaults: () => null }));
  }

  async load(): Promise<LoadReport> {
    const report: LoadReport = { data: {}, imported: [], unreadable: [] };
    for (const c of COLLECTIONS) {
      const store = this.stores.get(c)!;
      let value = await store.load();
      if (value === null) {
        const legacy = await this.root.get(LEGACY_KEYS[c]);
        if (legacy !== null) {
          try {
            const parsed = JSON.parse(legacy) as unknown;
            if (!looksValid(c, parsed)) throw new Error('forme inattendue');
            await store.set(parsed);
            value = parsed;
            report.imported.push(c);
          } catch {
            report.unreadable.push(c);
          }
        }
      }
      if (value !== null && looksValid(c, value)) (report.data as Record<string, unknown>)[c] = value;
    }
    return report;
  }

  async save<C extends HopeCollection>(c: C, value: HopeData[C]): Promise<void> {
    await this.stores.get(c)!.set(value);
  }
}
