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
    return this.searchScored(text, limit).map((h) => h.item);
  }

  /**
   * Recherche plein texte : chaque terme doit correspondre au début d'un mot (« modél » → « modélisation »).
   * coverage = part des termes de la requête trouvés (0 à 1), utile pour juger de la pertinence.
   */
  searchScored(text: string, limit = 20): SearchHit<T>[] {
    const terms = tokenize(text);
    if (!terms.length) return [];
    const hits: SearchHit<T>[] = [];
    for (const item of this.items.values()) {
      const nameWords = tokenize(item.name, false);
      const otherWords = tokenize(`${item.description ?? ''} ${item.tags.join(' ')}`, false);
      let score = 0;
      let matched = 0;
      for (const t of terms) {
        const match = (w: string) => (t.length >= 4 ? w.startsWith(t) : w === t);
        if (nameWords.some(match)) {
          score += 3;
          matched++;
        } else if (otherWords.some(match)) {
          score += 1;
          matched++;
        }
      }
      if (score) hits.push({ item, score, coverage: matched / terms.length });
    }
    return hits.sort((a, b) => b.score - a.score || b.coverage - a.coverage).slice(0, limit);
  }
}

export interface SearchHit<T> {
  item: T;
  score: number;
  coverage: number;
}

/** Mots vides français et anglais ignorés par la recherche. */
const STOPWORDS = new Set(
  'le la les un une des du de d l et ou a au aux en dans sur pour par avec sans ce cet cette ces mon ma mes ton ta tes son sa ses notre votre leur nos vos leurs je tu il elle on nous vous ils elles que qui quoi quel quelle quels quelles comment pourquoi est sont faire peut veux est-ce the of and or to in on for with how what is are'.split(' '),
);

function tokenize(text: string, dropStopwords = true): string[] {
  return normalize(text)
    .split(/[^a-z0-9.+#]+/)
    .map((w) => w.replace(/^\.+|\.+$/g, ''))
    .filter((w) => w.length >= 2 && !(dropStopwords && STOPWORDS.has(w)));
}

/** Minuscules, sans accents : « Modélisation » → « modelisation ». */
export function normalize(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}
