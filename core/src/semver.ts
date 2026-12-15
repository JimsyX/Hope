/**
 * Versionnement sémantique (MAJEUR.MINEUR.CORRECTIF[-préversion]) sans dépendance.
 * Chaque module, outil et projet de l'écosystème porte une version de ce type.
 *
 * Plages prises en charge : « 1.2.3 », « =1.2.3 », « ^1.2.0 », « ~1.2.0 »,
 * « >=1.0.0 <2.0.0 », « 1.x », « * », et l'alternative « A || B ».
 */

export interface SemVer {
  major: number;
  minor: number;
  patch: number;
  prerelease: (string | number)[];
}

export type BumpKind = 'major' | 'minor' | 'patch' | 'prerelease';

const RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseVersion(input: string): SemVer | null {
  const m = RE.exec(input.trim());
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ? m[4].split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : [],
  };
}

export function isValidVersion(input: string): boolean {
  return parseVersion(input) !== null;
}

function must(input: string): SemVer {
  const v = parseVersion(input);
  if (!v) throw new TypeError(`Version invalide : « ${input} »`);
  return v;
}

export function formatVersion(v: SemVer): string {
  const base = `${v.major}.${v.minor}.${v.patch}`;
  return v.prerelease.length ? `${base}-${v.prerelease.join('.')}` : base;
}

function cmp(a: SemVer, b: SemVer): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  // Une préversion est inférieure à la version finale.
  const pa = a.prerelease;
  const pb = b.prerelease;
  if (!pa.length || !pb.length) return pb.length - pa.length;
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i];
    const y = pb[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    if (typeof x === 'number') return -1;
    if (typeof y === 'number') return 1;
    return x < y ? -1 : 1;
  }
  return 0;
}

/** Négatif si a < b, 0 si égales, positif si a > b. */
export function compareVersions(a: string, b: string): number {
  return Math.sign(cmp(must(a), must(b)));
}

export const gt = (a: string, b: string) => compareVersions(a, b) > 0;
export const lt = (a: string, b: string) => compareVersions(a, b) < 0;
export const eq = (a: string, b: string) => compareVersions(a, b) === 0;

export function bumpVersion(version: string, kind: BumpKind, preid = 'beta'): string {
  const v = must(version);
  switch (kind) {
    case 'major':
      return formatVersion({ major: v.major + 1, minor: 0, patch: 0, prerelease: [] });
    case 'minor':
      return formatVersion({ major: v.major, minor: v.minor + 1, patch: 0, prerelease: [] });
    case 'patch':
      return v.prerelease.length
        ? formatVersion({ ...v, prerelease: [] })
        : formatVersion({ ...v, patch: v.patch + 1, prerelease: [] });
    case 'prerelease': {
      if (!v.prerelease.length) {
        return formatVersion({ ...v, patch: v.patch + 1, prerelease: [preid, 0] });
      }
      const pre = [...v.prerelease];
      const last = pre[pre.length - 1];
      if (typeof last === 'number') pre[pre.length - 1] = last + 1;
      else pre.push(0);
      return formatVersion({ ...v, prerelease: pre });
    }
  }
}

/** Nature du changement entre deux versions (utile pour signaler les ruptures). */
export function diffVersions(from: string, to: string): BumpKind | null {
  const a = must(from);
  const b = must(to);
  if (cmp(a, b) === 0) return null;
  if (a.major !== b.major) return 'major';
  if (a.minor !== b.minor) return 'minor';
  if (a.patch !== b.patch) return 'patch';
  return 'prerelease';
}

type Comparator = (v: SemVer) => boolean;

