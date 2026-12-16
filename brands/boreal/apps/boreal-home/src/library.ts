import { compareVersions, containsSecret, createKernel, parseVersion, defaultStorage, namespaced, VersionedStore, type Kernel, type StorageAdapter } from '@eco/core';

/**
 * Ludothèque de Boreal : les jeux ajoutés depuis Forge, rangés dans l'espace de la marque BOREAL
 * (`eco:boreal:…`). Ni Forge ni Hope n'y ont accès, et Boreal ne lit pas leurs données : un jeu entre
 * dans Boreal uniquement quand l'utilisateur lui donne l'archive exportée par Forge.
 */
export interface LibraryGame {
  id: string;
  name: string;
  version: string;
  /** Type de projet Forge (`game` ou `engine`). */
  type: 'game' | 'engine';
  /** Résumé tiré du README du projet. */
  summary: string;
  technologies: string[];
  addedAt: string;
  updatedAt: string;
  /** Versions remplacées, de la plus récente à la plus ancienne (10 au plus). */
  previousVersions: string[];
  favorite: boolean;
}

export class ImportRefusedError extends Error {
  override name = 'ImportRefusedError';
}

const PLAYABLE_TYPES = ['game', 'engine'] as const;
const MAX_ARCHIVE_BYTES = 20 * 1024 * 1024;
const MAX_GAMES = 500;

interface LibraryState {
  games: LibraryGame[];
}

const isVersion = (v: string): boolean => v.length <= 64 && parseVersion(v) !== null;

function slug(name: string): string {
  return name.normalize('NFD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60) || 'jeu';
}

/** Premières lignes utiles du README (sans titres), 280 caractères au plus. */
function summarize(readme: string): string {
  const text = readme
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && !l.startsWith('>') && !l.startsWith('|') && !l.startsWith('```'))
    .join(' ')
    .replace(/[*_`]/g, '');
  return text.length > 280 ? `${text.slice(0, 277)}…` : text;
}

/** Lit une archive `.forge.json` exportée par Forge ; refuse tout ce qui n'est pas un jeu. */
export function readForgeArchive(text: string): Omit<LibraryGame, 'id' | 'addedAt' | 'updatedAt' | 'previousVersions' | 'favorite'> {
  if (text.length > MAX_ARCHIVE_BYTES) throw new ImportRefusedError('Archive trop volumineuse (20 Mo au plus).');
  let archive: unknown;
  try {
    archive = JSON.parse(text);
  } catch {
    throw new ImportRefusedError('Ce fichier n’est pas une archive de Forge (JSON illisible).');
  }
  const files = (archive as { $forgeBundle?: unknown; files?: unknown })?.files;
  if ((archive as { $forgeBundle?: unknown })?.$forgeBundle !== 1 || !Array.isArray(files)) {
    throw new ImportRefusedError('Ce fichier n’est pas une archive de Forge (« Télécharger l’archive » dans Forge).');
  }
  const file = (path: string) => {
    const f = files.find((x: unknown) => (x as { path?: unknown })?.path === path) as { content?: unknown } | undefined;
    return typeof f?.content === 'string' ? f.content : undefined;
  };
  const rawManifest = file('forge.json');
  if (!rawManifest) throw new ImportRefusedError('L’archive ne contient pas de forge.json.');
  let manifest: Record<string, unknown>;
  try {
    manifest = JSON.parse(rawManifest) as Record<string, unknown>;
  } catch {
    throw new ImportRefusedError('Le forge.json de l’archive est illisible.');
  }
  if (manifest.$forge !== 1) throw new ImportRefusedError('Version de forge.json inconnue.');
  const { name, version, type, technologies } = manifest;
  if (typeof name !== 'string' || !name.trim() || name.length > 120) throw new ImportRefusedError('Le projet n’a pas de nom valide.');
  if (typeof version !== 'string' || !isVersion(version)) throw new ImportRefusedError('Le projet n’a pas de version valide.');
  if (!PLAYABLE_TYPES.includes(type as (typeof PLAYABLE_TYPES)[number])) {
    throw new ImportRefusedError(`« ${name} » n’est pas un jeu (type « ${String(type)} ») : Boreal n’accueille que les jeux créés avec Forge.`);
  }
  const summary = summarize(file('README.md') ?? '');
  // Rien de ce qui ressemble à un secret n'entre dans la ludothèque.
  const safeSummary = containsSecret(summary) ? '' : summary;
  return {
    name: name.trim(),
    version,
    type: type as LibraryGame['type'],
    summary: safeSummary,
    technologies: Array.isArray(technologies) ? technologies.filter((t): t is string => typeof t === 'string').slice(0, 30) : [],
  };
}

export class BorealLibrary {
  readonly kernel: Kernel;
  private readonly state: VersionedStore<LibraryState>;

  constructor(root: StorageAdapter = defaultStorage(), private readonly now: () => Date = () => new Date()) {
    this.kernel = createKernel({ app: 'boreal', storage: root });
    this.state = new VersionedStore<LibraryState>(namespaced(this.kernel.storage, 'library'), 'games', { version: 1, defaults: () => ({ games: [] }) });
  }

  async list(): Promise<LibraryGame[]> {
    const { games } = await this.state.load();
    return [...games].sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.updatedAt.localeCompare(a.updatedAt));
  }

  /**
   * Ajoute un jeu depuis une archive de Forge. Un jeu déjà présent (même nom) passe à la nouvelle
   * version, l'ancienne est notée ; une version plus ancienne que celle de la ludothèque est refusée.
   */
  async importArchive(text: string): Promise<{ game: LibraryGame; status: 'added' | 'updated' | 'same' }> {
    const info = readForgeArchive(text);
    const at = this.now().toISOString();
    const id = `game_${slug(info.name)}`;
    let result!: { game: LibraryGame; status: 'added' | 'updated' | 'same' };
    await this.state.update((s) => {
      const existing = s.games.find((g) => g.id === id);
      if (!existing) {
        if (s.games.length >= MAX_GAMES) throw new ImportRefusedError('La ludothèque est pleine (500 jeux).');
        const game: LibraryGame = { id, ...info, addedAt: at, updatedAt: at, previousVersions: [], favorite: false };
        result = { game, status: 'added' };
        return { games: [...s.games, game] };
      }
      const order = compareVersions(info.version, existing.version);
      if (order < 0) throw new ImportRefusedError(`La ludothèque a déjà « ${existing.name} » ${existing.version}, plus récent que ${info.version}.`);
      if (order === 0) {
        result = { game: existing, status: 'same' };
        return s;
      }
      const game: LibraryGame = { ...existing, ...info, updatedAt: at, previousVersions: [existing.version, ...existing.previousVersions].slice(0, 10) };
      result = { game, status: 'updated' };
      return { games: s.games.map((g) => (g.id === id ? game : g)) };
    });
    return result;
  }

  async setFavorite(id: string, favorite: boolean): Promise<void> {
    await this.state.update((s) => ({ games: s.games.map((g) => (g.id === id ? { ...g, favorite } : g)) }));
  }

  async remove(id: string): Promise<LibraryGame | undefined> {
    let removed: LibraryGame | undefined;
    await this.state.update((s) => {
      removed = s.games.find((g) => g.id === id);
      return { games: s.games.filter((g) => g.id !== id) };
    });
    return removed;
  }

  /** Remet un jeu retiré (bouton « Annuler »). */
  async restore(game: LibraryGame): Promise<void> {
    await this.state.update((s) => (s.games.some((g) => g.id === game.id) ? s : { games: [...s.games, game] }));
  }
}

