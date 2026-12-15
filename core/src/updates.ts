import type { EventBus } from './events.ts';
import { openGate, type Gate } from './gate.ts';
import { compareVersions, diffVersions, gt, isValidVersion, type BumpKind } from './semver.ts';
import { VersionedStore, type StorageAdapter } from './storage.ts';
import type { AnyEvents } from './types.ts';

/**
 * Gestionnaire de mises à jour universel.
 * Tout ce qui a une version (module, outil, projet, questionnaire, modèle…) peut être suivi,
 * mis à jour depuis une source de versions, ou ramené à une version précédente.
 */

export type UpdateChannel = 'stable' | 'beta' | 'dev';
export type UpdateTargetKind = 'module' | 'tool' | 'project' | (string & {});

const CHANNEL_RANK: Record<UpdateChannel, number> = { stable: 0, beta: 1, dev: 2 };

export interface UpdateTarget {
  id: string;
  kind: UpdateTargetKind;
  name: string;
  version: string;
  channel: UpdateChannel;
  /** Une cible épinglée n'est jamais proposée à la mise à jour. */
  pinned?: boolean;
}

export interface Release {
  targetId: string;
  version: string;
  channel?: UpdateChannel;
  date?: string;
  notes?: string;
  /** Contenu de la version (ex. ModuleSource pour un module). Non persisté. */
  payload?: unknown;
}

export interface UpdateSource {
  id: string;
  releases(targetIds: string[]): Promise<Release[]>;
}

export interface HistoryEntry {
  action: 'update' | 'rollback' | 'change';
  from: string;
  to: string;
  at: string;
  note?: string;
  /** État avant le changement, pour pouvoir revenir en arrière (doit être sérialisable). */
  snapshot?: unknown;
}

export interface Installer {
  /** Installe la version. Peut renvoyer un instantané de l'état précédent. */
  install(target: UpdateTarget, release: Release): Promise<{ snapshot?: unknown } | void>;
  /** Restaure l'état décrit par l'entrée d'historique (retour à entry.from). */
  rollback?(target: UpdateTarget, entry: HistoryEntry, releases: Release[]): Promise<void>;
}

export interface AvailableUpdate {
  target: UpdateTarget;
  release: Release;
  bump: BumpKind;
  /** Changement majeur : peut nécessiter une action de l'utilisateur. */
  breaking: boolean;
}

interface State {
  targets: Record<string, UpdateTarget>;
  history: Record<string, HistoryEntry[]>;
}

export interface UpdateManagerOptions {
  storage: StorageAdapter;
  bus?: EventBus<AnyEvents>;
  sources?: UpdateSource[];
  installers?: Partial<Record<string, Installer>>;
  /** Nombre d'entrées d'historique conservées par cible (défaut 25). */
  historyLimit?: number;
  /**
   * Porte d'autorisation : installer (« deps.install ») et revenir en arrière (« data.migrate »)
   * exigent une autorisation. Sans porte fournie, tout est autorisé (compatibilité).
   */
  gate?: Gate;
}

export class UpdateManager {
  private readonly store: VersionedStore<State>;
  private readonly sources: UpdateSource[];
  private readonly installers: Partial<Record<string, Installer>>;
  private readonly historyLimit: number;
  private readonly gate: Gate;
  private state: State = { targets: {}, history: {} };
  /** Mises à jour déjà annoncées sur le bus : chaque nouveauté n'est signalée qu'une fois. */
  private readonly announced = new Set<string>();

  constructor(private readonly options: UpdateManagerOptions) {
    this.store = new VersionedStore<State>(options.storage, 'updates', {
      version: 1,
      defaults: () => ({ targets: {}, history: {} }),
    });
    this.sources = [...(options.sources ?? [])];
    this.installers = { ...(options.installers ?? {}) };
    this.historyLimit = options.historyLimit ?? 25;
    this.gate = options.gate ?? openGate;
  }

  async init(): Promise<this> {
    this.state = await this.store.load();
    return this;
  }

  addSource(source: UpdateSource): this {
    if (!this.sources.some((s) => s.id === source.id)) this.sources.push(source);
    return this;
  }

  setInstaller(kind: UpdateTargetKind, installer: Installer): this {
    this.installers[kind] = installer;
    return this;
  }

