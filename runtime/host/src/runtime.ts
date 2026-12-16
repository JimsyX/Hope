import type { Gate, StorageAdapter } from '@eco/core';
import { DEFAULT_LIMITS, MAX_LIMITS, MIN_LIMITS, STATUS_LABELS, type EngineEvent, type FileAccess, type Job, type Limits, type LogLine, type RunKind, type RunResult, type RunStatus, type TestResult } from './job.ts';

/** Une demande d'exécution, telle qu'un studio ou un agent la formule. */
export interface RunRequest {
  projectId: string;
  kind: RunKind;
  /** Script : un fichier ; tests : un ou plusieurs fichiers. */
  entries: string[];
  /** Fichiers du projet (le brouillon). Seuls ceux permis par `fs` sont transmis au moteur. */
  files: Record<string, string>;
  limits?: Partial<Limits>;
  /** Réseau : aucun. Une liste d'adresses autorisées viendra plus tard ; elle est refusée pour l'instant. */
  network?: 'none' | 'allowlist';
  /** Fichiers : aucun (seulement les points d'entrée) ou lecture seule du projet. L'écriture est refusée. */
  fs?: FileAccess | 'project-rw';
  /** Intitulé affiché dans la demande d'approbation et dans le journal. */
  label?: string;
}

/** Ce qu'un moteur sait faire : démarrer un travail, et être tué à tout moment. */
export interface RuntimeBackend {
  readonly id: string;
  /** Décrit l'isolation (affichée à l'humain). */
  readonly isolation: string;
  start(job: Job, onEvent: (event: EngineEvent) => void): { done: Promise<RunResult>; kill(): void };
}

export interface RunHandle {
  readonly id: string;
  readonly request: Readonly<RunRequest>;
  readonly limits: Limits;
  /** Journal en direct (lignes de console et messages du Runtime). */
  readonly logs: readonly LogLine[];
  readonly tests: readonly TestResult[];
  readonly result: Promise<RunResult>;
  readonly finished: RunResult | undefined;
  /** Arrêt forcé, immédiat (le moteur est détruit). */
  stop(): void;
  subscribe(listener: () => void): () => void;
}

/** Entrée du journal des exécutions (jamais le code ni la sortie : seulement ce qui s'est passé). */
export interface JournalEntry {
  id: string;
  projectId: string;
  kind: RunKind;
  label: string;
  entries: string[];
  status: RunStatus;
  durationMs: number;
  tests: { passed: number; failed: number; skipped: number };
  at: string;
  isolation: string;
}

export class RuntimeRefusedError extends Error {
  override name = 'RuntimeRefusedError';
}

const MAX_FILES = 2_000;
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_ENTRIES = 200;
const JOURNAL_KEY = 'journal';
const JOURNAL_SIZE = 100;
/** Marge laissée au moteur pour s'arrêter seul avant que l'hôte ne le détruise. */
export const KILL_GRACE_MS = 1_500;

const clamp = (n: number | undefined, key: keyof Limits) => Math.min(MAX_LIMITS[key], Math.max(MIN_LIMITS[key], Math.round(Number.isFinite(n) ? n! : DEFAULT_LIMITS[key])));

/**
 * Forge Runtime : exécute le code d'un projet **hors** de la page, dans un moteur isolé.
 * Chaque exécution est vérifiée (limites, accès), autorisée par Forge Control (`system.exec`,
 * approbation humaine par défaut), surveillée (arrêt forcé au-delà du temps permis) et journalisée.
 */
export class Runtime {
  private readonly running = new Map<string, RunHandle>();
  private counter = 0;

  constructor(
    private readonly options: {
      gate: Gate;
      backend: RuntimeBackend;
      journal?: StorageAdapter;
      now?: () => Date;
    },
  ) {}

  get isolation(): string {
    return this.options.backend.isolation;
  }

