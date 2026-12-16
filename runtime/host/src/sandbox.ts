import RELEASE_SYNC from '@jitl/quickjs-singlefile-mjs-release-sync';
import { newQuickJSWASMModuleFromVariant, type QuickJSContext, type QuickJSHandle, type QuickJSWASMModule } from 'quickjs-emscripten-core';
import { HARNESS, PRELUDE, testBootstrap } from './harness.ts';
import type { EngineEvent, Job, LogLine, RunResult, RunStatus, TestResult } from './job.ts';
import { ModuleRefused, resolveModule, TEST_MODULE, toJavaScript } from './modules.ts';

/**
 * Moteur isolé : QuickJS compilé en WebAssembly. Le code du projet n'y voit **que** :
 * le langage JavaScript, `console`, le module de tests, et les fichiers fournis (copie en
 * lecture seule). Pas de `fetch`, de `XMLHttpRequest`, de `WebSocket`, de stockage, de DOM,
 * de minuteries, de système de fichiers, de processus : ces objets n'existent pas dans le moteur.
 *
 * Ce fichier tourne dans un worker dédié (jamais dans la page) ; l'hôte peut à tout moment
 * détruire le worker (arrêt forcé). Dans le moteur, le temps, la mémoire et la sortie sont limités.
 */

let engine: Promise<QuickJSWASMModule> | undefined;
const loadEngine = () => (engine ??= newQuickJSWASMModuleFromVariant(RELEASE_SYNC));

const STACK_BYTES = 512 * 1024;
const BOOTSTRAP = 'forge:main';

export async function executeIsolated(job: Job, onEvent: (event: EngineEvent) => void, clock: () => number = () => Date.now()): Promise<RunResult> {
  const started = clock();
  const elapsed = () => clock() - started;
  const tests: TestResult[] = [];
  let outputBytes = 0;
  let stop: RunStatus | null = null;
  const log = (level: LogLine['level'], text: string) => onEvent({ type: 'log', line: { level, text, at: elapsed() } });
  const finish = (status: RunStatus, message?: string): RunResult => {
    const result: RunResult = { status, ...(message && { message }), durationMs: elapsed(), tests };
    onEvent({ type: 'done', result });
    return result;
  };

  // Les sources sont préparées hors du moteur : retirer les types TypeScript n'exécute rien.
  const sources = new Map<string, string>();
  const source = (path: string): string => {
    let s = sources.get(path);
    if (s === undefined) {
      s = toJavaScript(path, job.files[path]!);
      sources.set(path, s);
    }
    return s;
  };
  for (const entry of job.entries) {
    if (!(entry in job.files)) return finish('error', `« ${entry} » n’est pas un fichier fourni au Runtime.`);
  }

  const QuickJS = await loadEngine();
  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(job.limits.memoryMb * 1024 * 1024);
  runtime.setMaxStackSize(STACK_BYTES);
  const deadline = started + job.limits.wallMs;
  runtime.setInterruptHandler(() => {
    if (stop) return true;
    if (clock() > deadline) stop = 'timeout';
    return stop !== null;
  });
  // Un refus du normaliseur n'arrête pas QuickJS : il appelle quand même le chargeur (avec un nom
  // vide). Le refus passe donc par un nom réservé que seul le chargeur sait lire.
  const refusals: string[] = [];
  const REFUSED = 'forge:refused:';
  runtime.setModuleLoader(
    (name) => {
      if (name === TEST_MODULE) return HARNESS;
      if (name.startsWith(REFUSED)) return { error: new ModuleRefused(refusals[Number(name.slice(REFUSED.length))] ?? 'import refusé') };
      // Seuls les fichiers fournis existent (le module de démarrage des tests n'est pas importable).
      if (!Object.hasOwn(job.files, name)) return { error: new ModuleRefused(`« ${name || '?'} » n’est pas un fichier fourni au Runtime.`) };
      try {
        return source(name);
      } catch (e) {
        return { error: new Error(`${name} : ${(e as Error).message}`) };
      }
    },
    (base, requested) => {
      try {
        return resolveModule(base, requested, job.files);
      } catch (e) {
        refusals.push(e instanceof Error ? e.message : String(e));
        return `${REFUSED}${refusals.length - 1}`;
      }
    },
  );

  const vm = runtime.newContext();
  try {
    // La seule porte de sortie du moteur : du texte, limité en taille.
    const emit = vm.newFunction('__forge_emit', (handle) => {
      const text = vm.getString(handle);
      outputBytes += text.length;
      if (outputBytes > job.limits.outputKb * 1024) {
        stop ??= 'output-limit';
        return;
      }
      let event: { type?: string; level?: string; text?: unknown; result?: TestResult };
      try {
        event = JSON.parse(text) as typeof event;
      } catch {
        return;
      }
      if (event.type === 'log' && typeof event.text === 'string') {
        const level = (['log', 'info', 'warn', 'error', 'debug'] as const).find((l) => l === event.level) ?? 'log';
        log(level, event.text.slice(0, 4_000));
      } else if (event.type === 'test' && event.result) {
        const r = event.result;
        const result: TestResult = {
          file: String(r.file),
          name: String(r.name).slice(0, 500),
          status: r.status === 'passed' || r.status === 'skipped' ? r.status : 'failed',
          ...(r.error !== undefined && { error: String(r.error).slice(0, 2_000) }),
          durationMs: Number(r.durationMs) || 0,
        };
        tests.push(result);
        onEvent({ type: 'test', result });
      }
    });
    vm.setProp(vm.global, '__forge_emit', emit);
    emit.dispose();
    const prelude = vm.evalCode(PRELUDE, 'forge:prelude', { type: 'global' });
    if (prelude.error) {
      prelude.error.dispose();
      return finish('error', 'Préparation du moteur impossible.');
    }
    prelude.value.dispose();
    if (job.kind !== 'tests') {
      // Hors tests, le module de tests n'a rien à recevoir : sa porte est retirée.
      const hide = vm.evalCode('delete globalThis.__forge_harness', 'forge:prelude', { type: 'global' });
      (hide.error ?? hide.value).dispose();
    }

    let code: string;
    let filename: string;
    try {
      if (job.kind === 'tests') {
        code = testBootstrap(job.entries);
        filename = BOOTSTRAP;
      } else {
        filename = job.entries[0]!;
        code = source(filename);
      }
    } catch (e) {
      return finish('error', `${job.entries[0]} : ${(e as Error).message}`);
    }

    const evaluated = vm.evalCode(code, filename, { type: 'module' });
    const outcome = await settle(vm, evaluated, () => stop !== null);
    if (stop) return finish(stop, stopMessage(stop, job));
    if (outcome.error !== undefined) {
      if (/out of memory/i.test(outcome.error)) return finish('memory', stopMessage('memory', job));
      if (/interrupted/i.test(outcome.error)) return finish('timeout', stopMessage('timeout', job));
      return finish('error', outcome.error);
    }
    if (job.kind === 'tests') {
      if (!tests.length) return finish('error', 'Aucun test trouvé (utilisez test(…) ou it(…)).');
      return finish(tests.some((t) => t.status === 'failed') ? 'failed' : 'passed');
    }
    return finish('ok');
  } catch (e) {
    const message = (e as Error).message ?? String(e);
    if (/out of memory|memory access out of bounds/i.test(message)) return finish('memory', stopMessage('memory', job));
    return finish(stop ?? 'error', stop ? stopMessage(stop, job) : `Erreur du moteur : ${message}`);
  } finally {
    try {
      vm.dispose();
      runtime.dispose();
    } catch {
      // Un moteur arrêté en plein calcul peut refuser de se libérer : le worker sera détruit.
    }
  }
}

