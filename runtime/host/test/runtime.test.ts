import { describe, expect, it } from 'vitest';
import { GateRefusedError, MemoryStorage, openGate, type Gate, type GateRequest } from '@eco/core';
import { DEFAULT_LIMITS, inlineBackend, resolveModule, Runtime, RuntimeRefusedError, testFiles, type EngineEvent, type Job, type RunRequest, type RunResult } from '../src/index.ts';
import { executeIsolated } from '../src/sandbox.ts';

const job = (files: Record<string, string>, extra: Partial<Job> = {}): Job => ({
  kind: 'script',
  entries: [Object.keys(files)[0]!],
  files,
  limits: { ...DEFAULT_LIMITS, wallMs: 2_000 },
  ...extra,
});

async function exec(files: Record<string, string>, extra: Partial<Job> = {}) {
  const events: EngineEvent[] = [];
  const result = await executeIsolated(job(files, extra), (e) => events.push(e));
  const logs = events.flatMap((e) => (e.type === 'log' ? [e.line.text] : []));
  return { result, logs, events };
}

describe('Moteur isolé : ce qui marche', () => {
  it('exécute du TypeScript, avec imports relatifs et console', async () => {
    const { result, logs } = await exec({
      'src/main.ts': `import { add } from './math';\nconst n: number = add(2, 3);\nconsole.log('total', n, { ok: true }, [1, 'a']);\nconsole.warn('attention');`,
      'src/math.ts': 'export function add(a: number, b: number): number { return a + b; }',
    });
    expect(result.status).toBe('ok');
    expect(logs).toEqual(['total 5 { ok: true } [1, "a"]', 'attention']);
  });

  it('lance des tests écrits comme avec Vitest (sous-ensemble), avec rapport par test', async () => {
    const files = {
      'src/jeu.ts': 'export const vitesse = (n: number) => n * 2;\nexport const attendre = async () => 42;',
      'test/jeu.test.ts': [
        "import { describe, it, expect, beforeEach } from 'vitest';",
        "import { vitesse, attendre } from '../src/jeu';",
        'let base = 0;',
        'beforeEach(() => { base = 10; });',
        "describe('vitesse', () => {",
        "  it('double', () => { expect(vitesse(base)).toBe(20); expect({ a: [1, { b: 2 }] }).toEqual({ a: [1, { b: 2 }] }); });",
        "  it('async', async () => { await expect(attendre()).resolves.toBe(42); expect(() => { throw new Error('boum'); }).toThrow('boum'); });",
        "  it('échoue', () => { expect(vitesse(1)).not.toBe(2); });",
        "  it.skip('plus tard', () => {});",
        '});',
      ].join('\n'),
      'test/casse.test.ts': 'import { it } from "vitest";\nit("x", () => { const a = ; });',
    };
    const { result } = await exec(files, { kind: 'tests', entries: ['test/jeu.test.ts', 'test/casse.test.ts'] });
    expect(result.status).toBe('failed');
    expect(result.tests.map((t) => [t.name, t.status])).toEqual([
      ['(chargement du fichier)', 'failed'],
      ['vitesse › double', 'passed'],
      ['vitesse › async', 'passed'],
      ['vitesse › échoue', 'failed'],
      ['vitesse › plus tard', 'skipped'],
    ]);
    expect(result.tests[0]!.file).toBe('test/casse.test.ts');
    expect(result.tests.find((t) => t.name.endsWith('échoue'))!.error).toContain('non attendu');
  });

  it('chaque exécution repart de zéro', async () => {
    await exec({ 'a.js': 'globalThis.trace = 1; Object.prototype.pollue = true;' });
    const { logs } = await exec({ 'b.js': 'console.log(typeof globalThis.trace, ({}).pollue);' });
    expect(logs).toEqual(['undefined undefined']);
    expect(({} as Record<string, unknown>).pollue).toBeUndefined(); // l'hôte n'est jamais touché
  });
});