  /** Vérifie une demande sans rien lancer : renvoie le travail exact qui serait exécuté. */
  prepare(request: RunRequest): Job {
    const kind = request.kind;
    if (kind !== 'script' && kind !== 'tests') throw new RuntimeRefusedError(`Type d’exécution inconnu : « ${String(kind)} ».`);
    if (request.network && request.network !== 'none') throw new RuntimeRefusedError('Accès réseau refusé : le Runtime n’autorise encore aucune adresse.');
    const fs = request.fs ?? 'project-readonly';
    if (fs === 'project-rw') throw new RuntimeRefusedError('Écriture refusée : le code exécuté ne peut pas modifier le projet (passez par le Code Studio et Evolution).');
    if (fs !== 'none' && fs !== 'project-readonly') throw new RuntimeRefusedError(`Accès aux fichiers inconnu : « ${String(fs)} ».`);
    const entries = [...new Set(request.entries)];
    if (!entries.length) throw new RuntimeRefusedError(kind === 'tests' ? 'Aucun fichier de tests.' : 'Aucun fichier à exécuter.');
    if (kind === 'script' && entries.length > 1) throw new RuntimeRefusedError('Un script s’exécute à partir d’un seul fichier.');
    if (entries.length > MAX_ENTRIES) throw new RuntimeRefusedError(`${MAX_ENTRIES} fichiers de tests au plus par exécution.`);
    for (const e of entries) {
      if (!(e in request.files)) throw new RuntimeRefusedError(`« ${e} » n’existe pas dans le projet.`);
      if (!/\.(m?[jt]sx?|cts)$/.test(e)) throw new RuntimeRefusedError(`« ${e} » : seuls les fichiers JavaScript et TypeScript s’exécutent.`);
    }
    const all = Object.entries(request.files);
    if (all.length > MAX_FILES) throw new RuntimeRefusedError(`${MAX_FILES} fichiers au plus.`);
    const chosen = fs === 'none' ? all.filter(([p]) => entries.includes(p)) : all.filter(([p]) => /\.(m?[jt]sx?|cts|json)$/.test(p));
    const bytes = chosen.reduce((n, [, c]) => n + c.length, 0);
    if (bytes > MAX_BYTES) throw new RuntimeRefusedError('Trop de code à charger (8 Mo au plus).');
    const limits: Limits = { wallMs: clamp(request.limits?.wallMs, 'wallMs'), memoryMb: clamp(request.limits?.memoryMb, 'memoryMb'), outputKb: clamp(request.limits?.outputKb, 'outputKb') };
    return { kind, entries, files: Object.fromEntries(chosen), limits };
  }

  /**
   * Lance une exécution après autorisation. Lève RuntimeRefusedError (demande invalide) ou
   * l'erreur de la porte (refus) : dans les deux cas, rien n'a été exécuté.
   */
  async run(request: RunRequest): Promise<RunHandle> {
    const job = this.prepare(request);
    const label = request.label?.trim() || (job.kind === 'tests' ? `Tests (${job.entries.length} fichier(s))` : job.entries[0]!);
    await this.options.gate.authorize({
      kind: 'system.exec',
      target: request.projectId,
      reason: `Exécuter dans le Runtime isolé : ${label}`,
      details: {
        fichiers: job.entries,
        isolation: this.options.backend.isolation,
        temps: `${job.limits.wallMs} ms`,
        mémoire: `${job.limits.memoryMb} Mo`,
        réseau: 'aucun',
        accès: request.fs === 'none' ? 'aucun fichier du projet' : 'lecture seule (copie)',
      },
    });
    return this.start(request, job, label);
  }

  /** Exécutions en cours. */
  active(): RunHandle[] {
    return [...this.running.values()];
  }

  async journal(): Promise<JournalEntry[]> {
    const raw = await this.options.journal?.get(JOURNAL_KEY);
    if (!raw) return [];
    try {
      const list = JSON.parse(raw) as unknown;
      return Array.isArray(list) ? (list as JournalEntry[]) : [];
    } catch {
      return [];
    }
  }

