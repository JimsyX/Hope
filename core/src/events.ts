type Handler<P> = (payload: P) => void;
type AnyHandler<E> = <K extends keyof E>(type: K, payload: E[K]) => void;

/**
 * Bus d'événements typé : c'est le système nerveux du cerveau.
 * Les modules communiquent par événements plutôt que par dépendances directes.
 * Une erreur dans un écouteur n'empêche jamais les autres d'être appelés.
 */
export class EventBus<E extends Record<string, unknown>> {
  private readonly handlers = new Map<keyof E, Set<Handler<never>>>();
  private readonly wildcard = new Set<AnyHandler<E>>();

  constructor(private readonly onError: (error: unknown, type: keyof E) => void = defaultOnError) {}

  on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(handler as Handler<never>);
    return () => this.off(type, handler);
  }

  once<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
    const off = this.on(type, (payload) => {
      off();
      handler(payload);
    });
    return off;
  }

  off<K extends keyof E>(type: K, handler: Handler<E[K]>): void {
    const set = this.handlers.get(type);
    if (!set) return;
    set.delete(handler as Handler<never>);
    if (set.size === 0) this.handlers.delete(type);
  }

  /** Écoute tous les événements (journalisation, synchronisation, outils de debug). */
  onAny(handler: AnyHandler<E>): () => void {
    this.wildcard.add(handler);
    return () => this.wildcard.delete(handler);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const set = this.handlers.get(type);
    if (set) {
      for (const h of [...set]) {
        try {
          (h as Handler<E[K]>)(payload);
        } catch (e) {
          this.onError(e, type);
        }
      }
    }
    for (const h of [...this.wildcard]) {
      try {
        h(type, payload);
      } catch (e) {
        this.onError(e, type);
      }
    }
  }

  listenerCount(type?: keyof E): number {
    if (type !== undefined) return this.handlers.get(type)?.size ?? 0;
    let n = this.wildcard.size;
    for (const s of this.handlers.values()) n += s.size;
    return n;
  }

  clear(): void {
    this.handlers.clear();
    this.wildcard.clear();
  }
}

function defaultOnError(error: unknown, type: PropertyKey): void {
  // eslint-disable-next-line no-console
  console.error(`[eco:events] écouteur en échec pour « ${String(type)} »`, error);
}
