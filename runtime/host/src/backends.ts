import type { EngineEvent, Job, RunResult } from './job.ts';
import type { RuntimeBackend } from './runtime.ts';

/** Messages échangés avec le worker du Runtime. */
export type ToWorker = { type: 'run'; job: Job };
export type FromWorker = EngineEvent | { type: 'crash'; message: string };

/**
 * Moteur dans un worker dédié, créé pour **une seule** exécution puis détruit : rien ne passe
 * d'une exécution à l'autre, et l'arrêt forcé est immédiat (`terminate`).
 */
export function workerBackend(createWorker: () => Worker): RuntimeBackend {
  return {
    id: 'worker-wasm',
    isolation: 'QuickJS (WebAssembly) dans un worker dédié, sans réseau ni écriture',
    start(job, onEvent) {
      const worker = createWorker();
      let settle!: (r: RunResult) => void;
      let fail!: (e: Error) => void;
      const done = new Promise<RunResult>((res, rej) => {
        settle = res;
        fail = rej;
      });
      worker.onmessage = (e: MessageEvent<FromWorker>) => {
        const msg = e.data;
        if (msg.type === 'crash') {
          worker.terminate();
          fail(new Error(msg.message));
          return;
        }
        onEvent(msg);
        if (msg.type === 'done') {
          worker.terminate();
          settle(msg.result);
        }
      };
      worker.onerror = (e) => {
        e.preventDefault();
        worker.terminate();
        fail(new Error(e.message || 'le worker du Runtime a échoué'));
      };
      worker.postMessage({ type: 'run', job } satisfies ToWorker);
      return { done, kill: () => worker.terminate() };
    },
  };
}

/**
 * Moteur dans le même fil d'exécution : **uniquement pour les tests automatisés** (Node).
 * L'isolation WebAssembly reste la même, mais l'arrêt forcé ne peut pas interrompre un calcul.
 */
export function inlineBackend(execute: (job: Job, onEvent: (e: EngineEvent) => void) => Promise<RunResult>): RuntimeBackend {
  return {
    id: 'inline-test',
    isolation: 'QuickJS (WebAssembly), même fil (tests)',
    start(job, onEvent) {
      let killed = false;
      const done = execute(job, (e) => {
        if (!killed) onEvent(e);
      });
      return {
        done,
        kill: () => {
          killed = true;
        },
      };
    },
  };
}
