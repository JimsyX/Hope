import { canonicalJson, sha256, type StorageAdapter } from '@eco/core';
import { ConflictError, type CommitInfo, type FileTree, type Repository } from './types.ts';

interface StoredCommit {
  parent: string | null;
  tree: FileTree;
  message: string;
  author: string;
  at: string;
}

/**
 * Dépôt en base (web, tests) : commits immuables identifiés par leur empreinte SHA-256,
 * références modifiées uniquement par comparaison-échange.
 */
export class MemoryRepository implements Repository {
  private refsCache: Record<string, string> | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly storage: StorageAdapter) {}

  private async loadRefs(): Promise<Record<string, string>> {
    if (!this.refsCache) {
      const raw = await this.storage.get('evo.refs');
      this.refsCache = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    }
    return this.refsCache;
  }

  private async load(id: string): Promise<StoredCommit> {
    const raw = await this.storage.get(`evo.commit.${id}`);
    if (!raw) throw new Error(`Commit introuvable : ${id}`);
    const c = JSON.parse(raw) as StoredCommit;
    // Un commit modifié dans le stockage ne correspond plus à son empreinte : refus.
    if (sha256(canonicalJson(c)) !== id) throw new Error(`Commit altéré : ${id}`);
    return c;
  }

  async resolve(ref: string): Promise<string | null> {
    const refs = await this.loadRefs();
    if (ref in refs) return refs[ref]!;
    if (/^[0-9a-f]{64}$/.test(ref) && (await this.storage.get(`evo.commit.${ref}`))) return ref;
    return null;
  }

  async readTree(commit: string): Promise<FileTree> {
    return { ...(await this.load(commit)).tree };
  }

  async commit(input: StoredCommit): Promise<string> {
    const c: StoredCommit = { parent: input.parent, tree: input.tree, message: input.message, author: input.author, at: input.at };
    const id = sha256(canonicalJson(c));
    await this.storage.set(`evo.commit.${id}`, JSON.stringify(c));
    return id;
  }

  setRef(name: string, commit: string | null, expected: string | null): Promise<void> {
    // Les mises à jour de références sont faites l'une après l'autre.
    const run = this.queue.then(async () => {
      const refs = { ...(await this.loadRefs()) };
      const current = refs[name] ?? null;
      if (current !== expected) throw new ConflictError(`La référence « ${name} » a changé entre-temps`);
      if (commit === null) delete refs[name];
      else refs[name] = commit;
      await this.storage.set('evo.refs', JSON.stringify(refs));
      this.refsCache = refs;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  async refs(prefix = ''): Promise<Record<string, string>> {
    return Object.fromEntries(Object.entries(await this.loadRefs()).filter(([k]) => k.startsWith(prefix)));
  }

  async info(id: string): Promise<CommitInfo> {
    const c = await this.load(id);
    return { id, parent: c.parent, message: c.message, author: c.author, at: c.at };
  }

  async log(from: string, limit = 100): Promise<CommitInfo[]> {
    const out: CommitInfo[] = [];
    let id: string | null = await this.resolve(from);
    while (id && out.length < limit) {
      const info = await this.info(id);
      out.push(info);
      id = info.parent;
    }
    return out;
  }
}
