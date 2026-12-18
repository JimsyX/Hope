import { bumpVersion, compareVersions, VersionedStore, type StorageAdapter } from '@eco/core';
import { BLUEPRINT_FILE, diffTrees, type FileTree, type StagedChange, type TreeDiff, type VerificationReport } from '@eco/evolution';
import { assertPath, MAX_FILE_BYTES, MAX_FILES } from './paths.ts';
import { searchFiles, type SearchHit } from './search.ts';

/** Ce dont le Code Studio a besoin d'Evolution : lire la version stable, vérifier, préparer. Jamais intégrer. */
export interface WorkspaceEvolution {
  current(): Promise<{ commit: string; tree: FileTree }>;
  check(tree: FileTree): Promise<VerificationReport>;
  prepare(input: { title: string; author: string; changes: Record<string, string | null> }): Promise<StagedChange>;
  verify(change: StagedChange): Promise<VerificationReport>;
}

export interface WorkspaceOptions {
  evolution: WorkspaceEvolution;
  /** Où garder le brouillon (déjà réservé au projet, ex. namespaced(storage, 'eco:forge:code:prj_1')). */
  storage: StorageAdapter;
  blueprintPath?: string;
  /**
   * Augmenter la version du Blueprint à chaque proposition (par défaut : oui). Non pour le projet
   * « Forge » : la version de Forge relève de Forge Core, jamais d'une proposition de Forge Builder.
   */
  versionBump?: boolean;
  now?: () => Date;
}

/** Brouillon : seulement les fichiers changés, avec leur contenu d'origine pour détecter les conflits. */
interface Draft {
  base: string | null;
  /** chemin → nouveau contenu (null = supprimé). */
  changes: Record<string, string | null>;
  /** chemin → contenu dans la version stable au moment du changement (null = n'existait pas). */
  original: Record<string, string | null>;
}

export type FileStatus = 'added' | 'modified' | 'removed' | 'conflict';

const bytes = (text: string) => new TextEncoder().encode(text).length;

/**
 * Nouvelle version du Blueprint si le contenu change et que la version n'a pas été augmentée :
 * chaque intégration augmente la version du projet (contrôle de compatibilité d'Evolution).
 */
export function withVersionBump(stable: FileTree, next: FileTree, author: string, now: Date, path = BLUEPRINT_FILE): FileTree {
  if (!diffTrees(stable, next).files.length || stable[path] === undefined || next[path] === undefined) return next;
  let before: { version?: unknown };
  let after: { version?: unknown; provenance?: Record<string, unknown> };
  try {
    before = JSON.parse(stable[path]!) as typeof before;
    after = JSON.parse(next[path]!) as typeof after;
  } catch {
    return next; // Blueprint illisible : la vérification le signalera.
  }
  if (typeof before.version !== 'string' || typeof after.version !== 'string') return next;
  if (compareVersions(after.version, before.version) > 0) return next;
  const bumped = {
    ...after,
    version: bumpVersion(before.version, 'patch'),
    ...(after.provenance && { provenance: { ...after.provenance, updatedBy: author, updatedAt: now.toISOString() } }),
  };
  return { ...next, [path]: `${JSON.stringify(bumped, null, 2)}\n` };
}

/**
 * Espace de travail du Code Studio : un brouillon au-dessus de la version stable.
 * Modifier ne touche jamais la version stable ; « Proposer » prépare une modification
 * dans Evolution, que vous intégrez (ou non) après vérification et approbation.
 */
export class CodeWorkspace {
  private stable!: { commit: string; tree: FileTree };
  private readonly store: VersionedStore<Draft>;
  private draft!: Draft;
  private readonly listeners = new Set<() => void>();
  private revision = 0;
  private readonly blueprintPath: string;
  private readonly now: () => Date;

  private constructor(private readonly options: WorkspaceOptions) {
    this.store = new VersionedStore<Draft>(options.storage, 'brouillon', { version: 1, defaults: () => ({ base: null, changes: {}, original: {} }) });
    this.blueprintPath = options.blueprintPath ?? BLUEPRINT_FILE;
    this.now = options.now ?? (() => new Date());
  }

  static async open(options: WorkspaceOptions): Promise<CodeWorkspace> {
    const ws = new CodeWorkspace(options);
    ws.draft = await ws.store.load();
    await ws.refresh();
    return ws;
  }

  // ------------------------------------------------------------ Lecture

  /** Contenu complet du brouillon (version stable + changements). */
  tree(): FileTree {
    const out = { ...this.stable.tree };
    for (const [path, content] of Object.entries(this.draft.changes)) {
      if (content === null) delete out[path];
      else out[path] = content;
    }
    return out;
  }

  files(): string[] {
    return Object.keys(this.tree()).sort();
  }

  read(path: string): string | undefined {
    return this.tree()[path];
  }

  stableContent(path: string): string | undefined {
    return this.stable.tree[path];
  }

  get stableCommit(): string {
    return this.stable.commit;
  }

  /** Fichiers dont la version stable a changé pendant que vous les modifiiez. */
  conflicts(): string[] {
    return Object.keys(this.draft.changes)
      .filter((p) => (this.stable.tree[p] ?? null) !== this.draft.original[p])
      .sort();
  }

  status(path: string): FileStatus | null {
    if (!(path in this.draft.changes)) return null;
    if (this.conflicts().includes(path)) return 'conflict';
    if (this.draft.changes[path] === null) return 'removed';
    return path in this.stable.tree ? 'modified' : 'added';
  }

  /** Comparaison avec la version stable. */
  changes(): TreeDiff {
    return diffTrees(this.stable.tree, this.tree());
  }

