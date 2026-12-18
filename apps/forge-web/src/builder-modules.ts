// Chargeur des modules créés avec Forge Builder (phase 12e, ADR-108).
// Ce fichier est Forge Core : il découvre `modules/<nom>/`, vérifie chaque fiche, demande ton accord
// avant la première activation (« Activer un module créé avec Forge », toujours demandée) et donne
// à chaque module un contexte restreint. Ajouter un module ne touche jamais ce fichier.
import { createLogger, EventBus, ModuleRegistry, namespaced, type AnyEvents, type Gate, type Logger, type ModuleDefinition, type StorageAdapter } from '@eco/core';
import { checkBuilderModule, type BuilderFiles, type BuilderModuleCheck, type ContractIssue } from '@eco/contracts';
import type { BuilderModule, BuilderModuleContext } from '../../../modules/contract.ts';

export interface DiscoveredModule {
  folder: string;
  /** Fichiers du dossier (nom relatif → contenu), embarqués à la construction. */
  files: BuilderFiles;
  /** Charge le code (fichier séparé, seulement à l'activation). */
  load?: () => Promise<unknown>;
}

/** Les dossiers `modules/<nom>/` présents dans CETTE version de Forge (aucun téléchargement). */
export function discoverBuilderModules(): DiscoveredModule[] {
  const texts = import.meta.glob('../../../modules/*/*', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const code = import.meta.glob('../../../modules/*/index.ts');
  const byFolder = new Map<string, DiscoveredModule>();
  const folderOf = (key: string) => /\/modules\/([^/]+)\/([^/]+)$/.exec(key);
  for (const [key, text] of Object.entries(texts)) {
    const m = folderOf(key);
    if (!m) continue;
    const entry = byFolder.get(m[1]!) ?? { folder: m[1]!, files: {} };
    entry.files[m[2]!] = text;
    byFolder.set(m[1]!, entry);
  }
  for (const [key, load] of Object.entries(code)) {
    const m = folderOf(key);
    if (m && byFolder.has(m[1]!)) byFolder.get(m[1]!)!.load = load;
  }
  return [...byFolder.values()].sort((a, b) => a.folder.localeCompare(b.folder));
}

export type BuilderModuleStatus = 'invalide' | 'desactive' | 'modifie' | 'actif' | 'erreur';

export interface BuilderModuleInfo extends BuilderModuleCheck {
  status: BuilderModuleStatus;
  error?: string;
}

/** Activation accordée : pour cette version et ce contenu exact. */
interface Enabled {
  version: string;
  digest: string;
  at: string;
}

export interface BuilderHostDeps {
  modules: DiscoveredModule[];
  storage: StorageAdapter;
  gate: Gate;
  logger?: Logger;
  now?: () => Date;
}

export const moduleTarget = (info: Pick<BuilderModuleCheck, 'id' | 'digest'> & { version: string }) => `${info.id}@${info.version}#${info.digest}`;

const notice = (problems: ContractIssue[]) => problems.map((p) => `${p.path} : ${p.message}`).join(' ; ');

/** Contexte restreint : stockage du module, messages en son nom, ses dépendances de Builder. */
function restrict(ctx: Parameters<ModuleDefinition['setup']>[0], bus: EventBus<AnyEvents>, deps: Set<string>): BuilderModuleContext {
  const id = ctx.manifest.id;
  const own = (event: string) => {
    const name = String(event);
    if (!/^[a-z0-9][a-z0-9._-]{0,60}$/i.test(name)) throw new Error(`Nom d’événement invalide : « ${name} »`);
    return `${id}:${name}`;
  };
  return Object.freeze({
    id,
    version: ctx.manifest.version,
    log: (message: string) => ctx.logger.info(String(message).slice(0, 500)),
    storage: Object.freeze({
      get: async (key: string) => {
        const raw = await ctx.storage.get(String(key));
        return raw === null ? undefined : (JSON.parse(raw) as unknown);
      },
      set: (key: string, value: unknown) => ctx.storage.set(String(key), JSON.stringify(value) ?? 'null'),
      remove: (key: string) => ctx.storage.delete(String(key)),
      keys: () => ctx.storage.keys(),
    }),
    emit: (event: string, payload?: unknown) => bus.emit(own(event), structuredClone(payload)),
    on: (event: string, listener: (payload: unknown) => void) => {
      const name = String(event);
      const full = name.includes(':') ? name : own(name);
      const owner = full.slice(0, full.indexOf(':'));
      if (owner !== id && !deps.has(owner)) throw new Error(`${id} n’écoute que ses propres messages et ceux de ses dépendances.`);
      const off = bus.on(full, (payload) => listener(structuredClone(payload)));
      ctx.onDispose(off);
      return off;
    },
    use: <T,>(dep: string) => ctx.use<T>(dep),
    onDispose: (fn: () => void) => ctx.onDispose(fn),
  });
}

const isBuilderModule = (v: unknown): v is BuilderModule => !!v && typeof v === 'object' && typeof (v as BuilderModule).setup === 'function';

export function createBuilderHost(deps: BuilderHostDeps) {
  const now = deps.now ?? (() => new Date());
  const logger = deps.logger ?? createLogger('builder', 'warn');
  const space = namespaced(deps.storage, 'builder-modules');
  // Un registre à part, avec son propre bus : un module de Builder ne voit aucun module, service ou événement de Forge.
  const bus = new EventBus<AnyEvents>();
  const registry = new ModuleRegistry(bus, namespaced(deps.storage, 'builder-data'), logger);
  const checks = new Map<string, { check: BuilderModuleCheck; source: DiscoveredModule }>();
  const errors = new Map<string, string>();
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((l) => l());

  for (const source of deps.modules) {
    const check = checkBuilderModule(source.folder, source.files);
    if (!source.load) check.problems.push({ path: `modules/${source.folder}/index.ts`, message: 'code du module introuvable dans cette version de Forge' });
    checks.set(check.id, { check, source });
    if (check.problems.length > 0 || !check.manifest) continue;
    const manifest = check.manifest;
    const declared = new Set(Object.keys(manifest.dependencies));
    const load = source.load!;
    registry.register({
      manifest: { id: manifest.id, name: manifest.name, version: manifest.version, description: manifest.description, kind: manifest.kind, apps: ['forge'], dependencies: manifest.dependencies, ...(manifest.icon && { icon: manifest.icon }) },
      async load() {
        const loaded = (await load()) as { default?: unknown };
        const mod = loaded?.default;
        if (!isBuilderModule(mod)) throw new Error(`${manifest.id} : « index.ts » doit exporter par défaut un module ({ setup(ctx) { … } }).`);
        const definition: ModuleDefinition = {
          manifest: { id: manifest.id, name: manifest.name, version: manifest.version },
          setup: (ctx) => mod.setup(restrict(ctx, bus, declared)),
          ...(mod.teardown && { teardown: (api: unknown) => mod.teardown!(api) }),
        };
        return definition;
      },
    });
  }

  async function enabled(): Promise<Record<string, Enabled>> {
    const raw = await space.get('enabled');
    return raw ? (JSON.parse(raw) as Record<string, Enabled>) : {};
  }
  async function saveEnabled(map: Record<string, Enabled>): Promise<void> {
    await space.set('enabled', JSON.stringify(map));
  }

  function get(id: string) {
    const entry = checks.get(id);
    if (!entry) throw new Error(`Module inconnu : ${id}`);
    return entry;
  }

  async function activate(id: string): Promise<void> {
    try {
      await registry.activate(id);
      errors.delete(id);
    } catch (e) {
      errors.set(id, e instanceof Error ? e.message : String(e));
      throw e;
    } finally {
      changed();
    }
  }

  return {
    /** Tous les dossiers trouvés, avec leur état. */
    async list(): Promise<BuilderModuleInfo[]> {
      const on = await enabled();
      return [...checks.values()].map(({ check }) => {
        const grant = on[check.id];
        let status: BuilderModuleStatus;
        if (check.problems.length > 0 || !check.manifest) status = 'invalide';
        else if (errors.has(check.id)) status = 'erreur';
        else if (registry.status(check.id) === 'active') status = 'actif';
        else if (grant && (grant.digest !== check.digest || grant.version !== check.manifest.version)) status = 'modifie';
        else status = 'desactive';
        return { ...check, status, ...(errors.has(check.id) && { error: errors.get(check.id)! }) };
      });
    },

    /** Au démarrage : réactive les modules autorisés, seulement si leur contenu n'a pas changé. */
    async start(): Promise<void> {
      const on = await enabled();
      for (const id of registry.activationOrder(Object.keys(on).filter((id) => registry.has(id)))) {
        const { check } = get(id);
        if (on[id]!.digest !== check.digest || on[id]!.version !== check.manifest!.version) continue;
        await activate(id).catch((e: unknown) => logger.warn(`${id} : ${e instanceof Error ? e.message : String(e)}`));
      }
    },

    /** Première activation (ou après un changement) : ton accord, pour ce contenu exact, puis activation. */
    async enable(id: string): Promise<void> {
      const { check } = get(id);
      if (check.problems.length > 0 || !check.manifest) throw new Error(`Ce module ne peut pas être activé : ${notice(check.problems)}`);
      const manifest = check.manifest;
      const on = await enabled();
      for (const dep of Object.keys(manifest.dependencies)) {
        if (registry.status(dep) !== 'active') throw new Error(`Active d’abord « ${dep} », dont ce module dépend.`);
      }
      await deps.gate.authorize({
        kind: 'module.enable',
        target: moduleTarget({ id, version: manifest.version, digest: check.digest }),
        reason: `Activer « ${manifest.name} », un module créé avec Forge Builder. Il ne pourra utiliser que son propre stockage et ses propres messages : ni réseau, ni fichiers, ni autres modules de Forge, ni secrets.`,
        details: { module: id, version: manifest.version, description: manifest.description, empreinte: check.digest },
      });
      await saveEnabled({ ...on, [id]: { version: manifest.version, digest: check.digest, at: now().toISOString() } });
      await activate(id);
    },

    /** Désactiver (et oublier l'accord) : aucune autorisation nécessaire pour retirer. */
    async disable(id: string): Promise<void> {
      get(id);
      const off = registry.status(id) === 'active' ? await registry.deactivate(id) : [];
      const on = await enabled();
      for (const x of [id, ...off]) delete on[x];
      await saveEnabled(on);
      errors.delete(id);
      changed();
    },

    /** API d'un module actif (pour l'interface de Builder). */
    api<T>(id: string): T | undefined {
      return registry.tryApi<T>(id);
    },

    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export type BuilderHost = ReturnType<typeof createBuilderHost>;
