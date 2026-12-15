import { createForge, type Forge } from '@eco/forge';
import { localUserGate } from './control.ts';
import { useEffect, useState, useSyncExternalStore } from 'react';

/** Instance unique de Forge pour l'application. */
export const forge: Forge = createForge({ logLevel: 'warn', gate: localUserGate });

let ready: Promise<void> | null = null;
export function startForge(): Promise<void> {
  return (ready ??= forge.start());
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

/** Télécharge un texte comme fichier. */
export function download(filename: string, content: string, type = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
