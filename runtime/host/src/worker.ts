/// <reference lib="webworker" />
import type { FromWorker, ToWorker } from './backends.ts';
import { executeIsolated } from './sandbox.ts';

/**
 * Worker du Runtime : reçoit un seul travail, l'exécute dans QuickJS (WebAssembly), renvoie
 * le journal et le résultat. Il n'a reçu ni stockage, ni clé, ni accès à la page.
 */
const scope = self as unknown as DedicatedWorkerGlobalScope;
const post = (m: FromWorker) => scope.postMessage(m);
let used = false;

scope.onmessage = (e: MessageEvent<ToWorker>) => {
  if (used || e.data?.type !== 'run') return;
  used = true;
  executeIsolated(e.data.job, post).catch((err: unknown) => post({ type: 'crash', message: (err as Error).message ?? String(err) }));
};
