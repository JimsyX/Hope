import { isValidVersion } from '@eco/core';
import { PROJECT_TYPES } from './catalog/index.ts';

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isText = (v: unknown, max = 500): v is string => typeof v === 'string' && v.length <= max;
const isDate = (v: unknown) => isText(v, 40) && !Number.isNaN(Date.parse(v as string));
const recommended = (v: unknown) =>
  Array.isArray(v) && v.length <= 500 && v.every((r) => isRecord(r) && (isText(r.item, 120) || (isRecord(r.item) && isText(r.item.id, 120))) && Array.isArray(r.reasons));

/**
 * Vérifie un projet venu de l'extérieur (synchronisation, import) avant de l'accepter :
 * message d'erreur, ou null s'il est valable. Ne fait confiance à rien.
 */
export function validateProject(value: unknown, expectedId?: string): string | null {
  if (!isRecord(value)) return 'projet illisible';
  if (!isText(value.id, 80) || !/^prj_[A-Za-z0-9_-]{4,60}$/.test(value.id)) return 'identifiant de projet invalide';
  if (expectedId && value.id !== expectedId) return 'identifiant de projet différent de celui annoncé';
  if (!isText(value.name, 200) || !value.name.trim()) return 'nom de projet invalide';
  if (!isText(value.version, 50) || !isValidVersion(value.version)) return 'version de projet invalide';
  if (!isDate(value.createdAt) || !isDate(value.updatedAt)) return 'dates du projet invalides';
  if (!isRecord(value.content)) return 'contenu du projet illisible';
  const bp = value.blueprint;
  if (!isRecord(bp)) return 'plan du projet illisible';
  if (!PROJECT_TYPES.some((t) => t.id === bp.projectType)) return `type de projet inconnu ici : « ${String(bp.projectType).slice(0, 40)} » (mettez Forge à jour)`;
  if (!isText(bp.questionnaireVersion, 50) || !isRecord(bp.answers) || !isRecord(bp.scores) || !isDate(bp.createdAt)) return 'plan du projet illisible';
  if (!Array.isArray(bp.tags) || !bp.tags.every((t) => isText(t, 100))) return 'plan du projet illisible';
  if (!['tools', 'technologies', 'modules', 'publishTargets'].every((k) => recommended(bp[k]))) return 'recommandations du projet illisibles';
  if (!Array.isArray(bp.warnings) || !bp.warnings.every((w) => isRecord(w) && isText(w.text, 2_000))) return 'avertissements du projet illisibles';
  return null;
}