  private start(request: RunRequest, job: Job, label: string): RunHandle {
    const id = `run_${(this.options.now?.() ?? new Date()).getTime().toString(36)}_${(++this.counter).toString(36)}`;
    const logs: LogLine[] = [];
    const tests: TestResult[] = [];
    const listeners = new Set<() => void>();
    const notify = () => listeners.forEach((l) => l());
    const startedAt = Date.now();
    let finished: RunResult | undefined;
    let forced: RunStatus | null = null;
    let resolve!: (r: RunResult) => void;
    const result = new Promise<RunResult>((r) => (resolve = r));

    const complete = (r: RunResult) => {
      if (finished) return;
      clearTimeout(watchdog);
      finished = forced ? { ...r, status: forced, message: forced === 'stopped' ? 'Arrêt forcé à votre demande.' : `Temps dépassé (${job.limits.wallMs} ms) : moteur détruit.`, durationMs: Date.now() - startedAt, tests } : r;
      logs.push({ level: 'system', text: finished.message ?? `${STATUS_LABELS[finished.status]}.`, at: Date.now() - startedAt });
      this.running.delete(id);
      const done = finished;
      notify();
      // Le résultat n'est rendu qu'une fois l'exécution inscrite au journal (une écriture à la fois).
      this.writes = this.writes.then(() => this.record(request, job, label, id, done)).catch(() => undefined);
      void this.writes.then(() => resolve(done));
    };

    logs.push({ level: 'system', text: `Démarrage (${this.options.backend.isolation}) : ${label}`, at: 0 });
    const engine = this.options.backend.start(job, (event) => {
      if (finished) return;
      if (event.type === 'log') logs.push(event.line);
      else if (event.type === 'test') tests.push(event.result);
      else if (event.type === 'done') return complete({ ...event.result, tests: event.result.tests.length ? event.result.tests : tests });
      notify();
    });
    const kill = (reason: RunStatus) => {
      if (finished || forced) return;
      forced = reason;
      engine.kill();
      complete({ status: reason, durationMs: Date.now() - startedAt, tests });
    };
    // Si le moteur ne s'arrête pas seul à temps, l'hôte le détruit.
    const watchdog = setTimeout(() => kill('timeout'), job.limits.wallMs + KILL_GRACE_MS);
    engine.done.then(complete, (e: unknown) => complete({ status: 'error', message: `Moteur indisponible : ${(e as Error).message ?? String(e)}`, durationMs: Date.now() - startedAt, tests }));

    const handle: RunHandle = {
      id,
      request,
      limits: job.limits,
      get logs() {
        return logs;
      },
      get tests() {
        return tests;
      },
      result,
      get finished() {
        return finished;
      },
      stop: () => kill('stopped'),
      subscribe: (l) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
    this.running.set(id, handle);
    return handle;
  }

  private writes: Promise<void> = Promise.resolve();

  private async record(request: RunRequest, job: Job, label: string, id: string, r: RunResult): Promise<void> {
    if (!this.options.journal) return;
    const entry: JournalEntry = {
      id,
      projectId: request.projectId,
      kind: job.kind,
      label,
      entries: job.entries,
      status: r.status,
      durationMs: r.durationMs,
      tests: {
        passed: r.tests.filter((t) => t.status === 'passed').length,
        failed: r.tests.filter((t) => t.status === 'failed').length,
        skipped: r.tests.filter((t) => t.status === 'skipped').length,
      },
      at: (this.options.now?.() ?? new Date()).toISOString(),
      isolation: this.options.backend.isolation,
    };
    const list = [entry, ...(await this.journal())].slice(0, JOURNAL_SIZE);
    await this.options.journal.set(JOURNAL_KEY, JSON.stringify(list));
  }
}

/** Fichiers de tests d'un projet : ceux des suites « unit » du Blueprint, sinon les *.test.* / *.spec.*. */
export function testFiles(files: Record<string, string>, suitePatterns: string[] = [], matches?: (pattern: string, path: string) => boolean): string[] {
  const code = Object.keys(files).filter((p) => /\.(m?[jt]sx?)$/.test(p)).sort();
  const declared = matches && suitePatterns.length ? code.filter((p) => suitePatterns.some((pattern) => matches(pattern, p))) : [];
  return declared.length ? declared : code.filter((p) => /\.(test|spec)\.(m?[jt]sx?)$/.test(p));
}
