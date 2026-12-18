/**
 * Mode d'affichage (décision U-6, phase 13c) : Débutant par défaut, Expert pour tout voir.
 * Un seul réglage pour toute l'application, mémorisé sur l'appareil.
 */
import { useSyncExternalStore } from 'react';
import type { Mode } from './spaces.ts';

export const MODE_KEY = 'forge.mode';
const listeners = new Set<() => void>();

export function readMode(): Mode {
  try {
    return globalThis.localStorage?.getItem(MODE_KEY) === 'expert' ? 'expert' : 'beginner';
  } catch {
    return 'beginner';
  }
}

export function setMode(mode: Mode): void {
  try {
    globalThis.localStorage?.setItem(MODE_KEY, mode);
  } catch {
    // Réglage non mémorisé : il s'applique jusqu'à la fermeture.
  }
  memory = mode;
  listeners.forEach((l) => l());
}

let memory: Mode | null = null;

function subscribe(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === MODE_KEY) {
      memory = null;
      cb();
    }
  };
  globalThis.addEventListener?.('storage', onStorage);
  return () => {
    listeners.delete(cb);
    globalThis.removeEventListener?.('storage', onStorage);
  };
}

export function useMode(): Mode {
  return useSyncExternalStore(subscribe, () => (memory ??= readMode()));
}
