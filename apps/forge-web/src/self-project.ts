// Le projet « Forge » : le code de Forge, ouvert dans Forge pour l'améliorer (phase 12b).
// Ce fichier est Forge Core (voir forge.zones.json) : il décide ce qui est copié, ce qui est
// modifiable et quels contrôles s'appliquent. Il ne dépend pas du navigateur (testé dans tests/integration).
import { namespaced, parseZoneMap, zoneOf, type Gate, type StorageAdapter, type Zone } from '@eco/core';
import { CodeWorkspace, normalizePath } from '@eco/code-studio';
import { downloadSnapshot, Evolution, MemoryRepository, noSecretsCheck, syntaxCheck, zonesCheck, type FileTree, type Snapshot, type SnapshotTransport } from '@eco/evolution';
import zonesText from '../../../forge.zones.json?raw';
import { SPACES } from './project-spaces.ts';

/** Identifiant du projet « Forge » dans le stockage (jamais celui d'un projet de l'utilisateur, « prj_… »). */
export const SELF_ID = 'forge.self';
export const SELF_REPO = 'JimsyX/Projet-FORGE';
export const SELF_REF = 'main';
const AUTHOR = `github:${SELF_REPO}`;

/**
 * Carte des zones de CETTE version de Forge, embarquée à la construction. Celle du code téléchargé
 * n'est jamais utilisée pour décider : une copie modifiée ne peut pas élargir ce que Forge peut toucher.
 */
export const ZONES = parseZoneMap(JSON.parse(zonesText));

/** Fichiers Core copiés pour le contexte (liens Blueprint ↔ code, carte des zones) : lecture seule. */
export const CONTEXT_FILES = ['forge.blueprint.json', 'forge.zones.json'] as const;

export const zoneOfPath = (path: string): Zone => zoneOf(path, ZONES).zone;
/** Copié : Forge Builder, plus les fichiers de contexte. */
export const selectSelf = (path: string) => zoneOfPath(path) === 'builder' || (CONTEXT_FILES as readonly string[]).includes(path);

export interface SelfSource {
  repo: string;
  ref: string;
  commit: string;
  committedAt: string;
  message: string;
  importedAt: string;
  files: number;
  skipped: Snapshot['skipped'];
}

export class CoreLockedError extends Error {
  override name = 'CoreLockedError';
  constructor(path: string) {
    super(`« ${path} » fait partie de Forge Core : lecture seule. Forge ne peut modifier que Forge Builder.`);
  }
}

/** Méthodes du brouillon qui modifient un fichier, et la position de leurs chemins. */
const MUTATORS: Record<string, number[]> = { write: [0], create: [0], remove: [0], rename: [0, 1] };

/** Brouillon dont les fichiers Core ne peuvent être ni modifiés, ni créés, ni supprimés, ni renommés. */
export function lockCore(ws: CodeWorkspace): CodeWorkspace {
  return new Proxy(ws, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop, target);
      if (typeof value !== 'function') return value;
      const positions = typeof prop === 'string' ? MUTATORS[prop] : undefined;
      if (!positions) return (value as (...a: unknown[]) => unknown).bind(target);
      return (...args: unknown[]) => {
        for (const i of positions) {
          const raw = args[i];
          let path: string;
          try {
            path = normalizePath(String(raw));
          } catch {
            return Promise.reject(new CoreLockedError(String(raw)));
          }
          if (zoneOfPath(path) !== 'builder') return Promise.reject(new CoreLockedError(path));
        }
        return (value as (...a: unknown[]) => unknown).apply(target, args);
      };
    },
  });
}

export interface SelfDeps {
  storage: StorageAdapter;
  /** Porte de Forge Control de l'utilisateur local. */
  gate: Gate;
  /**
   * Ouvre l'accès réseau après l'accord. `token` : autorisation à usage unique quand le backend
   * la consomme lui-même (desktop, Android) ; absent sur le web.
   */
  connect(token: string | undefined): Promise<{ transport: SnapshotTransport; close(): Promise<void> }>;
  /** Le backend consomme l'autorisation (desktop, Android). */
  backendConsumes: boolean;
  now?: () => Date;
}

