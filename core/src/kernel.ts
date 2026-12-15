import { EventBus } from './events.ts';
import { openGate, type Gate } from './gate.ts';
import { createLogger, type Logger, type LogLevel } from './logger.ts';
import { isModuleSource, ModuleRegistry, type EcosystemApp, type ModuleSource } from './registry.ts';
import { defaultStorage, namespaced, type StorageAdapter } from './storage.ts';
import type { AnyEvents, CoreEvents } from './types.ts';
import { UpdateManager, type Release, type UpdateSource } from './updates.ts';

/**
 * Le noyau : point d'entrée unique du cerveau pour chaque application.
 *
 *   const kernel = createKernel({ app: 'forge', modules: forgeModules });
 *   await kernel.start();
 *
 * Il relie le bus d'événements, le registre de modules et le gestionnaire de mises à jour,
 * et fait de chaque module une cible de mise à jour (avec retour arrière).
 */

export interface KernelOptions {
  app: EcosystemApp;
  modules?: ModuleSource[];
  storage?: StorageAdapter;
  updateSources?: UpdateSource[];
  logLevel?: LogLevel;
  /** Porte d'autorisation des actions sensibles (fournie par Forge Control). */
  gate?: Gate;
}

export interface Kernel<E extends Record<string, unknown> = Record<string, never>> {
  readonly app: EcosystemApp;
  readonly bus: EventBus<CoreEvents & E>;
  readonly logger: Logger;
  readonly storage: StorageAdapter;
  readonly registry: ModuleRegistry;
  readonly updates: UpdateManager;
  /** Charge l'état, restaure les mises à jour installées et active les modules demandés. */
  start(options?: { activate?: 'all' | 'none' | string[] }): Promise<void>;
  stop(): Promise<void>;
}

export function createKernel<E extends Record<string, unknown> = Record<string, never>>(
  options: KernelOptions,
): Kernel<E> {
  const logger = createLogger(options.app, options.logLevel ?? 'warn');
  const storage = namespaced(options.storage ?? defaultStorage(), `eco:${options.app}`);
  const bus = new EventBus<CoreEvents & E>((e, type) => logger.error(`écouteur « ${String(type)} »`, e));
  const anyBus = bus as unknown as EventBus<AnyEvents>;
  const registry = new ModuleRegistry(anyBus, storage, logger.child('modules'));
  const updates = new UpdateManager({
    storage,
    bus: anyBus,
    sources: options.updateSources,
    gate: options.gate,
  });

  // Installateur des modules : remplacement à chaud via le registre.
  updates.setInstaller('module', {
    async install(_target, release) {
      if (!isModuleSource(release.payload)) throw new Error(`La version ${release.version} ne contient pas de module`);
      await registry.replace(release.payload);
    },
    async rollback(target, entry, releases) {
      const source = findModuleSource(registry, target.id, entry.from, releases);
      if (!source) throw new Error(`Version ${entry.from} de ${target.id} indisponible`);
      await registry.replace(source, { force: true });
    },
  });

  registry.provide('gate', options.gate ?? openGate);
  registry.provide('updates', updates).provide('registry', registry).provide('bus', bus).provide('app', options.app);
  registry.registerAll(options.modules ?? []);

  let started = false;

  return {
    app: options.app,
    bus,
    logger,
    storage,
    registry,
    updates,
    async start({ activate = 'all' } = {}) {
      if (started) return;
      started = true;
      const t0 = Date.now();
      await updates.init();
      const modules = registry.list();
      const tracked = modules.map((m) => m.manifest.id);
      const releases = await updates.releases(tracked);

      for (const { manifest } of modules) {
        const known = updates.get(manifest.id);
        await updates.track({ id: manifest.id, kind: 'module', name: manifest.name, version: known?.version ?? manifest.version });
        if (known && known.version !== manifest.version) {
          // Une mise à jour avait été installée : on la restaure si elle est toujours disponible.
          const source = findModuleSource(registry, manifest.id, known.version, releases);
          if (source) await registry.replace(source, { force: true });
          else
            await updates.recordChange(manifest.id, manifest.version, {
              note: `Version ${known.version} indisponible : retour à la version livrée`,
            });
        }
      }

      if (activate === 'all') await registry.activateAll();
      else if (Array.isArray(activate)) for (const id of registry.activationOrder(activate)) await registry.activate(id);

      anyBus.emit('kernel:ready', { app: options.app, modules: modules.length, ms: Date.now() - t0 });
    },
    async stop() {
      const active = registry.list().filter((m) => m.status === 'active').map((m) => m.manifest.id);
      for (const id of registry.activationOrder(active).reverse()) await registry.deactivate(id);
      started = false;
    },
  };
}

function findModuleSource(registry: ModuleRegistry, id: string, version: string, releases: Release[]): ModuleSource | null {
  const bundled = registry.bundledSource(id);
  if (bundled?.manifest.version === version) return bundled;
  const rel = releases.find((r) => r.targetId === id && r.version === version);
  return rel && isModuleSource(rel.payload) ? rel.payload : null;
}
