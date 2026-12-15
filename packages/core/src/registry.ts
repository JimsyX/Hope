import type { EventBus } from './events.ts';
import type { Logger } from './logger.ts';
import { isValidVersion, satisfies } from './semver.ts';
import { namespaced, type StorageAdapter } from './storage.ts';
import type { AnyEvents } from './types.ts';

/**
 * Registre de modules : chaque brique (Forge Builder, Forge AI Vision, un outil audio,
 * un module Hope…) est un module versionné, avec ses dépendances, chargé à la demande
 * et remplaçable à chaud lors d'une mise à jour.
 */

export type EcosystemApp = 'forge' | 'hope' | 'boreal' | 'shared';
export type ModuleKind = 'module' | 'submodule' | 'tool';

export interface ModuleManifest {
  /** Identifiant hiérarchique, ex. « forge.ai.vision ». */
  id: string;
  name: string;
  version: string;
  description?: string;
  kind?: ModuleKind;
  /** Module parent (ex. « forge.ai » pour « forge.ai.vision »). */
  parent?: string;
  apps?: EcosystemApp[];
  /** id → plage semver requise. */
  dependencies?: Record<string, string>;
  tags?: string[];
  icon?: string;
}

export interface ModuleContext {
  manifest: ModuleManifest;
  logger: Logger;
  /** Stockage isolé du module, conservé entre les versions. */
  storage: StorageAdapter;
  bus: EventBus<AnyEvents>;
  /** API d'une dépendance déclarée (déjà activée). */
  use<T>(id: string): T;
  /** Service partagé fourni par le noyau (ex. « updates »). */
  service<T>(name: string): T;
  /** Nettoyage exécuté à la désactivation du module (abonnements, minuteries…). */
  onDispose(fn: () => void): void;
}

export interface ModuleDefinition<API = unknown> {
  manifest: ModuleManifest;
  setup(ctx: ModuleContext): API | Promise<API>;
  teardown?(api: API, ctx: ModuleContext): void | Promise<void>;
  /** Appelé quand cette version remplace une version précédente (migration des données). */
  migrate?(fromVersion: string, ctx: ModuleContext): void | Promise<void>;
}

/** Module chargé à la demande : seul le manifeste est en mémoire tant qu'il n'est pas activé. */
export interface LazyModule<API = unknown> {
  manifest: ModuleManifest;
  load(): Promise<ModuleDefinition<API> | { default: ModuleDefinition<API> }>;
}

export type ModuleSource<API = unknown> = ModuleDefinition<API> | LazyModule<API>;

export type ModuleStatus = 'registered' | 'activating' | 'active' | 'inactive' | 'failed';

export interface ModuleInfo {
  manifest: ModuleManifest;
  status: ModuleStatus;
  error?: string;
  activatedInMs?: number;
}

interface Record_ {
  source: ModuleSource;
  status: ModuleStatus;
  def?: ModuleDefinition;
  api?: unknown;
  ctx?: ModuleContext;
  pending?: Promise<unknown>;
  error?: string;
  ms?: number;
  /** Version remplacée dont les données doivent être migrées à la prochaine activation. */
  migrateFrom?: string;
  disposers: (() => void)[];
}

export interface ModuleProblem {
  moduleId: string;
  kind: 'missing-dependency' | 'version-mismatch' | 'cycle';
  message: string;
}

export function isLazy(source: ModuleSource): source is LazyModule {
  return typeof (source as LazyModule).load === 'function';
}

export function isModuleSource(value: unknown): value is ModuleSource {
  if (!value || typeof value !== 'object') return false;
  const v = value as Partial<ModuleDefinition & LazyModule>;
  return !!v.manifest && (typeof v.setup === 'function' || typeof v.load === 'function');
}

const ID_RE = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/;

export class ModuleRegistry {
  private readonly records = new Map<string, Record_>();
  private readonly bundled = new Map<string, ModuleSource>();
  private readonly services = new Map<string, unknown>();

  constructor(
    private readonly bus: EventBus<AnyEvents>,
    private readonly storage: StorageAdapter,
    private readonly logger: Logger,
  ) {}

  /** Met un service à disposition de tous les modules (ctx.service(name)). */
  provide(name: string, service: unknown): this {
    this.services.set(name, service);
    return this;
  }

  register(source: ModuleSource): this {
    const m = source.manifest;
    if (!ID_RE.test(m.id)) throw new Error(`Identifiant de module invalide : « ${m.id} »`);
    if (!isValidVersion(m.version)) throw new Error(`Version invalide pour ${m.id} : « ${m.version} »`);
    if (this.records.has(m.id)) throw new Error(`Module déjà enregistré : ${m.id} (utilisez replace)`);
    this.records.set(m.id, { source, status: 'registered', disposers: [] });
    if (!this.bundled.has(m.id)) this.bundled.set(m.id, source);
    this.bus.emit('module:registered', { id: m.id, version: m.version });
    return this;
  }

