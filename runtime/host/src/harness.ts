/**
 * Code exécuté **dans** le moteur isolé (sources JavaScript, sous forme de texte).
 *
 * PRELUDE (script global, avant tout code du projet) : récupère la seule fonction de l'hôte,
 * `__forge_emit(texte)`, la retire de l'objet global, et fournit `console`. Le module de tests
 * la récupère une seule fois ; le code du projet ne peut donc pas fabriquer de faux résultats.
 *
 * HARNESS (module « forge:test », alias « vitest ») : describe / it / test / expect et
 * beforeEach / afterEach, compatibles avec la syntaxe habituelle de Vitest (sous-ensemble).
 */

export const PRELUDE = String.raw`
(() => {
  const emit = globalThis.__forge_emit;
  delete globalThis.__forge_emit;
  const seen = () => new WeakSet();
  const fmt = (v, depth = 0, s = seen()) => {
    if (typeof v === 'string') return depth ? JSON.stringify(v) : v;
    if (typeof v === 'number' || typeof v === 'boolean' || v === null || v === undefined || typeof v === 'bigint') return String(v) + (typeof v === 'bigint' ? 'n' : '');
    if (typeof v === 'symbol') return v.toString();
    if (typeof v === 'function') return '[Function ' + (v.name || 'anonyme') + ']';
    if (v instanceof Error) return (v.name || 'Error') + ': ' + v.message;
    if (s.has(v)) return '[Circulaire]';
    if (depth > 4) return Array.isArray(v) ? '[…]' : '{…}';
    s.add(v);
    if (Array.isArray(v)) return '[' + v.slice(0, 100).map((x) => fmt(x, depth + 1, s)).join(', ') + (v.length > 100 ? ', …' : '') + ']';
    if (v instanceof Map) return 'Map(' + v.size + ')';
    if (v instanceof Set) return 'Set(' + v.size + ')';
    const keys = Object.keys(v).slice(0, 50);
    return '{ ' + keys.map((k) => k + ': ' + fmt(v[k], depth + 1, s)).join(', ') + (Object.keys(v).length > 50 ? ', …' : '') + ' }';
  };
  const send = (event) => emit(JSON.stringify(event));
  const out = (level) => (...args) => send({ type: 'log', level, text: args.map((a) => fmt(a)).join(' ') });
  const console = { log: out('log'), info: out('info'), warn: out('warn'), error: out('error'), debug: out('debug') };
  Object.defineProperty(globalThis, 'console', { value: Object.freeze(console), writable: false, configurable: false });
  let taken = false;
  Object.defineProperty(globalThis, '__forge_harness', {
    configurable: true,
    value: () => {
      if (taken) throw new Error('déjà utilisé');
      taken = true;
      delete globalThis.__forge_harness;
      return { send, fmt };
    },
  });
})();
`;

