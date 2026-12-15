import { compareVersions, isValidVersion } from '@eco/core';
import { BLUEPRINT_FORMAT } from '@eco/contracts';

/** Une étape de migration du format : transforme un fichier de la version `from` vers `to`. */
export interface FormatMigration {
  from: string;
  to: string;
  note: string;
  migrate(input: Record<string, unknown>): Record<string, unknown>;
}

export type MigrationResult =
  | { ok: true; value: Record<string, unknown>; applied: FormatMigration[] }
  | { ok: false; error: string };

/**
 * Amène un Blueprint de n'importe quelle version connue du format à la version courante.
 * Le fichier d'origine n'est jamais modifié : on travaille sur une copie.
 * Les étapes sont enchaînées (1.0 → 1.1 → 2.0…), comme les migrations de données.
 */
export function migrateFormat(
  input: unknown,
  migrations: readonly FormatMigration[] = FORMAT_MIGRATIONS,
  target: string = BLUEPRINT_FORMAT,
): MigrationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, error: 'un objet JSON est attendu' };
  let doc = structuredClone(input) as Record<string, unknown>;
  const version = doc.$blueprint;
  if (typeof version !== 'string' || !isValidVersion(version)) return { ok: false, error: 'champ « $blueprint » manquant ou invalide' };
  if (compareVersions(version, target) > 0) {
    return { ok: false, error: `format ${version} plus récent que celui de cette version de Forge (${target}) : mettez Forge à jour` };
  }
  const applied: FormatMigration[] = [];
  let current = version;
  while (compareVersions(current, target) < 0) {
    const step = migrations.find((m) => m.from === current);
    if (!step) {
      // Les versions mineures et correctives d'un même format restent lisibles telles quelles.
      if (current.split('.')[0] === target.split('.')[0]) break;
      return { ok: false, error: `aucune migration connue depuis le format ${current}` };
    }
    doc = { ...step.migrate(doc), $blueprint: step.to };
    applied.push(step);
    current = step.to;
  }
  return { ok: true, value: { ...doc, $blueprint: target }, applied };
}

/** Migrations officielles du format. Aucune pour l'instant : 1.0.0 est la première version. */
export const FORMAT_MIGRATIONS: readonly FormatMigration[] = [];
