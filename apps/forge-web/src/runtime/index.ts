import { namespaced } from '@eco/core';
import type { Runtime } from '@eco/runtime';
import { localUserGate } from '../control.ts';
import { SPACES } from '../project-spaces.ts';
import { appStorage } from '../platform.ts';

/**
 * Forge Runtime côté interface (chargé à la demande). Chaque exécution passe par Forge Control
 * (`system.exec` : approbation humaine), tourne dans un worker dédié et est inscrite au journal.
 */
let instance: Promise<Runtime> | null = null;
export function loadRuntime(): Promise<Runtime> {
  return (instance ??= import('@eco/runtime').then(
    ({ Runtime, workerBackend }) =>
      new Runtime({
        gate: localUserGate,
        backend: workerBackend(() => new Worker(new URL('./sandbox.worker.ts', import.meta.url), { type: 'module', name: 'forge-runtime' })),
        journal: namespaced(appStorage(), SPACES.runtime),
      }),
  ));
}