  get dirty(): boolean {
    return Object.keys(this.draft.changes).length > 0;
  }

  search(query: string, options?: { caseSensitive?: boolean }): SearchHit[] {
    return searchFiles(this.tree(), query, options);
  }

  // ------------------------------------------------------------ Écriture (brouillon seulement)

  async write(input: string, content: string): Promise<void> {
    const path = assertPath(input);
    if (bytes(content) > MAX_FILE_BYTES) throw new Error(`${path} dépasse 1 Mo.`);
    if (!(path in this.tree()) && this.files().length >= MAX_FILES) throw new Error(`Un projet compte au plus ${MAX_FILES} fichiers.`);
    this.setChange(path, content);
    await this.save();
  }

  async create(input: string, content = ''): Promise<string> {
    const path = assertPath(input);
    if (path in this.tree()) throw new Error(`« ${path} » existe déjà.`);
    if (this.files().some((f) => f.startsWith(`${path}/`)) || this.files().some((f) => path.startsWith(`${f}/`))) {
      throw new Error(`« ${path} » entre en conflit avec un dossier ou un fichier existant.`);
    }
    await this.write(path, content);
    return path;
  }

  async rename(fromInput: string, toInput: string): Promise<string> {
    const from = assertPath(fromInput);
    const content = this.read(from);
    if (content === undefined) throw new Error(`« ${from} » n’existe pas.`);
    if (from === this.blueprintPath) throw new Error('Le Blueprint garde son nom.');
    const to = await this.create(toInput, content);
    this.setChange(from, null);
    await this.save();
    return to;
  }

  async remove(input: string): Promise<void> {
    const path = assertPath(input);
    if (path === this.blueprintPath) throw new Error('Le Blueprint ne peut pas être supprimé.');
    if (this.read(path) === undefined) throw new Error(`« ${path} » n’existe pas.`);
    this.setChange(path, null);
    await this.save();
  }

  /** Annule les changements d'un fichier (il reprend son contenu stable). */
  async revert(path: string): Promise<void> {
    delete this.draft.changes[path];
    delete this.draft.original[path];
    await this.save();
  }

  /** Conflit : garder votre version, en connaissance de cause (elle remplacera la nouvelle version stable). */
  async keepMine(path: string): Promise<void> {
    if (!(path in this.draft.changes)) return;
    this.draft.original[path] = this.stable.tree[path] ?? null;
    await this.save();
  }

  async discardAll(): Promise<void> {
    this.draft = { base: this.stable.commit, changes: {}, original: {} };
    await this.save();
  }

  // ------------------------------------------------------------ Vérifier et proposer

  /** Relit la version stable. Les changements non conflictuels suivent ; les conflits sont signalés, jamais écrasés. */
  async refresh(): Promise<{ moved: boolean; conflicts: string[] }> {
    this.stable = await this.options.evolution.current();
    const moved = this.draft.base !== null && this.draft.base !== this.stable.commit;
    // Un changement devenu identique à la version stable n'en est plus un.
    for (const [path, content] of Object.entries(this.draft.changes)) {
      if ((this.stable.tree[path] ?? null) === content) {
        delete this.draft.changes[path];
        delete this.draft.original[path];
      }
    }
    this.draft.base = this.stable.commit;
    await this.save();
    return { moved, conflicts: this.conflicts() };
  }

  /** Le contenu qui serait proposé (avec la version du Blueprint augmentée si nécessaire). */
  proposal(author: string): FileTree {
    if (this.options.versionBump === false) return this.tree();
    return withVersionBump(this.stable.tree, this.tree(), author, this.now(), this.blueprintPath);
  }

  /** Vérifie le brouillon sans rien enregistrer : mêmes contrôles qu'avant une intégration. */
  async check(author: string): Promise<VerificationReport> {
    return this.options.evolution.check(this.proposal(author));
  }

  /** Prépare une proposition dans Evolution, puis vide le brouillon. La version stable ne change pas. */
  async propose(title: string, author: string): Promise<{ change: StagedChange; report: VerificationReport }> {
    if (!title.trim()) throw new Error('Donnez un titre à la proposition.');
    await this.refresh();
    const conflicts = this.conflicts();
    if (conflicts.length) throw new Error(`La version stable a changé pour : ${conflicts.join(', ')}. Choisissez quelle version garder avant de proposer.`);
    if (!this.dirty) throw new Error('Aucun changement à proposer.');
    const next = this.proposal(author);
    const changes: Record<string, string | null> = {};
    for (const f of diffTrees(this.stable.tree, next).files) changes[f.path] = f.status === 'removed' ? null : next[f.path]!;
    const change = await this.options.evolution.prepare({ title: title.trim(), author, changes });
    const report = await this.options.evolution.verify(change);
    await this.discardAll();
    return { change, report };
  }

  /** Augmente à chaque changement du brouillon (pour les interfaces qui se redessinent). */
  get version(): number {
    return this.revision;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // ------------------------------------------------------------

  private setChange(path: string, content: string | null): void {
    const stable = this.stable.tree[path] ?? null;
    if (content === stable) {
      delete this.draft.changes[path];
      delete this.draft.original[path];
      return;
    }
    if (!(path in this.draft.original)) this.draft.original[path] = stable;
    this.draft.changes[path] = content;
  }

  private async save(): Promise<void> {
    this.revision++;
    await this.store.set({ ...this.draft, changes: { ...this.draft.changes }, original: { ...this.draft.original } });
    this.listeners.forEach((l) => l());
  }
}
