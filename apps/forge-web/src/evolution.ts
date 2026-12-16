import { toBlueprintV1, type Project } from '@eco/forge';
import { namespaced } from '@eco/core';
import { BLUEPRINT_FILE, blueprintChecks, Evolution, MemoryRepository } from '@eco/evolution';
import { localUserGate } from './control.ts';
import { appStorage } from './platform.ts';

export const HUMAN_AUTHOR = 'humain:local';
export const blueprintJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/**
 * Un dépôt de versions par projet (chargé à la demande), partagé par l'onglet Blueprint
 * et les agents : une proposition de l'Architecte apparaît dans l'onglet Blueprint.
 */
const evolutions = new Map<string, Promise<Evolution>>();
export function evolutionFor(project: Project): Promise<Evolution> {
  let evo = evolutions.get(project.id);
  if (!evo) {
    evo = (async () => {
      const e = new Evolution({
        repo: new MemoryRepository(namespaced(appStorage(), `eco:forge:evolution:${project.id}`)),
        gate: localUserGate,
        target: project.id,
        label: `Blueprint de « ${project.name} »`,
        checks: blueprintChecks(),
      });
      await e.init({ [BLUEPRINT_FILE]: blueprintJson(toBlueprintV1(project)) }, HUMAN_AUTHOR);
      return e;
    })();
    evolutions.set(project.id, evo);
    evo.catch(() => evolutions.delete(project.id));
  }
  return evo;
}
