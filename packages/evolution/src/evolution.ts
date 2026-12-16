import { createId, type Gate } from '@eco/core';
import { diffTrees, type TreeDiff } from './diff.ts';
import { ConflictError, type CommitInfo, type FileTree, type Repository } from './types.ts';

export interface CheckIssue {
  level: 'error' | 'warning';
  message: string;
}

export interface CheckResult {
  name: string;
  ok: boolean;
  issues: CheckIssue[];
}

/** Vérification d'une modification préparée (validation, compatibilité, tests…). */
export interface Check {
  name: string;
  run(input: { base: FileTree; proposed: FileTree; diff: TreeDiff }): CheckResult['issues'] | Promise<CheckResult['issues']>;
}

export interface StagedChange {
  id: string;
  branch: string;
  base: string;
  commit: string;
  title: string;
  author: string;
  at: string;
}

export interface VerificationReport {
  ok: boolean;
  checks: CheckResult[];
  diff: TreeDiff;
  /** Permissions nécessaires pour intégrer cette modification. */
  kinds: string[];
}

export interface EvolutionOptions {
  repo: Repository;
  /** Porte d'autorisation (Forge Control) : intégrer et revenir en arrière en dépendent. */
  gate: Gate;
  /** Ce qui évolue (projet, module…) : sert de cible aux demandes d'autorisation. */
  target: string;
  /** Nom lisible, pour les demandes d'approbation. */
  label?: string;
  checks?: Check[];
  now?: () => Date;
}

const MANIFESTS = /(^|\/)(package\.json|Cargo\.toml|pnpm-lock\.yaml|package-lock\.json|Cargo\.lock)$/;
const MIGRATIONS = /(^|\/)migrations\/|\.migration\./;

/** Permissions nécessaires, de la plus courante à la plus sensible. */
export function requiredKinds(diff: TreeDiff): string[] {
  const kinds = new Set(['project.edit']);
  for (const f of diff.files) {
    if (f.status === 'removed') kinds.add('fs.delete');
    if (MANIFESTS.test(f.path)) kinds.add('deps.install');
    if (MIGRATIONS.test(f.path)) kinds.add('data.migrate');
  }
  // Ordre fixe : l'humain voit toujours les demandes dans le même ordre.
  return KIND_ORDER.filter((k) => kinds.has(k));
}

const KIND_ORDER = ['project.edit', 'fs.delete', 'deps.install', 'data.migrate'];

const MAIN = 'main';
const STAGING = 'staging/';
const BACKUP = 'backup/';

/**
 * Forge Evolution : une modification est préparée à part (branche), vérifiée,
 * puis intégrée à la version stable seulement après autorisation et sauvegarde.
 * Revenir en arrière crée une nouvelle version : l'historique n'est jamais effacé.
 */
export class Evolution {
  private readonly repo: Repository;
  private readonly gate: Gate;
  private readonly checks: Check[];
  private readonly now: () => Date;

  constructor(private readonly options: EvolutionOptions) {
    this.repo = options.repo;
    this.gate = options.gate;
    this.checks = options.checks ?? [];
    this.now = options.now ?? (() => new Date());
  }

  private get label(): string {
    return this.options.label ?? this.options.target;
  }

  /** Crée la première version si le dépôt est vide. */
  async init(tree: FileTree, author: string, message = 'Version initiale'): Promise<string> {
    const head = await this.repo.resolve(MAIN);
    if (head) return head;
    const id = await this.repo.commit({ parent: null, tree, message, author, at: this.now().toISOString() });
    await this.repo.setRef(MAIN, id, null);
    return id;
  }

  async current(): Promise<{ commit: string; tree: FileTree }> {
    const commit = await this.repo.resolve(MAIN);
    if (!commit) throw new Error('Aucune version : appeler init() d’abord.');
    return { commit, tree: await this.repo.readTree(commit) };
  }

  /** Prépare une modification dans un espace séparé. La version stable n'est pas touchée. */
  async prepare(input: { title: string; author: string; changes: Record<string, string | null> }): Promise<StagedChange> {
    const { commit: base, tree } = await this.current();
    const next = { ...tree };
    for (const [path, content] of Object.entries(input.changes)) {
      if (content === null) delete next[path];
      else next[path] = content;
    }
    const id = createId('chg');
    const at = this.now().toISOString();
    const commit = await this.repo.commit({ parent: base, tree: next, message: input.title, author: input.author, at });
    const branch = `${STAGING}${id}`;
    await this.repo.setRef(branch, commit, null);
    return { id, branch, base, commit, title: input.title, author: input.author, at };
  }

  /** Modifications préparées et pas encore intégrées. */
  async staged(): Promise<StagedChange[]> {
    const out: StagedChange[] = [];
    for (const [branch, commit] of Object.entries(await this.repo.refs(STAGING))) {
      const info = await this.repo.info(commit);
      out.push({ id: branch.slice(STAGING.length), branch, base: info.parent ?? '', commit, title: info.message, author: info.author, at: info.at });
    }
    return out.sort((a, b) => a.at.localeCompare(b.at));
  }

