/**
 * @eco/control — Forge Control.
 * Permissions, approbations humaines à usage unique et journal d'audit chaîné.
 */
export * from './control.ts';
export * from './audit.ts';
export { redact, containsSecret, MASK } from './redact.ts';
export { sha256, canonicalJson } from './hash.ts';

/** L'utilisateur de l'interface locale. */
export const LOCAL_USER = { kind: 'human', userId: 'local' } as const;