function partial(input: string): { parts: (number | null)[]; pre: SemVer['prerelease'] } | null {
  const m = /^v?(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?(?:-([0-9A-Za-z.-]+))?$/.exec(input);
  if (!m) return null;
  const parts = [m[1], m[2], m[3]].map((p) => (p === undefined || /[xX*]/.test(p) ? null : Number(p)));
  const pre = m[4] ? m[4].split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : [];
  return { parts, pre };
}

function floor(parts: (number | null)[], pre: SemVer['prerelease']): SemVer {
  return { major: parts[0] ?? 0, minor: parts[1] ?? 0, patch: parts[2] ?? 0, prerelease: pre };
}

function comparator(token: string): Comparator {
  if (token === '*' || token === '' || token === 'x' || token === 'X') return () => true;
  const m = /^(\^|~|>=|<=|>|<|=)?(.+)$/.exec(token);
  if (!m) throw new TypeError(`Plage invalide : « ${token} »`);
  const op = m[1] ?? '';
  const p = partial(m[2] as string);
  if (!p) throw new TypeError(`Plage invalide : « ${token} »`);
  const [maj, min, pat] = p.parts as [number | null, number | null, number | null];
  const low = floor(p.parts, p.pre);

  const between = (hi: SemVer): Comparator => (v) => cmp(v, low) >= 0 && cmp(v, hi) < 0;

  switch (op) {
    case '>=':
      return (v) => cmp(v, low) >= 0;
    case '>':
      return (v) => cmp(v, low) > 0;
    case '<=':
      return (v) => cmp(v, low) <= 0;
    case '<':
      return (v) => cmp(v, low) < 0;
    case '^': {
      const M = maj ?? 0;
      if (M > 0 || min === null) return between({ major: M + 1, minor: 0, patch: 0, prerelease: [] });
      if (min > 0 || pat === null) return between({ major: 0, minor: min + 1, patch: 0, prerelease: [] });
      return between({ major: 0, minor: 0, patch: (pat ?? 0) + 1, prerelease: [] });
    }
    case '~':
      if (min === null) return between({ major: (maj ?? 0) + 1, minor: 0, patch: 0, prerelease: [] });
      return between({ major: maj ?? 0, minor: min + 1, patch: 0, prerelease: [] });
    default: {
      // Version exacte ou partielle (« 1.x », « 1.2 »).
      if (maj === null) return () => true;
      if (min === null) return between({ major: maj + 1, minor: 0, patch: 0, prerelease: [] });
      if (pat === null) return between({ major: maj, minor: min + 1, patch: 0, prerelease: [] });
      return (v) => cmp(v, low) === 0;
    }
  }
}

const rangeCache = new Map<string, Comparator[][]>();

function compileRange(range: string): Comparator[][] {
  let compiled = rangeCache.get(range);
  if (!compiled) {
    compiled = range.split('||').map((alt) =>
      alt
        .trim()
        .replace(/(\^|~|>=|<=|>|<|=)\s+/g, '$1')
        .split(/\s+/)
        .map(comparator),
    );
    if (rangeCache.size > 500) rangeCache.clear();
    rangeCache.set(range, compiled);
  }
  return compiled;
}

/** Vrai si la plage est lisible par le moteur de versions (même règles que satisfies). */
export function isValidRange(range: string): boolean {
  if (typeof range !== 'string' || range.trim() === '') return false;
  try {
    compileRange(range);
    return true;
  } catch {
    return false;
  }
}

/**
 * Vrai si la version satisfait la plage. Les préversions ne sont acceptées
 * que si la plage en mentionne une explicitement (comme npm), sauf avec includePrerelease.
 */
export function satisfies(version: string, range: string, includePrerelease = false): boolean {
  const v = parseVersion(version);
  if (!v) return false;
  if (v.prerelease.length && !includePrerelease && !range.includes('-')) return false;
  return compileRange(range).some((set) => set.every((c) => c(v)));
}

/** Plus haute version de la liste qui satisfait la plage. */
export function maxSatisfying(versions: readonly string[], range: string, includePrerelease = false): string | null {
  let best: string | null = null;
  for (const v of versions) {
    if (satisfies(v, range, includePrerelease) && (best === null || gt(v, best))) best = v;
  }
  return best;
}

export function sortVersions(versions: readonly string[]): string[] {
  return [...versions].sort(compareVersions);
}