  /** Vérifie une modification : comparaison, contrôles, permissions nécessaires. */
  async verify(change: StagedChange): Promise<VerificationReport> {
    const [base, proposed] = await Promise.all([this.repo.readTree(change.base), this.repo.readTree(change.commit)]);
    return this.runChecks(base, proposed);
  }

  /**
   * Vérifie un contenu qui n'a pas encore été préparé (brouillon du Code Studio) par rapport
   * à la version stable actuelle. Rien n'est enregistré.
   */
  async check(tree: FileTree): Promise<VerificationReport> {
    return this.runChecks((await this.current()).tree, tree);
  }

  private async runChecks(base: FileTree, proposed: FileTree): Promise<VerificationReport> {
    const diff = diffTrees(base, proposed);
    const checks: CheckResult[] = [];
    for (const check of this.checks) {
      try {
        const issues = await check.run({ base, proposed, diff });
        checks.push({ name: check.name, ok: !issues.some((i) => i.level === 'error'), issues });
      } catch (e) {
        checks.push({ name: check.name, ok: false, issues: [{ level: 'error', message: `contrôle en échec : ${(e as Error).message}` }] });
      }
    }
    if (!diff.files.length) checks.push({ name: 'Modification', ok: false, issues: [{ level: 'error', message: 'aucun changement par rapport à la version actuelle' }] });
    return { ok: checks.every((c) => c.ok), checks, diff, kinds: requiredKinds(diff) };
  }

  /**
   * Intègre une modification vérifiée : autorisation pour chaque permission nécessaire,
   * sauvegarde de la version actuelle, puis mise à jour de la version stable.
   * Refusé si la version stable a changé depuis la préparation (aucun écrasement silencieux).
   */
  async integrate(change: StagedChange): Promise<CommitInfo> {
    const report = await this.verify(change);
    if (!report.ok) {
      const errors = report.checks.flatMap((c) => c.issues.filter((i) => i.level === 'error').map((i) => `${c.name} : ${i.message}`));
      throw new Error(`Vérification non réussie : ${errors.join(' ; ')}`);
    }
    const head = await this.repo.resolve(MAIN);
    if (head !== change.base) {
      throw new ConflictError('La version stable a changé depuis la préparation : préparez à nouveau la modification à partir de la version actuelle.');
    }
    for (const kind of report.kinds) {
      await this.gate.authorize({
        kind,
        target: this.options.target,
        reason: `Intégrer « ${change.title} » dans ${this.label}`,
        details: {
          change: change.id,
          author: change.author,
          files: report.diff.files.map((f) => `${f.status} ${f.path} (+${f.added} −${f.removed})`),
          kinds: report.kinds,
        },
      });
    }
    await this.backup(head);
    await this.repo.setRef(MAIN, change.commit, change.base);
    await this.repo.setRef(change.branch, null, change.commit);
    return this.repo.info(change.commit);
  }

  async discard(change: StagedChange): Promise<void> {
    await this.repo.setRef(change.branch, null, change.commit);
  }

  /**
   * Revient à une version précédente (la précédente par défaut) en créant une nouvelle version
   * qui en reprend le contenu. Toujours soumis à autorisation (« data.migrate »).
   */
  async rollback(author: string, to?: string): Promise<CommitInfo> {
    const head = await this.repo.resolve(MAIN);
    if (!head) throw new Error('Aucune version.');
    const headInfo = await this.repo.info(head);
    const targetId = to ?? headInfo.parent;
    if (!targetId) throw new Error('Aucune version précédente.');
    const history = await this.repo.log(MAIN, 1000);
    const target = history.find((c) => c.id === targetId);
    if (!target) throw new Error('Cette version ne fait pas partie de l’historique.');
    if (target.id === head) throw new Error('C’est déjà la version actuelle.');

    await this.gate.authorize({
      kind: 'data.migrate',
      target: this.options.target,
      reason: `Revenir à la version « ${target.message} » de ${this.label}`,
      details: { from: head.slice(0, 8), to: target.id.slice(0, 8), date: target.at },
    });
    await this.backup(head);
    const tree = await this.repo.readTree(target.id);
    const id = await this.repo.commit({ parent: head, tree, message: `Retour à « ${target.message} »`, author, at: this.now().toISOString() });
    await this.repo.setRef(MAIN, id, head);
    return this.repo.info(id);
  }

  async history(limit = 50): Promise<CommitInfo[]> {
    return this.repo.log(MAIN, limit);
  }

  async backups(): Promise<Record<string, string>> {
    return this.repo.refs(BACKUP);
  }

  private async backup(commit: string): Promise<void> {
    const stamp = this.now().toISOString().replace(/[:.]/g, '-');
    await this.repo.setRef(`${BACKUP}${stamp}-${commit.slice(0, 8)}-${createId('b').slice(-6)}`, commit, null);
  }
}
