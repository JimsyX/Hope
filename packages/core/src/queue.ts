import { createId } from './id.ts';

/**
 * File de tâches à priorités, avec limite de concurrence, progression et annulation.
 * Sert aux rendus et exports de Forge, aux traitements de Hope, aux chargements de Boreal.
 */

export type TaskStatus = 'en attente' | 'en cours' | 'terminée' | 'échouée' | 'annulée';

export interface TaskContext {
  signal: AbortSignal;
  progress(ratio: number): void;
}

export interface TaskInfo {
  id: string;
  label: string;
  priority: number;
  status: TaskStatus;
  progress: number;
  error?: string;
}

interface Entry<T> extends TaskInfo {
  run: (ctx: TaskContext) => Promise<T>;
  controller: AbortController;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
  seq: number;
}

export class TaskQueue {
  private readonly tasks = new Map<string, Entry<unknown>>();
  private running = 0;
  private seq = 0;
  private readonly listeners = new Set<(task: TaskInfo) => void>();

  constructor(private readonly concurrency = 2) {
    if (concurrency < 1) throw new RangeError('La concurrence doit être ≥ 1');
  }

  /** Ajoute une tâche. Priorité haute = exécutée plus tôt (défaut 0). */
  add<T>(label: string, run: (ctx: TaskContext) => Promise<T>, priority = 0): { id: string; done: Promise<T> } {
    const id = createId('task');
    let resolve!: (v: T) => void;
    let reject!: (e: unknown) => void;
    const done = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    // Évite les rejets non gérés si personne n'attend le résultat (ex. tâche annulée).
    done.catch(() => undefined);
    const entry: Entry<T> = { id, label, priority, status: 'en attente', progress: 0, run, controller: new AbortController(), resolve, reject, seq: this.seq++ };
    this.tasks.set(id, entry as Entry<unknown>);
    this.notify(entry);
    this.pump();
    return { id, done };
  }

  cancel(id: string): boolean {
    const t = this.tasks.get(id);
    if (!t || (t.status !== 'en attente' && t.status !== 'en cours')) return false;
    t.controller.abort();
    if (t.status === 'en attente') this.finish(t, 'annulée', new Error('Tâche annulée'));
    return true;
  }

  list(): TaskInfo[] {
    return [...this.tasks.values()].map(info);
  }

  /** Retire les tâches terminées, échouées ou annulées de la liste. */
  prune(): void {
    for (const [id, t] of this.tasks) if (t.status !== 'en attente' && t.status !== 'en cours') this.tasks.delete(id);
  }

  subscribe(listener: (task: TaskInfo) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private pump(): void {
    while (this.running < this.concurrency) {
      let next: Entry<unknown> | undefined;
      for (const t of this.tasks.values()) {
        if (t.status !== 'en attente') continue;
        if (!next || t.priority > next.priority || (t.priority === next.priority && t.seq < next.seq)) next = t;
      }
      if (!next) return;
      this.start(next);
    }
  }

  private start(t: Entry<unknown>): void {
    this.running++;
    t.status = 'en cours';
    this.notify(t);
    const ctx: TaskContext = {
      signal: t.controller.signal,
      progress: (r) => {
        t.progress = Math.max(0, Math.min(1, r));
        this.notify(t);
      },
    };
    t.run(ctx).then(
      (v) => {
        this.running--;
        if (t.controller.signal.aborted) this.finish(t, 'annulée', new Error('Tâche annulée'));
        else {
          t.progress = 1;
          this.finish(t, 'terminée', undefined, v);
        }
        this.pump();
      },
      (e) => {
        this.running--;
        this.finish(t, t.controller.signal.aborted ? 'annulée' : 'échouée', e);
        this.pump();
      },
    );
  }

  private finish(t: Entry<unknown>, status: TaskStatus, error?: unknown, value?: unknown): void {
    t.status = status;
    if (error) {
      t.error = error instanceof Error ? error.message : String(error);
      t.reject(error);
    } else t.resolve(value);
    this.notify(t);
  }

  private notify(t: TaskInfo): void {
    const snapshot = info(t);
    for (const l of this.listeners) l(snapshot);
  }
}

const info = (t: TaskInfo): TaskInfo => ({ id: t.id, label: t.label, priority: t.priority, status: t.status, progress: t.progress, error: t.error });
