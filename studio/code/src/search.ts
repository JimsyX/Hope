export interface SearchHit {
  path: string;
  line: number;
  column: number;
  text: string;
}

/** Recherche dans les fichiers (texte simple, insensible à la casse par défaut). */
export function searchFiles(files: Record<string, string>, query: string, options: { caseSensitive?: boolean; limit?: number } = {}): SearchHit[] {
  const q = options.caseSensitive ? query : query.toLowerCase();
  if (!q.trim()) return [];
  const limit = options.limit ?? 200;
  const hits: SearchHit[] = [];
  for (const path of Object.keys(files).sort()) {
    const lines = files[path]!.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const column = (options.caseSensitive ? line : line.toLowerCase()).indexOf(q);
      if (column >= 0) {
        hits.push({ path, line: i + 1, column: column + 1, text: line.trim().slice(0, 200) });
        if (hits.length >= limit) return hits;
      }
    }
  }
  return hits;
}
