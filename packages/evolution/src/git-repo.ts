// Dépôt Git (Node : outils, CI, et base du desktop). Utilise les commandes bas niveau de Git
// sur un dépôt « nu » dédié : aucun dossier de travail n'est touché, aucun conflit de fichiers.
import { spawn } from 'node:child_process';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConflictError, type CommitInfo, type FileTree, type Repository } from './types.ts';

const ZERO = '0'.repeat(40);

interface RunOptions {
  input?: string;
  env?: Record<string, string>;
}

export class GitRepository implements Repository {
  private constructor(private readonly dir: string) {}

  /** Ouvre (ou crée) un dépôt Git nu dans `dir`. */
  static async open(dir: string): Promise<GitRepository> {
    const repo = new GitRepository(dir);
    const exists = await stat(join(dir, 'HEAD')).then(() => true, () => false);
    if (!exists) await repo.git(['init', '--bare', '--quiet', '--initial-branch=main', dir], {}, false);
    return repo;
  }

  private git(args: string[], opts: RunOptions = {}, inRepo = true): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn('git', inRepo ? ['-c', 'commit.gpgsign=false', '--git-dir', this.dir, ...args] : args, {
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...opts.env },
        stdio: [opts.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
      const out: Buffer[] = [];
      const err: Buffer[] = [];
      child.stdout!.on('data', (d: Buffer) => out.push(d));
      child.stderr!.on('data', (d: Buffer) => err.push(d));
      child.on('error', reject);
      child.on('close', (code) =>
        code === 0 ? resolve(Buffer.concat(out).toString('utf8')) : reject(new Error(`git ${args[0]} : ${Buffer.concat(err).toString('utf8').trim()}`)),
      );
      if (opts.input !== undefined && child.stdin) {
        // Git peut se terminer avant d'avoir tout lu : l'erreur réelle vient alors de « close ».
        child.stdin.on('error', () => undefined);
        child.stdin.end(opts.input);
      }
    });
  }

  private refName(name: string): string {
    if (!/^[a-z0-9][a-z0-9/_.-]*$/i.test(name) || name.includes('..')) throw new Error(`Nom de référence invalide : ${name}`);
    return `refs/heads/${name}`;
  }

  async resolve(ref: string): Promise<string | null> {
    const target = /^[0-9a-f]{40}$/.test(ref) ? ref : this.refName(ref);
    try {
      return (await this.git(['rev-parse', '--verify', '--quiet', `${target}^{commit}`])).trim() || null;
    } catch {
      return null;
    }
  }

  async readTree(commit: string): Promise<FileTree> {
    const listing = await this.git(['ls-tree', '-r', '-z', commit]);
    const tree: FileTree = {};
    for (const entry of listing.split('\0').filter(Boolean)) {
      const [meta, path] = entry.split('\t') as [string, string];
      const oid = meta.split(' ')[2]!;
      tree[path] = await this.git(['cat-file', 'blob', oid]);
    }
    return tree;
  }

  async commit(input: { parent: string | null; tree: FileTree; message: string; author: string; at: string }): Promise<string> {
    // Index temporaire : construit l'arbre sans dossier de travail.
    const tmp = await mkdtemp(join(tmpdir(), 'forge-index-'));
    const env = { GIT_INDEX_FILE: join(tmp, 'index') };
    try {
      for (const [path, content] of Object.entries(input.tree)) {
        if (path.startsWith('/') || path.split('/').includes('..')) throw new Error(`Chemin refusé : ${path}`);
        const blob = (await this.git(['hash-object', '-w', '--stdin'], { input: content })).trim();
        await this.git(['update-index', '--add', '--cacheinfo', `100644,${blob},${path}`], { env });
      }
      const tree = (await this.git(['write-tree'], { env })).trim();
      const who = { NAME: input.author, EMAIL: 'forge@localhost', DATE: input.at };
      return (
        await this.git(['commit-tree', tree, ...(input.parent ? ['-p', input.parent] : []), '-F', '-'], {
          input: input.message,
          env: {
            GIT_AUTHOR_NAME: who.NAME,
            GIT_AUTHOR_EMAIL: who.EMAIL,
            GIT_AUTHOR_DATE: who.DATE,
            GIT_COMMITTER_NAME: 'Forge Evolution',
            GIT_COMMITTER_EMAIL: who.EMAIL,
            GIT_COMMITTER_DATE: who.DATE,
          },
        })
      ).trim();
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  }

  async setRef(name: string, commit: string | null, expected: string | null): Promise<void> {
    const ref = this.refName(name);
    try {
      if (commit === null) await this.git(['update-ref', '-d', ref, expected ?? ZERO]);
      else await this.git(['update-ref', ref, commit, expected ?? ZERO]);
    } catch (e) {
      throw new ConflictError(`La référence « ${name} » a changé entre-temps (${(e as Error).message})`);
    }
  }

  async refs(prefix = ''): Promise<Record<string, string>> {
    const out = await this.git(['for-each-ref', '--format=%(refname:strip=2) %(objectname)', `refs/heads/${prefix}`]);
    return Object.fromEntries(
      out
        .split('\n')
        .filter(Boolean)
        .map((l) => l.split(' ') as [string, string])
        .filter(([name]) => name.startsWith(prefix)),
    );
  }

  async info(id: string): Promise<CommitInfo> {
    const [log] = await this.parseLog(await this.git(['log', '-1', '--format=%H%x1f%P%x1f%an%x1f%aI%x1f%B%x1e', id]));
    if (!log) throw new Error(`Commit introuvable : ${id}`);
    return log;
  }

  async log(from: string, limit = 100): Promise<CommitInfo[]> {
    const id = await this.resolve(from);
    if (!id) return [];
    return this.parseLog(await this.git(['log', '--first-parent', `-n${limit}`, '--format=%H%x1f%P%x1f%an%x1f%aI%x1f%B%x1e', id]));
  }

  private parseLog(text: string): CommitInfo[] {
    return text
      .split('\x1e')
      .map((r) => r.replace(/^\n/, ''))
      .filter(Boolean)
      .map((r) => {
        const [id, parents, author, at, message] = r.split('\x1f') as [string, string, string, string, string];
        return { id, parent: parents.split(' ')[0] || null, author, at: new Date(at).toISOString(), message: message.trim() };
      });
  }
}
