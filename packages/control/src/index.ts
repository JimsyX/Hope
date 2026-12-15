/**
 * @eco/control — Forge Control.
 * Permissions, approbations humaines à usage unique et journal d'audit chaîné.
 */
export * from './control.ts';
export * from './audit.ts';
export { redact, containsSecret, MASK } from '@eco/core';
export { sha256, canonicalJson } from '@eco/core';

/** L'utilisateur de l'interface locale. */
export const LOCAL_USER = { kind: 'human', userId: 'local' } as const;