function stopMessage(status: RunStatus, job: Job): string {
  if (status === 'timeout') return `Temps dépassé (${job.limits.wallMs} ms) : exécution arrêtée.`;
  if (status === 'memory') return `Mémoire dépassée (${job.limits.memoryMb} Mo) : exécution arrêtée.`;
  if (status === 'output-limit') return `Sortie trop longue (${job.limits.outputKb} Ko) : exécution arrêtée.`;
  return 'Exécution arrêtée.';
}

/** Attend la fin d'un module (avec `await` au premier niveau) en exécutant les tâches en attente. */
async function settle(vm: QuickJSContext, result: ReturnType<QuickJSContext['evalCode']>, stopped: () => boolean): Promise<{ error?: string }> {
  if (result.error) return { error: describeError(vm, result.error) };
  const handle: QuickJSHandle = result.value;
  try {
    for (;;) {
      if (stopped()) return {};
      const state = vm.getPromiseState(handle);
      if (state.type === 'fulfilled') {
        if (!state.notAPromise) state.value.dispose();
        return {};
      }
      if (state.type === 'rejected') return { error: describeError(vm, state.error) };
      const jobs = vm.runtime.executePendingJobs();
      if (jobs.error) return { error: describeError(vm, jobs.error) };
      if (jobs.value === 0 && vm.getPromiseState(handle).type === 'pending') {
        return { error: 'Le code attend une promesse qui ne se résoudra jamais (aucune minuterie ni réseau dans le Runtime).' };
      }
    }
  } finally {
    handle.dispose();
  }
}

function describeError(vm: QuickJSContext, handle: QuickJSHandle): string {
  try {
    const value = vm.dump(handle) as unknown;
    if (value && typeof value === 'object' && 'message' in value) {
      const e = value as { name?: string; message?: string; stack?: string };
      const where = e.stack?.split('\n').map((l) => l.trim()).find((l) => l && !l.includes('forge:')) ?? '';
      return `${e.name ?? 'Error'}: ${e.message}${where ? ` (${where})` : ''}`;
    }
    return String(value);
  } catch {
    return 'erreur illisible';
  } finally {
    handle.dispose();
  }
}