  registerAll(sources: ModuleSource[]): this {
    sources.forEach((s) => this.register(s));
    return this;
  }

  has(id: string): boolean {
    return this.records.has(id);
  }

  manifest(id: string): ModuleManifest | undefined {
    return this.records.get(id)?.source.manifest;
  }

  /** Version livrée avec l'application (avant toute mise à jour). */
  bundledSource(id: string): ModuleSource | undefined {
    return this.bundled.get(id);
  }

  status(id: string): ModuleStatus | undefined {
    return this.records.get(id)?.status;
  }

  list(filter?: (m: ModuleManifest) => boolean): ModuleInfo[] {
    const out: ModuleInfo[] = [];
    for (const r of this.records.values()) {
      if (filter && !filter(r.source.manifest)) continue;
      out.push({ manifest: r.source.manifest, status: r.status, error: r.error, activatedInMs: r.ms });
    }
    return out;
  }

  children(parentId: string): ModuleManifest[] {
    return this.list((m) => m.parent === parentId).map((i) => i.manifest);
  }

  /** Modules qui dépendent directement de `id`. */
  dependents(id: string): string[] {
    return this.list((m) => !!m.dependencies && id in m.dependencies).map((i) => i.manifest.id);
  }

  /** Vérifie la cohérence du graphe : dépendances manquantes, versions, cycles. */
  validate(): ModuleProblem[] {
    const problems: ModuleProblem[] = [];
    for (const { source } of this.records.values()) {
      const m = source.manifest;
      for (const [dep, range] of Object.entries(m.dependencies ?? {})) {
        const d = this.manifest(dep);
        if (!d) problems.push({ moduleId: m.id, kind: 'missing-dependency', message: `${m.id} requiert ${dep}` });
        else if (!satisfies(d.version, range, true))
          problems.push({
            moduleId: m.id,
            kind: 'version-mismatch',
            message: `${m.id} requiert ${dep}@${range}, présent : ${d.version}`,
          });
      }
    }
    try {
      this.activationOrder([...this.records.keys()]);
    } catch (e) {
      problems.push({ moduleId: '*', kind: 'cycle', message: (e as Error).message });
    }
    return problems;
  }

  /** Ordre d'activation (dépendances d'abord), par tri topologique. */
  activationOrder(ids: string[]): string[] {
    const order: string[] = [];
    const state = new Map<string, 1 | 2>(); // 1 = en cours, 2 = fait
    const visit = (id: string, path: string[]) => {
      const s = state.get(id);
      if (s === 2) return;
      if (s === 1) throw new Error(`Dépendance circulaire : ${[...path, id].join(' → ')}`);
      const m = this.manifest(id);
      if (!m) throw new Error(`Module inconnu : ${id}`);
      state.set(id, 1);
      for (const dep of Object.keys(m.dependencies ?? {})) visit(dep, [...path, id]);
      state.set(id, 2);
      order.push(id);
    };
    ids.forEach((id) => visit(id, []));
    return order;
  }

  async activate<API = unknown>(id: string): Promise<API> {
    const r = this.records.get(id);
    if (!r) throw new Error(`Module inconnu : ${id}`);
    if (r.status === 'active') return r.api as API;
    if (r.pending) return r.pending as Promise<API>;

    const run = async (): Promise<API> => {
      const started = now();
      r.status = 'activating';
      const m = r.source.manifest;
      try {
        for (const [dep, range] of Object.entries(m.dependencies ?? {})) {
          const d = this.manifest(dep);
          if (!d) throw new Error(`${id} requiert ${dep}, absent`);
          if (!satisfies(d.version, range, true)) throw new Error(`${id} requiert ${dep}@${range}, présent : ${d.version}`);
          await this.activate(dep);
        }
        const def = r.def ?? (r.def = await loadDefinition(r.source));
        const ctx = r.ctx ?? (r.ctx = this.createContext(def.manifest, r));
        if (r.migrateFrom !== undefined) {
          if (def.migrate) await def.migrate(r.migrateFrom, ctx);
          r.migrateFrom = undefined;
        }
        r.api = await def.setup(ctx);
        r.status = 'active';
        r.error = undefined;
        r.ms = Math.round((now() - started) * 100) / 100;
        this.bus.emit('module:activated', { id, version: m.version, ms: r.ms });
        return r.api as API;
      } catch (e) {
        r.status = 'failed';
        r.error = (e as Error).message;
        this.logger.error(`activation de ${id} impossible`, e);
        this.bus.emit('module:failed', { id, error: r.error });
        throw e;
      } finally {
        r.pending = undefined;
      }
    };
    r.pending = run();
    return r.pending as Promise<API>;
  }

