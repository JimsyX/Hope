/** Contenu d'une version : chemin (avec « / ») → texte du fichier. */
export type FileTree = Record<string, string>;

export interface CommitInfo {
  id: string;
  parent: string | null;
  message: string;
  author: string;
  at: string;
}

/**
 * Dépôt de versions. Deux implémentations : en base (MemoryRepository, web et tests)
 * et Git (GitRepository, desktop et outils). Les commits sont immuables : revenir en arrière
 * crée un nouveau commit, l'historique n'est jamais réécrit.
 */
export interface Repository {
  /** Identifiant du commit désigné par une référence (« main », « staging/… », « backup/… ») ou un identifiant. */
  resolve(ref: string): Promise<string | null>;
  readTree(commit: string): Promise<FileTree>;
  commit(input: { parent: string | null; tree: FileTree; message: string; author: string; at: string }): Promise<string>;
  /**
   * Déplace une référence, seulement si elle pointe encore sur `expected` (null = ne doit pas exister).
   * C'est ce qui empêche d'écraser silencieusement une modification faite entre-temps.
   */
  setRef(name: string, commit: string | null, expected: string | null): Promise<void>;
  refs(prefix?: string): Promise<Record<string, string>>;
  /** Historique en suivant le premier parent, du plus récent au plus ancien. */
  log(from: string, limit?: number): Promise<CommitInfo[]>;
  info(commit: string): Promise<CommitInfo>;
}

export class ConflictError extends Error {
  override name = 'ConflictError';
}
