/**
 * Ce que le Runtime exécute, et ce qu'il en rapporte. Types partagés par l'hôte (page),
 * le worker et le moteur isolé : uniquement des données sérialisables.
 */

export type RunKind = 'script' | 'tests';
export type NetworkAccess = 'none';
export type FileAccess = 'none' | 'project-readonly';

export interface Limits {
  /** Temps maximal d'exécution (le moteur s'interrompt ; l'hôte force l'arrêt juste après). */
  wallMs: number;
  /** Mémoire maximale du moteur JavaScript isolé. */
  memoryMb: number;
  /** Sortie maximale (journal) : au-delà, l'exécution est arrêtée. */
  outputKb: number;
}

export const DEFAULT_LIMITS: Limits = { wallMs: 5_000, memoryMb: 64, outputKb: 256 };
export const MAX_LIMITS: Limits = { wallMs: 60_000, memoryMb: 256, outputKb: 2_048 };
export const MIN_LIMITS: Limits = { wallMs: 100, memoryMb: 8, outputKb: 1 };

/** Un travail prêt à exécuter : tout ce dont le moteur a besoin, rien de plus. */
export interface Job {
  kind: RunKind;
  /** Script : un fichier. Tests : les fichiers de tests, dans l'ordre. */
  entries: string[];
  /**
   * Fichiers lisibles par le code (copie, en lecture seule). Avec `fs: 'none'`, seulement
   * les points d'entrée : aucun autre fichier du projet n'est accessible.
   */
  files: Record<string, string>;
  limits: Limits;
}

export type LogLevel = 'log' | 'info' | 'warn' | 'error' | 'debug' | 'system';

export interface LogLine {
  level: LogLevel;
  text: string;
  /** Millisecondes depuis le début de l'exécution. */
  at: number;
}

export interface TestResult {
  file: string;
  name: string;
  status: 'passed' | 'failed' | 'skipped';
  error?: string;
  durationMs: number;
}

export type RunStatus =
  | 'ok' // script terminé sans erreur
  | 'passed' // tous les tests réussis
  | 'failed' // au moins un test en échec
  | 'error' // erreur dans le code (syntaxe, exception, module introuvable…)
  | 'timeout' // temps dépassé
  | 'memory' // mémoire dépassée
  | 'output-limit' // sortie trop abondante
  | 'stopped'; // arrêt demandé

export interface RunResult {
  status: RunStatus;
  message?: string;
  durationMs: number;
  tests: TestResult[];
}

/** Messages du moteur vers l'hôte. */
export type EngineEvent = { type: 'log'; line: LogLine } | { type: 'test'; result: TestResult } | { type: 'done'; result: RunResult };

export const STATUS_LABELS: Record<RunStatus, string> = {
  ok: 'Terminé',
  passed: 'Tests réussis',
  failed: 'Tests en échec',
  error: 'Erreur',
  timeout: 'Temps dépassé : arrêt forcé',
  memory: 'Mémoire dépassée : arrêt forcé',
  'output-limit': 'Sortie trop longue : arrêt forcé',
  stopped: 'Arrêté',
};
