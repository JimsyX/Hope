/**
 * Catalogue indexé par étiquettes : base de connaissances du cerveau.
 * Recherche par étiquette en O(1) grâce à un index inversé ; recherche plein texte simple.
 * Forge y range ses technologies et outils, Hope ses exercices, Boreal ses jeux.
 */
export interface CatalogEntry {
  id: string;
  name: string;
  tags: readonly string[];
  description?: string;
}

export class Catalog<T extends CatalogEntry> {
  private readonly items = new Map<string, T>();
  private readonly byTag = new Map<string, Set<string>>();

  constructor(items: Iterable<T> = []) {
    for (const item of items) this.upsert(item);
  }

  get size(): number {
    return this.items.size;
  }

  upsert(item: T): this {
    this.remove(item.id);
    this.items.set(item.id, item);
    for (const tag of item.tags) {
      let set = this.byTag.get(tag);
      if (!set) this.byTag.set(tag, (set = new Set()));
      set.add(item.id);
    }
    return this;
  }

  remove(id: string): boolean {
    const prev = this.items.get(id);
    if (!prev) return false;
    for (const tag of prev.tags) {
      const set = this.byTag.get(tag);
      set?.delete(id);
      if (set && !set.size) this.byTag.delete(tag);
    }
    return this.items.delete(id);
  }

  get(id: string): T | undefined {
    return this.items.get(id);
  }

  all(): T[] {
    return [...this.items.values()];
  }

  tags(): string[] {
    return [...this.byTag.keys()].sort();
  }

  /** Entrées portant TOUTES les étiquettes données. */
  withAll(tags: readonly string[]): T[] {
    if (!tags.length) return this.all();
    const sets = tags.map((t) => this.byTag.get(t) ?? new Set<string>()).sort((a, b) => a.size - b.size);
    const [smallest, ...rest] = sets;
    const out: T[] = [];
    for (const id of smallest ?? []) if (rest.every((s) => s.has(id))) out.push(this.items.get(id) as T);
    return out;
  }

  /** Entrées portant AU MOINS une des étiquettes, triées par nombre d'étiquettes communes. */
  withAny(tags: readonly string[]): T[] {
    const hits = new Map<string, number>();
    for (const t of tags) for (const id of this.byTag.get(t) ?? []) hits.set(id, (hits.get(id) ?? 0) + 1);
    return [...hits.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => this.items.get(id) as T);
  }

  search(text: string, limit = 20): T[] {
    const terms = normalize(text).split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    const scored: [T, number][] = [];
    for (const item of this.items.values()) {
      const name = normalize(item.name);
      const hay = `${name} ${normalize(item.description ?? '')} ${item.tags.join(' ')}`;
      let score = 0;
      for (const t of terms) {
        if (name.includes(t)) score += 3;
        else if (hay.includes(t)) score += 1;
      }
      if (score) scored.push([item, score]);
    }
    return scored.sort((a, b) => b[1] - a[1]).slice(0, limit).map(([i]) => i);
  }
}

/** Minuscules, sans accents : « Modélisation » → « modelisation ». */
export function normalize(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}
