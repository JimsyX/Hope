/** Événements émis par le cerveau. Chaque application peut y ajouter les siens. */
export type CoreEvents = {
  'module:registered': { id: string; version: string };
  'module:activated': { id: string; version: string; ms: number };
  'module:deactivated': { id: string };
  'module:failed': { id: string; error: string };
  'module:updated': { id: string; from: string; to: string };
  'update:available': { targetId: string; current: string; latest: string; breaking: boolean };
  'update:applied': { targetId: string; kind: string; from: string; to: string };
  'update:rolledback': { targetId: string; kind: string; from: string; to: string };
  'kernel:ready': { app: string; modules: number; ms: number };
};

/** Bus ouvert : événements du cerveau + événements propres à chaque application. */
export type AnyEvents = CoreEvents & Record<string, unknown>;
