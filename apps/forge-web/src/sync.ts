import { namespaced } from '@eco/core';
import type { SyncEngine } from '@eco/sync';
import { localUserGate } from './control.ts';
import { forgetProject } from './evolution.ts';
import { forge } from './forge.ts';
import { appStorage, isDesktop, isMobileApp } from './platform.ts';
import { SPACES } from './project-spaces.ts';
import { forgeSyncSources } from './sync-sources.ts';

/**
 * Forge Sync côté application : le moteur de @eco/sync et les trois sources de Forge
 * (projets, historiques, brouillons : sync-sources.ts). Chargé à la demande (page « Synchronisation »).
 */
let instance: Promise<SyncEngine> | null = null;
export function loadSync(): Promise<SyncEngine> {
  return (instance ??= import('@eco/sync').then((m) => {
    const storage = appStorage();
    return new m.SyncEngine({
      brand: 'forge',
      storage: namespaced(storage, SPACES.sync),
      sources: forgeSyncSources({ storage, core: () => forge.core(), forget: forgetProject, sync: m }),
      gate: localUserGate,
      defaultDeviceName: isMobileApp ? 'Téléphone' : isDesktop ? 'Ordinateur' : 'Navigateur',
    });
  }));
}
