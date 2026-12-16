let counter = 0;

/** Identifiant unique et court. Utilise crypto.randomUUID quand il est disponible. */
export function createId(prefix = ''): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const raw = c?.randomUUID
    ? c.randomUUID().replace(/-/g, '').slice(0, 16)
    : Date.now().toString(36) + (counter++).toString(36) + Math.random().toString(36).slice(2, 8);
  return prefix ? `${prefix}_${raw}` : raw;
}
