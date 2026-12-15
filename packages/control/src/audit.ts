import { VersionedStore, type StorageAdapter } from '@eco/core';
import { AuditEntrySchema, type AuditEntry, type AuditEventType } from '@eco/contracts';
import { canonicalJson, sha256 } from './hash.ts';
import { redact } from './redact.ts';

export const GENESIS = '0'.repeat(64);

export interface AuditInput {
  type: AuditEventType;
  actor: string;
  kind?: string;
  target?: string;
  requestId?: string;
  note?: string;
}

export type IntegrityReport = { ok: true; count: number } | { ok: false; count: number; brokenAt: number; problem: string };

const hashOf = (e: Omit<AuditEntry, 'hash'>) => sha256(canonicalJson(e));

/**
 * Journal d'audit en ajout seul. Chaque entrée contient l'empreinte de la précédente :
 * modifier, supprimer ou réordonner une entrée casse la chaîne, et verify() le détecte.
 */
export class AuditLog {
  private entries: AuditEntry[] = [];
  private readonly store: VersionedStore<unknown[]>;
  private writing: Promise<void> = Promise.resolve();
  private loadProblem: string | null = null;

  constructor(
    storage: StorageAdapter,
    private readonly now: () => number = Date.now,
  ) {
    this.store = new VersionedStore<unknown[]>(storage, 'control.audit', { version: 1, defaults: () => [] });
  }

  async init(): Promise<this> {
    const loaded: unknown = await this.store.load();
    const raw = Array.isArray(loaded) ? loaded : [];
    if (!Array.isArray(loaded)) this.loadProblem = 'journal illisible';
    const parsed: AuditEntry[] = [];
    for (const item of raw) {
      const r = AuditEntrySchema.safeParse(item);
      if (!r.success) {
        this.loadProblem = `entrée ${parsed.length} illisible`;
        break;
      }
      parsed.push(r.data);
    }
    this.entries = parsed;
    return this;
  }

  /** Ajoute une entrée (textes masqués) ; les écritures sont faites dans l'ordre. */
  append(input: AuditInput): AuditEntry {
    const last = this.entries[this.entries.length - 1];
    const base: Omit<AuditEntry, 'hash'> = {
      seq: last ? last.seq + 1 : 0,
      at: new Date(this.now()).toISOString(),
      type: input.type,
      actor: redact(input.actor),
      ...(input.kind !== undefined && { kind: input.kind }),
      ...(input.target !== undefined && { target: redact(input.target) }),
      ...(input.requestId !== undefined && { requestId: input.requestId }),
      ...(input.note !== undefined && { note: redact(input.note) }),
      prev: last ? last.hash : GENESIS,
    };
    const entry: AuditEntry = { ...base, hash: hashOf(base) };
    this.entries.push(entry);
    const snapshot = [...this.entries];
    this.writing = this.writing.then(() => this.store.set(snapshot));
    return entry;
  }

  /** Attend que toutes les entrées soient enregistrées. */
  flush(): Promise<void> {
    return this.writing;
  }

  list(): readonly AuditEntry[] {
    return this.entries;
  }

  verify(): IntegrityReport {
    if (this.loadProblem) return { ok: false, count: this.entries.length, brokenAt: this.entries.length, problem: this.loadProblem };
    let prev = GENESIS;
    for (let i = 0; i < this.entries.length; i++) {
      const { hash, ...rest } = this.entries[i]!;
      if (rest.seq !== i) return { ok: false, count: this.entries.length, brokenAt: i, problem: 'numérotation rompue' };
      if (rest.prev !== prev) return { ok: false, count: this.entries.length, brokenAt: i, problem: 'chaînage rompu' };
      if (hashOf(rest) !== hash) return { ok: false, count: this.entries.length, brokenAt: i, problem: 'entrée modifiée' };
      prev = hash;
    }
    return { ok: true, count: this.entries.length };
  }
}
