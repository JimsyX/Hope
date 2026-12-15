import type { FileTree } from './types.ts';

export interface DiffLine {
  op: ' ' | '+' | '-';
  text: string;
}

export interface FileDiff {
  path: string;
  status: 'added' | 'removed' | 'modified';
  lines: DiffLine[];
  added: number;
  removed: number;
}

export interface TreeDiff {
  files: FileDiff[];
  added: number;
  removed: number;
}

/** Comparaison ligne à ligne (plus longue sous-séquence commune). */
export function diffLines(a: string, b: string): DiffLine[] {
  const x = a === '' ? [] : a.split('\n');
  const y = b === '' ? [] : b.split('\n');
  // Au-delà de cette taille, on montre un remplacement complet plutôt que de saturer la mémoire.
  if (x.length * y.length > 4_000_000) return [...x.map((t) => ({ op: '-' as const, text: t })), ...y.map((t) => ({ op: '+' as const, text: t }))];
  const n = x.length;
  const m = y.length;
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] = x[i] === y[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      out.push({ op: ' ', text: x[i]! });
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) out.push({ op: '-', text: x[i++]! });
    else out.push({ op: '+', text: y[j++]! });
  }
  while (i < n) out.push({ op: '-', text: x[i++]! });
  while (j < m) out.push({ op: '+', text: y[j++]! });
  return out;
}

export function diffTrees(base: FileTree, next: FileTree): TreeDiff {
  const paths = [...new Set([...Object.keys(base), ...Object.keys(next)])].sort();
  const files: FileDiff[] = [];
  for (const path of paths) {
    const a = base[path];
    const b = next[path];
    if (a === b) continue;
    const lines = diffLines(a ?? '', b ?? '');
    files.push({
      path,
      status: a === undefined ? 'added' : b === undefined ? 'removed' : 'modified',
      lines,
      added: lines.filter((l) => l.op === '+').length,
      removed: lines.filter((l) => l.op === '-').length,
    });
  }
  return { files, added: files.reduce((s, f) => s + f.added, 0), removed: files.reduce((s, f) => s + f.removed, 0) };
}

/** Ne garde que les lignes modifiées et quelques lignes de contexte autour. */
export function compact(lines: DiffLine[], context = 2): (DiffLine | null)[] {
  const keep = new Set<number>();
  lines.forEach((l, i) => {
    if (l.op !== ' ') for (let k = i - context; k <= i + context; k++) keep.add(k);
  });
  const out: (DiffLine | null)[] = [];
  let skipped = false;
  lines.forEach((l, i) => {
    if (keep.has(i)) {
      out.push(l);
      skipped = false;
    } else if (!skipped) {
      out.push(null);
      skipped = true;
    }
  });
  return out;
}