  /** Active plusieurs modules (tous par défaut) en respectant les dépendances. */
  async activateAll(filter?: (m: ModuleManifest) => boolean): Promise<ModuleInfo[]> {
    const ids = this.list(filter).map((i) => i.manifest.id);
    for (const id of this.activationOrder(ids)) {
      try {
        await this.activate(id);
      } catch {
        // déjà journalisé ; les autres modules continuent de démarrer
      }
    }
    return this.list(filter);
  }

  /** Désactive un module et, d'abord, tous ceux qui en dépendent. Renvoie les ids désactivés. */
  async deactivate(id: string): Promise<string[]> {
    const r = this.records.get(id);
    if (!r || r.status !== 'active') return [];
    const stopped: string[] = [];
    for (const dep of this.dependents(id)) stopped.push(...(await this.deactivate(dep)));
    try {
      if (r.def?.teardown && r.ctx) await r.def.teardown(r.api, r.ctx);
    } finally {
      for (const fn of r.disposers.splice(0)) {
        try {
          fn();
        } catch (e) {
          this.logger.warn(`nettoyage de ${id}`, e);
        }
      }
      r.status = 'inactive';
      r.api = undefined;
      this.bus.emit('module:deactivated', { id });
    }
    stopped.push(id);
    return stopped;
  }

  api<API = unknown>(id: string): API {
    const r = this.records.get(id);
    if (!r || r.status !== 'active') throw new Error(`Module non actif : ${id}`);
    return r.api as API;
  }

  tryApi<API = unknown>(id: string): API | undefined {
    const r = this.records.get(id);
    return r?.status === 'active' ? (r.api as API) : undefined;
  }

  /**
   * Remplace un module par une autre version (mise à jour ou retour arrière), à chaud :
   * les modules dépendants sont arrêtés puis redémarrés, les données du module sont conservées
   * et sa fonction migrate() est appelée.
   */
  async replace(source: ModuleSource, options: { force?: boolean } = {}): Promise<void> {
    const id = source.manifest.id;
    const r = this.records.get(id);
    if (!r) {
      this.register(source);
      return;
    }
    if (!isValidVersion(source.manifest.version)) throw new Error(`Version invalide : ${source.manifest.version}`);
    const from = r.source.manifest.version;
    const to = source.manifest.version;

    if (!options.force) {
      for (const depId of this.dependents(id)) {
        const range = this.manifest(depId)?.dependencies?.[id];
        if (range && !satisfies(to, range, true)) {
          throw new Error(`${depId} requiert ${id}@${range} : la version ${to} le casserait`);
        }
      }
    }

    const wasActive = r.status === 'active';
    const stopped = wasActive ? await this.deactivate(id) : [];

    r.source = source;
    r.def = undefined;
    r.ctx = undefined;
    r.status = 'registered';
    r.error = undefined;
    r.migrateFrom ??= from;

    if (wasActive) {
      // Redémarre le module (migration comprise) puis ses dépendants, dans l'ordre.
      for (const sid of this.activationOrder(stopped)) {
        try {
          await this.activate(sid);
        } catch {
          // journalisé par activate()
        }
      }
    }
    this.bus.emit('module:updated', { id, from, to });
  }

  private createContext(manifest: ModuleManifest, record: Record_): ModuleContext {
    const declared = new Set(Object.keys(manifest.dependencies ?? {}));
    return {
      manifest,
      logger: this.logger.child(manifest.id),
      storage: namespaced(this.storage, `mod:${manifest.id}`),
      bus: this.bus,
      use: <T>(dep: string): T => {
        if (!declared.has(dep)) throw new Error(`${manifest.id} doit déclarer la dépendance ${dep}`);
        return this.api<T>(dep);
      },
      service: <T>(name: string): T => {
        if (!this.services.has(name)) throw new Error(`Service indisponible : ${name}`);
        return this.services.get(name) as T;
      },
      onDispose: (fn) => {
        record.disposers.push(fn);
      },
    };
  }
}

async function loadDefinition(source: ModuleSource): Promise<ModuleDefinition> {
  if (!isLazy(source)) return source;
  const loaded = await source.load();
  const def = 'default' in loaded ? loaded.default : loaded;
  if (def.manifest.id !== source.manifest.id || def.manifest.version !== source.manifest.version) {
    throw new Error(
      `Le module chargé (${def.manifest.id}@${def.manifest.version}) ne correspond pas au manifeste ` +
        `(${source.manifest.id}@${source.manifest.version})`,
    );
  }
  return def;
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
