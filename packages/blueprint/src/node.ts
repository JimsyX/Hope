// Sonde de code pour Node (outils en ligne de commande, tests, CI). Jamais chargée dans le navigateur.
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import type { CodeProbe } from './code.ts';

const IGNORED = new Set(['node_modules', '.git', 'dist', 'target', 'test-results', 'playwright-report', '.turbo']);

export function nodeProbe(root: string): CodeProbe {
  let cache: string[] | null = null;
  async function walk(dir: string, out: string[]): Promise<void> {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (IGNORED.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, out);
      else if (entry.isFile()) out.push(relative(root, full).split(sep).join('/'));
    }
  }
  return {
    async files() {
      if (!cache) {
        cache = [];
        await walk(root, cache);
        cache.sort();
      }
      return cache;
    },
    async readText(path) {
      try {
        return await readFile(join(root, path), 'utf8');
      } catch {
        return null;
      }
    },
  };
}