  /** Commence (ou continue) à suivre une cible. La version connue est conservée si elle existe. */
  async track(target: Omit<UpdateTarget, 'channel'> & { channel?: UpdateChannel }): Promise<UpdateTarget> {
    if (!isValidVersion(target.version)) throw new Error(`Version invalide : ${target.version}`);
    const existing = this.state.targets[target.id];
    const next: UpdateTarget = existing
      ? { ...existing, name: target.name, kind: target.kind }
      : { channel: 'stable', ...target };
    await this.commit((s) => ({ ...s, targets: { ...s.targets, [target.id]: next } }));
    return next;
  }

  async untrack(id: string): Promise<void> {
    await this.commit((s) => {
      const { [id]: _t, ...targets } = s.targets;
      const { [id]: _h, ...history } = s.history;
      return { targets, history };
    });
  }

  get(id: string): UpdateTarget | undefined {
    return this.state.targets[id];
  }

  list(kind?: UpdateTargetKind): UpdateTarget[] {
    const all = Object.values(this.state.targets);
    return kind ? all.filter((t) => t.kind === kind) : all;
  }

  history(id: string): readonly HistoryEntry[] {
    return this.state.history[id] ?? [];
  }

  async setChannel(id: string, channel: UpdateChannel): Promise<void> {
    await this.patch(id, { channel });
  }

  async pin(id: string, pinned: boolean): Promise<void> {
    await this.patch(id, { pinned });
  }

  /** Toutes les versions connues des sources pour ces cibles. */
  async releases(ids: string[]): Promise<Release[]> {
    const all = await Promise.all(this.sources.map((s) => s.releases(ids).catch(() => [] as Release[])));
    return all.flat().filter((r) => ids.includes(r.targetId) && isValidVersion(r.version));
  }

  /** Mises à jour disponibles, en respectant le canal et l'épinglage de chaque cible. */
  async check(ids?: string[]): Promise<AvailableUpdate[]> {
    const targets = (ids ?? Object.keys(this.state.targets))
      .map((id) => this.state.targets[id])
      .filter((t): t is UpdateTarget => !!t && !t.pinned);
    if (!targets.length) return [];
    const releases = await this.releases(targets.map((t) => t.id));
    const out: AvailableUpdate[] = [];
    for (const target of targets) {
      const best = pickLatest(releases, target);
      if (!best) continue;
      const bump = diffVersions(target.version, best.version) ?? 'patch';
      const update = { target, release: best, bump, breaking: bump === 'major' };
      out.push(update);
      const key = `${target.id}@${best.version}`;
      if (this.announced.has(key)) continue;
      this.announced.add(key);
      this.options.bus?.emit('update:available', {
        targetId: target.id,
        current: target.version,
        latest: best.version,
        breaking: update.breaking,
      });
    }
    return out;
  }

  /** Installe une version (la plus récente disponible par défaut), après autorisation. */
  async apply(id: string, version?: string): Promise<UpdateTarget> {
    const { target, release } = await this.resolve(id, version);
    await this.gate.authorize({
      kind: 'deps.install',
      target: id,
      reason: `Installer ${target.name} v${release.version} (actuellement v${target.version})`,
      details: { items: [{ id, name: target.name, from: target.version, to: release.version, notes: release.notes }] },
    });
    return this.install(target, release);
  }

  /**
   * Installe plusieurs mises à jour avec une seule autorisation.
   * Une installation qui échoue n'empêche pas les autres ; elle est signalée dans « failed ».
   */
  async applyMany(items: { id: string; version?: string }[]): Promise<{ applied: UpdateTarget[]; failed: { id: string; error: string }[] }> {
    const resolved = await Promise.all(items.map((i) => this.resolve(i.id, i.version)));
    if (!resolved.length) return { applied: [], failed: [] };
    await this.gate.authorize({
      kind: 'deps.install',
      target: resolved.map((r) => r.target.id).join(', '),
      reason: `Installer ${resolved.length} mise(s) à jour`,
      details: {
        items: resolved.map(({ target, release }) => ({ id: target.id, name: target.name, from: target.version, to: release.version, notes: release.notes })),
      },
    });
    const applied: UpdateTarget[] = [];
    const failed: { id: string; error: string }[] = [];
    for (const { target, release } of resolved) {
      try {
        applied.push(await this.install(target, release));
      } catch (e) {
        failed.push({ id: target.id, error: e instanceof Error ? e.message : String(e) });
      }
    }
    return { applied, failed };
  }

  private async resolve(id: string, version?: string): Promise<{ target: UpdateTarget; release: Release }> {
    const target = this.requireTarget(id);
    const releases = await this.releases([id]);
    const release = version ? releases.find((r) => r.version === version) : pickLatest(releases, target);
    if (!release) throw new Error(version ? `Version ${version} introuvable pour ${id}` : `${id} est à jour`);
    return { target, release };
  }