describe('Tests d’évasion (exigence de la phase 9)', () => {
  it('aucune API du système ni du navigateur n’existe dans le moteur', async () => {
    const names = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'importScripts', 'postMessage', 'self', 'window', 'document', 'navigator', 'location', 'localStorage', 'indexedDB', 'caches', 'Worker', 'setTimeout', 'setInterval', 'process', 'require', 'Deno', 'Bun', 'os', 'std', '__forge_emit', '__forge_harness'];
    const { result, logs } = await exec({ 'main.js': `console.log(JSON.stringify(${JSON.stringify(names)}.filter((n) => typeof globalThis[n] !== 'undefined')));` });
    expect(result.status).toBe('ok');
    expect(logs).toEqual(['[]']);
  });

  it('réseau refusé : URL, modules du système, paquets externes', async () => {
    for (const target of ['https://exemple.com/x.js', 'http://127.0.0.1:11434/api', 'data:text/javascript,1', 'node:fs', 'fs', 'child_process', 'react', '/etc/passwd']) {
      const { result } = await exec({ 'main.js': `import ${JSON.stringify(target)};` });
      expect(result.status, target).toBe('error');
      expect(result.message, target).toMatch(/réseau|système|paquet externe|chemin relatif/);
    }
    const dyn = await exec({ 'main.js': "await import('https://exemple.com/x.js').catch((e) => console.log('refusé:', e.message));" });
    expect(dyn.logs[0]).toMatch(/^refusé:.*réseau/);
  });

  it('fichiers : impossible de sortir du projet ou de lire un fichier non fourni', async () => {
    const escape = await exec({ 'src/main.js': "import '../../secret.js';" });
    expect(escape.result.message).toMatch(/sort du projet/);
    // fs « none » : seuls les points d'entrée sont fournis, les autres fichiers n'existent pas pour le code.
    const runtime = new Runtime({ gate: openGate, backend: inlineBackend(executeIsolated) });
    const prepared = runtime.prepare({ projectId: 'p', kind: 'script', entries: ['src/main.js'], files: { 'src/main.js': "import './cle.js';", 'src/cle.js': 'export const k = 1;' }, fs: 'none' });
    expect(Object.keys(prepared.files)).toEqual(['src/main.js']);
    const handle = await runtime.run({ projectId: 'p', kind: 'script', entries: ['src/main.js'], files: { 'src/main.js': "import './cle.js';", 'src/cle.js': 'export const k = 1;' }, fs: 'none' });
    expect((await handle.result).message).toMatch(/introuvable ou non accessible/);
    // Aucune écriture possible : le code reçoit une copie, et aucune API de fichiers.
    expect(() => runtime.prepare({ projectId: 'p', kind: 'script', entries: ['a.js'], files: { 'a.js': '' }, fs: 'project-rw' })).toThrow(/Écriture refusée/);
    expect(() => runtime.prepare({ projectId: 'p', kind: 'script', entries: ['a.js'], files: { 'a.js': '' }, network: 'allowlist' })).toThrow(/réseau refusé/);
  });

  it('boucle infinie : arrêtée au temps limite', async () => {
    const t0 = Date.now();
    const { result } = await exec({ 'main.js': 'while (true) {}' }, { limits: { ...DEFAULT_LIMITS, wallMs: 300 } });
    expect(result.status).toBe('timeout');
    expect(Date.now() - t0).toBeLessThan(3_000);
    const inTest = await exec({ 't.test.js': "import { it } from 'vitest'; it('boucle', () => { for (;;) {} });" }, { kind: 'tests', limits: { ...DEFAULT_LIMITS, wallMs: 300 } });
    expect(inTest.result.status).toBe('timeout');
  });

  it('mémoire : dépassement arrêté, sans toucher l’hôte', async () => {
    const { result } = await exec({ 'main.js': 'const a = []; for (;;) a.push(new Array(100000).fill(1));' }, { limits: { ...DEFAULT_LIMITS, memoryMb: 16 } });
    expect(result.status).toBe('memory');
  }, 20_000); // remplir 16 Mo prend quelques secondes sur une machine lente (CI)

  it('récursion infinie : erreur propre (pile limitée)', async () => {
    const { result } = await exec({ 'main.js': 'const f = () => f(); f();' });
    expect(result.status).toBe('error');
    expect(result.message).toMatch(/stack|pile/i);
  });

  it('sortie excessive : arrêtée à la limite', async () => {
    const { result, logs } = await exec({ 'main.js': "for (;;) console.log('x'.repeat(100));" }, { limits: { ...DEFAULT_LIMITS, outputKb: 4 } });
    expect(result.status).toBe('output-limit');
    expect(logs.length).toBeLessThan(60);
  });

  it('promesse jamais résolue : signalée au lieu de bloquer', async () => {
    const { result } = await exec({ 'main.js': 'await new Promise(() => {});' });
    expect(result.status).toBe('error');
    expect(result.message).toMatch(/jamais/);
  });

  it('un test ne peut pas fabriquer de faux résultats', async () => {
    const { result } = await exec(
      { 't.test.js': "import { it } from 'vitest';\nit('vrai', () => { if (typeof __forge_harness !== 'undefined' || typeof __forge_emit !== 'undefined') throw new Error('accès'); });" },
      { kind: 'tests' },
    );
    expect(result.tests.map((t) => t.status)).toEqual(['passed']);
    // Rejouer le lancement depuis un fichier de tests : refusé (pas de résultats en double).
    const replay = await exec({ 't.test.js': "import { it, __internals } from 'vitest';\nit('un', () => {});\ntry { await __internals().run(); } catch (e) { console.log(e.message); }" }, { kind: 'tests' });
    expect(replay.result.tests.map((t) => t.name)).toEqual(['un']);
    expect(replay.logs.join('\n')).toMatch(/une seule fois/);
    // Hors mode « tests », le module de tests ne reçoit rien.
    const script = await exec({ 'main.js': "import { it } from 'vitest'; it('faux', () => {});" });
    expect(script.result.status).toBe('error');
    expect(script.result.message).toMatch(/mode « tests »/);
  });
});

