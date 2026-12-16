import { namespaced, type StorageAdapter } from '@eco/core';
import type { Sensitivity } from '@eco/contracts';
import { MAX_FILE_BYTES, MAX_FILES, pathProblem } from '@eco/code-studio';
import { validateProject, type Project } from '@eco/forge';
import type { SyncEngine, SyncSource } from '@eco/sync';
import { localUserGate } from './control.ts';
import { forgetProject } from './evolution.ts';
import { forge } from './forge.ts';
import { appStorage, isDesktop, isMobileApp } from './platform.ts';

/**
 * Forge Sync côté application : trois sources de données synchronisables (projets, historiques,
 * brouillons). Tout le reste (Control, IA, journaux, clés) n'est **jamais** synchronisé.
 * Chargé à la demande (page « Synchronisation »).
 */
const PROJECT = /^prj_[A-Za-z0-9_-]{4,60}$/;
const idOf = (itemId: string) => {
  const id = itemId.slice(itemId.indexOf(':') + 1);
  if (!PROJECT.test(id)) throw new Error(`Identifiant refusé : ${itemId}`);
  return id;
};
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Sensibilité des données d'un projet, d'après la politique de l'IA (lue sans charger le Hub). */
async function sensitivities(storage: StorageAdapter): Promise<(projectId: string) => Sensitivity> {
  let brand: Sensitivity | undefined;
  let projects: Record<string, { dataSensitivity?: Sensitivity }> = {};
  try {
    const raw = await storage.get('eco:forge:ai:ai.policy');
    const d = raw ? (JSON.parse(raw) as { d?: { brand?: { dataSensitivity?: Sensitivity }; projects?: typeof projects } }).d : undefined;
    brand = d?.brand?.dataSensitivity;
    projects = d?.projects ?? {};
  } catch {
    // Politique illisible : on reste prudent, tout est traité comme confidentiel.
    return () => 'confidential';
  }
  return (id) => projects[id]?.dataSensitivity ?? brand ?? 'internal';
}

function sources(storage: StorageAdapter): SyncSource[] {
  const core = () => forge.core();
  const listProjects = () => core().projects.list();
  const evo = (id: string) => namespaced(storage, `eco:forge:evolution:${id}`);
  const draftKey = (id: string) => `eco:forge:code:${id}:brouillon`;

  const project: SyncSource = {
    kind: 'project',
    async list() {
      const level = await sensitivities(storage);
      return (await listProjects()).map((p) => ({ id: `project:${p.id}`, label: `Projet « ${p.name} »`, content: p, sensitivity: level(p.id) }));
    },
    validate: (content, itemId) => validateProject(content, idOf(itemId)),
    async write(itemId, content) {
      const id = idOf(itemId);
      await core().projects.adopt(content as Project, { note: 'Reçu par synchronisation' });
      forgetProject(id);
    },
  };

  const history: SyncSource = {
    kind: 'history',
    async list() {
      const level = await sensitivities(storage);
      const out = [];
      for (const p of await listProjects()) {
        const repo = evo(p.id);
        const refsRaw = await repo.get('evo.refs');
        if (!refsRaw) continue;
        const commits: Record<string, unknown> = {};
        for (const key of await repo.keys('evo.commit.')) commits[key.slice('evo.commit.'.length)] = JSON.parse((await repo.get(key))!);
        out.push({ id: `history:${p.id}`, label: `Historique de « ${p.name} »`, content: { refs: JSON.parse(refsRaw), commits }, sensitivity: level(p.id) });
      }
      return out;
    },
    validate: (content, itemId) => {
      idOf(itemId);
      return validateHistoryLazy(content);
    },
    async write(itemId, content) {
      const id = idOf(itemId);
      const { refs, commits } = content as { refs: Record<string, string>; commits: Record<string, unknown> };
      const repo = evo(id);
      // Les versions d'abord (immuables), les références ensuite : jamais de référence vers une version absente.
      for (const [hash, commit] of Object.entries(commits)) if (!(await repo.get(`evo.commit.${hash}`))) await repo.set(`evo.commit.${hash}`, JSON.stringify(commit));
      await repo.set('evo.refs', JSON.stringify(refs));
      forgetProject(id);
    },
    merge: (local, remote, stamp) => mergeHistoriesLazy(local, remote, stamp),
  };

  const draft: SyncSource = {
    kind: 'draft',
    async list() {
      const level = await sensitivities(storage);
      const out = [];
      for (const p of await listProjects()) {
        const raw = await storage.get(draftKey(p.id));
        if (!raw) continue;
        const content = JSON.parse(raw) as unknown;
        out.push({ id: `draft:${p.id}`, label: `Brouillon du Code Studio de « ${p.name} »`, content, sensitivity: level(p.id) });
      }
      return out;
    },
    validate: (content, itemId) => {
      idOf(itemId);
      if (!isRecord(content) || content.v !== 1 || !isRecord(content.d)) return 'brouillon illisible';
      const d = content.d;
      if (!(d.base === null || (typeof d.base === 'string' && /^[0-9a-f]{64}$/.test(d.base)))) return 'brouillon illisible (version de départ)';
      for (const field of ['changes', 'original'] as const) {
        const files = d[field];
        if (!isRecord(files) || Object.keys(files).length > MAX_FILES) return 'brouillon illisible (fichiers)';
        for (const [path, value] of Object.entries(files)) {
          const problem = pathProblem(path);
          if (problem) return `brouillon refusé : ${problem}`;
          if (!(value === null || (typeof value === 'string' && value.length <= MAX_FILE_BYTES))) return `brouillon refusé : ${path} illisible ou trop gros`;
        }
      }
      return null;
    },
    async write(itemId, content) {
      const id = idOf(itemId);
      await storage.set(draftKey(id), JSON.stringify(content));
      forgetProject(id);
    },
  };
  return [project, history, draft];
}

// Les fonctions de @eco/sync sont chargées avec le moteur (même fichier séparé).
let syncModule: typeof import('@eco/sync') | undefined;
const validateHistoryLazy = (c: unknown) => syncModule!.validateHistory(c);
const mergeHistoriesLazy = (l: unknown, r: unknown, stamp: string) =>
  syncModule!.mergeHistories(l as import('@eco/sync').HistoryContent, r as import('@eco/sync').HistoryContent, stamp);

let instance: Promise<SyncEngine> | null = null;
export function loadSync(): Promise<SyncEngine> {
  return (instance ??= import('@eco/sync').then((m) => {
    syncModule = m;
    const storage = appStorage();
    return new m.SyncEngine({
      brand: 'forge',
      storage: namespaced(storage, 'eco:forge:sync'),
      sources: sources(storage),
      gate: localUserGate,
      defaultDeviceName: isMobileApp ? 'Téléphone' : isDesktop ? 'Ordinateur' : 'Navigateur',
    });
  }));
}
