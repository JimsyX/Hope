import type { VersionClock } from '@eco/contracts';

/**
 * Horloges de version (« vecteurs de versions ») : chaque appareil compte ses propres
 * modifications d'un élément. Comparer deux horloges dit si une version a vu l'autre
 * (pas de conflit) ou si elles ont été modifiées chacune de leur côté (conflit).
 */
export type ClockOrder = 'equal' | 'before' | 'after' | 'concurrent';

/** Position de `a` par rapport à `b`. */
export function compareClocks(a: VersionClock, b: VersionClock): ClockOrder {
  let less = false;
  let more = false;
  for (const id of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[id] ?? 0;
    const y = b[id] ?? 0;
    if (x < y) less = true;
    if (x > y) more = true;
  }
  if (less && more) return 'concurrent';
  if (less) return 'before';
  if (more) return 'after';
  return 'equal';
}

/** Ce que les deux horloges ont vu (maximum par appareil). */
export function mergeClocks(a: VersionClock, b: VersionClock): VersionClock {
  const out: VersionClock = { ...a };
  for (const [id, n] of Object.entries(b)) out[id] = Math.max(out[id] ?? 0, n);
  return out;
}

/** Une modification de plus sur cet appareil. */
export const tick = (clock: VersionClock, device: string): VersionClock => ({ ...clock, [device]: (clock[device] ?? 0) + 1 });