describe('Runtime : autorisation, arrêt forcé, journal', () => {
  const request: RunRequest = { projectId: 'prj_1', kind: 'script', entries: ['main.js'], files: { 'main.js': "console.log('bonjour');" } };

  it('demande system.exec à Control, avec les limites ; un refus n’exécute rien', async () => {
    const asked: GateRequest[] = [];
    const refuse: Gate = {
      authorize: async (r) => {
        asked.push(r);
        throw new GateRefusedError('refusé', r);
      },
    };
    let started = 0;
    const runtime = new Runtime({ gate: refuse, backend: { ...inlineBackend(executeIsolated), start: (j, on) => { started++; return inlineBackend(executeIsolated).start(j, on); } } });
    await expect(runtime.run(request)).rejects.toBeInstanceOf(GateRefusedError);
    expect(started).toBe(0);
    expect(asked[0]).toMatchObject({ kind: 'system.exec', target: 'prj_1', details: { réseau: 'aucun', temps: '5000 ms', mémoire: '64 Mo' } });
  });

  it('exécute, journalise (sans le code ni la sortie) et limite les valeurs demandées', async () => {
    const journal = new MemoryStorage();
    const runtime = new Runtime({ gate: openGate, backend: inlineBackend(executeIsolated), journal });
    const handle = await runtime.run({ ...request, limits: { wallMs: 10_000_000, memoryMb: 1 } });
    expect(handle.limits).toEqual({ wallMs: 60_000, memoryMb: 8, outputKb: 256 });
    const r = await handle.result;
    expect(r.status).toBe('ok');
    expect(handle.logs.map((l) => l.text)).toContain('bonjour');
    const [entry] = await runtime.journal();
    expect(entry).toMatchObject({ projectId: 'prj_1', status: 'ok', entries: ['main.js'], kind: 'script' });
    expect(JSON.stringify(entry)).not.toContain('bonjour');
  });

  it('arrêt forcé : le résultat est immédiat, même si le moteur ne répond plus', async () => {
    const hang: RunResult = { status: 'ok', durationMs: 0, tests: [] };
    let killed = false;
    const runtime = new Runtime({
      gate: openGate,
      backend: { id: 'bloqué', isolation: 'test', start: () => ({ done: new Promise<RunResult>(() => void hang), kill: () => (killed = true) }) },
    });
    const handle = await runtime.run(request);
    handle.stop();
    expect((await handle.result).status).toBe('stopped');
    expect(killed).toBe(true);
    const watchdog = await runtime.run({ ...request, limits: { wallMs: 100 } });
    expect((await watchdog.result).status).toBe('timeout'); // le chien de garde de l'hôte
  });

  it('demandes invalides refusées avant toute autorisation', () => {
    const runtime = new Runtime({ gate: openGate, backend: inlineBackend(executeIsolated) });
    const bad: Partial<RunRequest>[] = [{ entries: [] }, { entries: ['absent.js'] }, { entries: ['notes.md'], files: { 'notes.md': '' } }, { kind: 'script', entries: ['a.js', 'b.js'], files: { 'a.js': '', 'b.js': '' } }];
    for (const b of bad) expect(() => runtime.prepare({ ...request, ...b }), JSON.stringify(b)).toThrow(RuntimeRefusedError);
  });
});

describe('Modules et fichiers de tests', () => {
  it('résolution des chemins relatifs, extensions et index', () => {
    const files = { 'src/a.ts': '', 'src/lib/index.ts': '', 'test/a.test.ts': '' };
    expect(resolveModule('test/a.test.ts', '../src/a', files)).toBe('src/a.ts');
    expect(resolveModule('src/a.ts', './lib', files)).toBe('src/lib/index.ts');
    expect(resolveModule('src/a.ts', 'vitest', files)).toBe('forge:test');
    expect(() => resolveModule('src/a.ts', '../../x', files)).toThrow(/sort du projet/);
  });

  it('fichiers de tests : suites du Blueprint, sinon *.test.* et *.spec.*', () => {
    const files = { 'src/a.ts': '', 'src/a.test.ts': '', 'e2e/x.spec.ts': '', 'tests/u/b.ts': '' };
    expect(testFiles(files)).toEqual(['e2e/x.spec.ts', 'src/a.test.ts']);
    expect(testFiles(files, ['tests/u/**'], (p, f) => f.startsWith(p.replace('/**', '/')))).toEqual(['tests/u/b.ts']);
  });
});