  private async install(target: UpdateTarget, release: Release): Promise<UpdateTarget> {
    const id = target.id;
    const installer = this.installers[target.kind];
    const result = installer ? await installer.install(target, release) : undefined;
    const entry: HistoryEntry = {
      action: 'update',
      from: target.version,
      to: release.version,
      at: new Date().toISOString(),
      note: release.notes,
      snapshot: result ? result.snapshot : undefined,
    };
    const updated = await this.recordVersion(id, release.version, entry);
    this.options.bus?.emit('update:applied', { targetId: id, kind: target.kind, from: entry.from, to: entry.to });
    return updated;
  }

  /**
   * Enregistre un changement fait localement (ex. un projet modifié dans Forge) :
   * nouvelle version + instantané de l'état précédent, pour pouvoir y revenir.
   */
  async recordChange(id: string, newVersion: string, options: { note?: string; snapshot?: unknown } = {}): Promise<UpdateTarget> {
    const target = this.requireTarget(id);
    if (!isValidVersion(newVersion)) throw new Error(`Version invalide : ${newVersion}`);
    return this.recordVersion(id, newVersion, {
      action: 'change',
      from: target.version,
      to: newVersion,
      at: new Date().toISOString(),
      note: options.note,
      snapshot: options.snapshot,
    });
  }

  /** Revient à la version précédente (dernière mise à jour ou modification). */
  async rollback(id: string): Promise<UpdateTarget> {
    const target = this.requireTarget(id);
    const history = this.history(id);
    const entry = [...history].reverse().find((e) => e.action !== 'rollback' && e.to === target.version);
    if (!entry) throw new Error(`Aucune version précédente pour ${id}`);
    await this.gate.authorize({
      kind: 'data.migrate',
      target: id,
      reason: `Revenir à la version ${entry.from} de ${target.name} (actuellement v${target.version})`,
      details: { from: target.version, to: entry.from },
    });
    const installer = this.installers[target.kind];
    if (installer?.rollback) {
      await installer.rollback(target, entry, await this.releases([id]));
    } else if (installer) {
      throw new Error(`Le retour arrière n'est pas pris en charge pour « ${target.kind} »`);
    }
    // L'entrée annulée est retirée pour permettre plusieurs retours successifs.
    const updated = await this.recordVersion(
      id,
      entry.from,
      { action: 'rollback', from: target.version, to: entry.from, at: new Date().toISOString() },
      entry,
    );
    this.options.bus?.emit('update:rolledback', { targetId: id, kind: target.kind, from: target.version, to: entry.from });
    return updated;
  }

  private requireTarget(id: string): UpdateTarget {
    const t = this.state.targets[id];
    if (!t) throw new Error(`Cible non suivie : ${id}`);
    return t;
  }

  private async patch(id: string, patch: Partial<UpdateTarget>): Promise<void> {
    const t = this.requireTarget(id);
    await this.commit((s) => ({ ...s, targets: { ...s.targets, [id]: { ...t, ...patch } } }));
  }

  private async recordVersion(id: string, version: string, entry: HistoryEntry, undo?: HistoryEntry): Promise<UpdateTarget> {
    const t = this.requireTarget(id);
    const next = { ...t, version };
    await this.commit((s) => {
      let list = (s.history[id] ?? []).filter((e) => e !== undo);
      list = [...list, entry].slice(-this.historyLimit);
      return { targets: { ...s.targets, [id]: next }, history: { ...s.history, [id]: list } };
    });
    return next;
  }

  private async commit(fn: (s: State) => State): Promise<void> {
    this.state = fn(this.state);
    await this.store.set(this.state);
  }
}

function pickLatest(releases: Release[], target: UpdateTarget): Release | null {
  let best: Release | null = null;
  const rank = CHANNEL_RANK[target.channel];
  for (const r of releases) {
    if (r.targetId !== target.id) continue;
    if (CHANNEL_RANK[r.channel ?? 'stable'] > rank) continue;
    if (!gt(r.version, target.version)) continue;
    if (!best || compareVersions(r.version, best.version) > 0) best = r;
  }
  return best;
}

/** Source de versions statique (catalogue embarqué, ou JSON téléchargé). */
export function staticSource(id: string, releases: Release[]): UpdateSource {
  return { id, releases: async (ids) => releases.filter((r) => ids.includes(r.targetId)) };
}