const sameTree = (a: FileTree, b: FileTree) => {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
};

export function createSelfProject(deps: SelfDeps) {
  const now = deps.now ?? (() => new Date());
  const space = namespaced(deps.storage, SPACES.self);
  const repo = new MemoryRepository(namespaced(deps.storage, SPACES.evolution(SELF_ID)));
  const evolution = new Evolution({
    repo,
    gate: deps.gate,
    target: SELF_ID,
    label: 'Forge (code de Forge)',
    // Le Blueprint du dépôt décrit tout l'écosystème : ici, seuls comptent les zones, les secrets et la syntaxe.
    checks: [zonesCheck(ZONES), noSecretsCheck(), syntaxCheck()],
    now,
  });
  let workspace: Promise<CodeWorkspace> | null = null;

  async function source(): Promise<SelfSource | null> {
    const raw = await space.get('source');
    return raw ? (JSON.parse(raw) as SelfSource) : null;
  }

  return {
    evolution,
    source,

    /**
     * Télécharge le code de Forge (branche main), après votre accord « Télécharger depuis Internet ».
     * La version de référence du projet « Forge » devient ce commit ; votre brouillon est conservé
     * (un fichier changé des deux côtés vous est présenté comme un conflit).
     */
    async importSource(onProgress?: (done: number, total: number) => void): Promise<SelfSource> {
      const request = {
        kind: 'net.download' as const,
        target: `github.com/${SELF_REPO}`,
        reason: `Télécharger le code de Forge (branche ${SELF_REF}) pour l’améliorer avec Forge Builder. Seuls les fichiers de Forge Builder, la carte des zones et le Blueprint sont copiés, chacun vérifié par son empreinte Git.`,
      };
      const token = await deps.gate.authorize(deps.backendConsumes ? { ...request, consumeLater: true } : request);
      if (deps.backendConsumes && typeof token !== 'string') throw new Error('Autorisation manquante.');
      const { transport, close } = await deps.connect(typeof token === 'string' ? token : undefined);
      let snap: Snapshot;
      try {
        snap = await downloadSnapshot(transport, { repo: SELF_REPO, ref: SELF_REF, select: selectSelf, ...(onProgress && { onProgress }) });
      } finally {
        await close().catch(() => undefined);
      }
      if (!Object.keys(snap.tree).some((p) => zoneOfPath(p) === 'builder')) throw new Error('Aucun fichier de Forge Builder reçu : import refusé.');

      const message = `Code de Forge au commit ${snap.commit.slice(0, 7)} (${snap.message})`;
      const head = await repo.resolve('main');
      if (!head) await evolution.init(snap.tree, AUTHOR, message);
      else if (!sameTree(await repo.readTree(head), snap.tree)) {
        const id = await repo.commit({ parent: head, tree: snap.tree, message, author: AUTHOR, at: now().toISOString() });
        await repo.setRef('main', id, head);
      }
      const info: SelfSource = {
        repo: snap.repo,
        ref: snap.ref,
        commit: snap.commit,
        committedAt: snap.committedAt,
        message: snap.message,
        importedAt: now().toISOString(),
        files: Object.keys(snap.tree).length,
        skipped: snap.skipped,
      };
      await space.set('source', JSON.stringify(info));
      if (workspace) await (await workspace).refresh();
      return info;
    },

    /** Brouillon du Code Studio sur le code de Forge : seuls les fichiers Builder sont modifiables. */
    workspace(): Promise<CodeWorkspace> {
      if (!workspace) {
        workspace = (async () => {
          if (!(await repo.resolve('main'))) throw new Error('Le code de Forge n’est pas encore téléchargé.');
          // Sans augmentation automatique de version : forge.blueprint.json est Core (gestionnaire des versions).
          return lockCore(await CodeWorkspace.open({ evolution, storage: namespaced(deps.storage, SPACES.code(SELF_ID)), versionBump: false }));
        })();
        workspace.catch(() => (workspace = null));
      }
      return workspace;
    },
  };
}

export type SelfProject = ReturnType<typeof createSelfProject>;