export const HARNESS = String.raw`
if (typeof globalThis.__forge_harness !== 'function') throw new Error("Le module de tests ne sert qu'en mode « tests » (bouton « Lancer les tests »).");
const { send, fmt } = globalThis.__forge_harness();
const tests = [];
const hooks = [];
const path = [];
let file = '';

export function describe(name, fn) {
  path.push(String(name));
  try { fn(); } finally { path.pop(); }
}
describe.skip = (name) => { tests.push({ file, name: [...path, String(name)].join(' › '), skip: true }); };
export function test(name, fn) { tests.push({ file, name: [...path, String(name)].join(' › '), fn, scope: path.join('\u0000') }); }
test.skip = (name) => { tests.push({ file, name: [...path, String(name)].join(' › '), skip: true }); };
test.todo = test.skip;
export const it = test;
const hook = (kind) => (fn) => hooks.push({ kind, fn, scope: path.join('\u0000'), file });
export const beforeEach = hook('before');
export const afterEach = hook('after');
const applies = (h, t) => h.file === t.file && (h.scope === '' || t.scope === h.scope || t.scope.startsWith(h.scope + '\u0000'));

function equal(a, b, strict, seen = []) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (seen.some(([x, y]) => x === a && y === b)) return true;
  seen = [...seen, [a, b]];
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (strict && Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (a instanceof Map && b instanceof Map) return a.size === b.size && [...a].every(([k, v]) => b.has(k) && equal(v, b.get(k), strict, seen));
  if (a instanceof Set && b instanceof Set) return a.size === b.size && [...a].every((v) => b.has(v));
  const keys = (o) => Object.keys(o).filter((k) => strict || o[k] !== undefined);
  const ka = keys(a), kb = keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && equal(a[k], b[k], strict, seen));
}

class AssertionError extends Error { constructor(m) { super(m); this.name = 'AssertionError'; } }

export function expect(actual) {
  const make = (negate) => {
    const check = (ok, message) => { if (ok === negate) throw new AssertionError((negate ? 'non attendu : ' : '') + message); };
    const m = {
      toBe: (e) => check(Object.is(actual, e), 'attendu ' + fmt(e, 1) + ', obtenu ' + fmt(actual, 1)),
      toEqual: (e) => check(equal(actual, e, false), 'attendu ' + fmt(e, 1) + ', obtenu ' + fmt(actual, 1)),
      toStrictEqual: (e) => check(equal(actual, e, true), 'attendu (strict) ' + fmt(e, 1) + ', obtenu ' + fmt(actual, 1)),
      toBeTruthy: () => check(!!actual, fmt(actual, 1) + ' devrait être vrai'),
      toBeFalsy: () => check(!actual, fmt(actual, 1) + ' devrait être faux'),
      toBeNull: () => check(actual === null, fmt(actual, 1) + ' devrait être null'),
      toBeUndefined: () => check(actual === undefined, fmt(actual, 1) + ' devrait être undefined'),
      toBeDefined: () => check(actual !== undefined, 'valeur indéfinie'),
      toBeNaN: () => check(Number.isNaN(actual), fmt(actual, 1) + ' devrait être NaN'),
      toBeGreaterThan: (n) => check(actual > n, fmt(actual, 1) + ' devrait être > ' + fmt(n, 1)),
      toBeGreaterThanOrEqual: (n) => check(actual >= n, fmt(actual, 1) + ' devrait être ≥ ' + fmt(n, 1)),
      toBeLessThan: (n) => check(actual < n, fmt(actual, 1) + ' devrait être < ' + fmt(n, 1)),
      toBeLessThanOrEqual: (n) => check(actual <= n, fmt(actual, 1) + ' devrait être ≤ ' + fmt(n, 1)),
      toBeCloseTo: (n, digits = 2) => check(Math.abs(actual - n) < Math.pow(10, -digits) / 2, fmt(actual, 1) + ' devrait être proche de ' + fmt(n, 1)),
      toContain: (x) => check(actual != null && actual.includes(x), fmt(actual, 1) + ' devrait contenir ' + fmt(x, 1)),
      toHaveLength: (n) => check(actual != null && actual.length === n, 'longueur attendue ' + n + ', obtenue ' + (actual == null ? actual : actual.length)),
      toHaveProperty: (k) => check(actual != null && k in Object(actual), 'propriété « ' + k + ' » absente'),
      toMatch: (re) => check(typeof actual === 'string' && (typeof re === 'string' ? actual.includes(re) : re.test(actual)), fmt(actual, 1) + ' ne correspond pas à ' + String(re)),
      toBeInstanceOf: (C) => check(actual instanceof C, 'pas une instance de ' + (C && C.name)),
      toThrow: (expected) => {
        let thrown = false, error;
        try { actual(); } catch (e) { thrown = true; error = e; }
        const msg = error && error.message !== undefined ? String(error.message) : String(error);
        const matches = !thrown ? false : expected === undefined ? true : typeof expected === 'string' ? msg.includes(expected) : expected instanceof RegExp ? expected.test(msg) : error instanceof expected;
        check(matches, thrown ? 'erreur inattendue : ' + msg : 'aucune erreur levée');
      },
    };
    return m;
  };
  const positive = make(false);
  positive.not = make(true);
  positive.resolves = new Proxy({}, { get: (_, k) => async (...args) => expect(await actual)[k](...args) });
  positive.rejects = new Proxy({}, { get: (_, k) => async (...args) => { let err; try { await actual; } catch (e) { err = e; } if (err === undefined) throw new AssertionError('la promesse aurait dû échouer'); return expect(() => { throw err; })[k](...args); } });
  return positive;
}

function setFile(f) { file = f; }
function fileError(f, e) {
  send({ type: 'test', result: { file: f, name: '(chargement du fichier)', status: 'failed', error: (e && e.message) ? (e.name + ': ' + e.message) : String(e), durationMs: 0 } });
}
// Les commandes internes sont remises une seule fois, au démarrage, avant le chargement du moindre
// fichier de tests : un test ne peut ni relancer les tests, ni changer le fichier d'un résultat.
let handed = false;
export function __internals() {
  if (handed) throw new Error('Les tests sont lancés par le Runtime, une seule fois.');
  handed = true;
  return { run, setFile, fileError };
}
async function run() {
  for (const t of tests) {
    if (t.skip) { send({ type: 'test', result: { file: t.file, name: t.name, status: 'skipped', durationMs: 0 } }); continue; }
    const start = Date.now();
    try {
      for (const h of hooks) if (h.kind === 'before' && applies(h, t)) await h.fn();
      await t.fn();
      for (const h of hooks) if (h.kind === 'after' && applies(h, t)) await h.fn();
      send({ type: 'test', result: { file: t.file, name: t.name, status: 'passed', durationMs: Date.now() - start } });
    } catch (e) {
      const line = e && e.stack ? String(e.stack).split('\n').find((l) => l.includes(t.file)) : '';
      // « at f (src/a.test.ts:5:58) » → « src/a.test.ts:5:58 »
      const where = line ? (line.match(/\(([^()]+)\)\s*$/) || [, line.trim().replace(/^at\s+/, '')])[1] : '';
      send({ type: 'test', result: { file: t.file, name: t.name, status: 'failed', error: ((e && e.message !== undefined) ? (e.name === 'AssertionError' ? e.message : e.name + ': ' + e.message) : String(e)) + (where ? ' (' + where.trim() + ')' : ''), durationMs: Date.now() - start } });
    }
  }
}
`;

/** Point d'entrée des tests : charge chaque fichier (une erreur n'empêche pas les autres), puis lance. */
export const testBootstrap = (files: string[]) => String.raw`
import { __internals } from 'forge:test';
const { run, setFile, fileError } = __internals();
for (const f of ${JSON.stringify(files)}) {
  setFile(f);
  try { await import('./' + f); } catch (e) { fileError(f, e); }
}
await run();
`;
