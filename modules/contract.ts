// Contrat des modules créés avec Forge Builder (phase 12e, ADR-108).
// Ce fichier est Forge Core (forge.zones.json › protect) : un module de Builder n'en importe que les types.
// Le contexte qu'un module reçoit est volontairement petit : rien n'y donne accès au réseau, aux fichiers,
// aux autres modules de Forge, à Forge Control ou aux secrets.

/** Stockage propre au module (les autres modules et Forge ne le partagent pas). */
export interface BuilderStorage {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  keys(): Promise<string[]>;
}

export interface BuilderModuleContext {
  /** Identifiant du module : « builder.<nom> ». */
  readonly id: string;
  readonly version: string;
  /** Message dans le journal technique de Forge (préfixé par l'identifiant du module). */
  log(message: string): void;
  storage: BuilderStorage;
  /** Émet « <id>:<événement> » : un module ne parle qu'en son nom. */
  emit(event: string, payload?: unknown): void;
  /** Écoute ses propres événements, ou ceux d'un module de Builder dont il dépend (« builder.x:… »). */
  on(event: string, listener: (payload: unknown) => void): () => void;
  /** API d'un module de Builder déclaré dans « dependencies ». */
  use<T>(id: string): T;
  /** Nettoyage à la désactivation. */
  onDispose(fn: () => void): void;
}

export interface BuilderModule<API = unknown> {
  setup(ctx: BuilderModuleContext): API | Promise<API>;
  teardown?(api: API): void | Promise<void>;
}

/** Contexte de test : stockage en mémoire, événements relevés dans `events`. */
export function testContext(id: string, version = '0.1.0'): BuilderModuleContext & { events: { event: string; payload: unknown }[]; logs: string[] } {
  const data = new Map<string, unknown>();
  const events: { event: string; payload: unknown }[] = [];
  const logs: string[] = [];
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  return {
    id,
    version,
    events,
    logs,
    log: (message) => void logs.push(message),
    storage: {
      get: async (key) => (data.has(key) ? structuredClone(data.get(key)) : undefined),
      set: async (key, value) => void data.set(key, structuredClone(value)),
      remove: async (key) => void data.delete(key),
      keys: async () => [...data.keys()].sort(),
    },
    emit(event, payload) {
      const name = `${id}:${event}`;
      events.push({ event: name, payload });
      listeners.get(name)?.forEach((l) => l(payload));
    },
    on(event, listener) {
      const name = event.includes(':') ? event : `${id}:${event}`;
      const set = listeners.get(name) ?? new Set();
      set.add(listener);
      listeners.set(name, set);
      return () => set.delete(listener);
    },
    use() {
      throw new Error('Aucune dépendance dans le contexte de test.');
    },
    onDispose() {},
  };
}
