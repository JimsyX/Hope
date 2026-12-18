/**
 * @eco/evolution — Forge Evolution.
 * préparer (branche à part) → vérifier (diff, contrôles) → intégrer (autorisation + sauvegarde)
 * → revenir en arrière (nouvelle version, historique conservé).
 * Dépôt en base : MemoryRepository. Dépôt Git : import { GitRepository } from '@eco/evolution/git'.
 */
export * from './types.ts';
export * from './diff.ts';
export * from './evolution.ts';
export * from './memory-repo.ts';
export * from './checks.ts';
export * from './github-snapshot.ts';
