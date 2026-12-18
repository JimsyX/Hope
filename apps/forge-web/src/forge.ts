import { createForge, type Forge } from '@eco/forge';
import { localUserGate } from './control.ts';
import { appStorage, saveFile } from './platform.ts';
import { useEffect, useState, useSyncExternalStore } from 'react';

/** Instance unique de Forge pour l'application. */
export const forge: Forge = createForge({ logLevel: 'warn', gate: localUserGate, storage: appStorage() });

let ready: Promise<void> | null = null;
export function startForge(): Promise<void> {
  // Puis les modules créés avec Forge Builder que tu as activés (contenu inchangé seulement) :
  // un module en échec ne bloque jamais le démarrage de Forge, et Forge ne les attend pas.
  return (ready ??= forge.start().then(() => {
    void import('./builder-host.ts')
      .then(({ builderHost }) => builderHost.start())
      .catch((e: unknown) => console.warn('Modules de Builder :', e));
  }));
}

// Compteur incrémenté à chaque événement qui change l'état : les vues se redessinent alors.
// Les événements purement informatifs (ex. « update:available ») sont ignorés pour éviter
// qu'une vue qui vérifie les mises à jour ne se redessine en boucle.
const INFORMATIVE = new Set<string>(['update:available', 'module:registered']);
let tick = 0;
const listeners = new Set<() => void>();
forge.kernel.bus.onAny((type) => {
  if (INFORMATIVE.has(String(type))) return;
  tick++;
  listeners.forEach((l) => l());
});

/** Se redessine à chaque événement du bus (modules, mises à jour, projets…). */
export function useForgeTick(): number {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => tick,
  );
}

/** Exécute une fonction asynchrone dépendant de Forge et suit son état. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]): { data?: T; error?: string; loading: boolean; reload: () => void } {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    fn().then(
      (data) => alive && setState({ data, loading: false }),
      (e: unknown) => alive && setState({ error: e instanceof Error ? e.message : String(e), loading: false }),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { ...state, reload: () => setN((x) => x + 1) };
}

/** Enregistre un texte comme fichier : téléchargement (web) ou « Enregistrer sous » (ordinateur). */
export function download(filename: string, content: string, type = 'application/json'): void {
  saveFile(filename, content, type).catch((e: unknown) => console.error('Enregistrement impossible :', e));
}
