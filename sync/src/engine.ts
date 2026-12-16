import {
  SYNC_FORMAT,
  SYNC_FORMAT_VERSION,
  SyncPackageSchema,
  type BrandId,
  type Device,
  type Sensitivity,
  type SyncItem,
  type SyncItemKind,
  type SyncPackage,
  type VersionClock,
} from '@eco/contracts';
import { canonicalJson, containsSecret, createId, sha256, VersionedStore, type Gate, type StorageAdapter } from '@eco/core';
import { compareClocks, mergeClocks, tick } from './clock.ts';
import { decryptText, encryptText } from './crypto.ts';

/** Un élément tel qu'une source le connaît sur cet appareil. */
export interface LocalItem {
  id: string;
  label: string;
  content: unknown;
  sensitivity: Sensitivity;
}

export type MergeResult = { content: unknown } | { conflict: string; resolutions?: { local: unknown; remote: unknown } };

/**
 * Une source de données synchronisables (projets, historiques, brouillons…), fournie par
 * l'application. Le moteur ne sait rien du format : il compare, transporte et protège.
 */
export interface SyncSource {
  kind: SyncItemKind;
  list(): Promise<LocalItem[]>;
  /** Vérifie un contenu reçu d'un autre appareil : message d'erreur, ou null s'il est valable. */
  validate(content: unknown, id: string): string | null;
  write(id: string, content: unknown): Promise<void>;
  /** Fusion automatique, quand les deux appareils ont modifié l'élément (facultatif). */
  merge?(local: unknown, remote: unknown, stamp: string): MergeResult;
}

export type PlanAction =
  | 'receive' // nouveau ou modifié sur l'autre appareil seulement
  | 'merge' // modifié des deux côtés, fusionné sans perte
  | 'conflict' // modifié des deux côtés : l'humain choisit
  | 'same' // identique
  | 'local-newer' // plus récent ici : l'autre appareil le recevra
  | 'local-only' // absent du paquet
  | 'deleted-here' // supprimé ici, inchangé là-bas : rien n'est recréé
  | 'refused'; // reçu mais refusé (empreinte, contenu, secret)

export interface PlanEntry {
  id: string;
  kind: SyncItemKind;
  label: string;
  action: PlanAction;
  /** Explication (refus, conflit). */
  reason?: string;
}

export type Choice = 'local' | 'remote';

export interface SyncPlan {
  from: Device;
  createdAt: string;
  entries: PlanEntry[];
  /** Interne : ce qui sera écrit, et l'état local au moment du plan (vérifié avant d'appliquer). */
  readonly internal: {
    remote: Map<string, SyncItem>;
    merged: Map<string, unknown>;
    resolutions: Map<string, { local: unknown; remote: unknown }>;
    localHashes: Map<string, string | null>;
  };
}

export interface SyncReport {
  received: number;
  merged: number;
  keptLocal: number;
  keptRemote: number;
  unchanged: number;
  refused: number;
}

export interface JournalEntry {
  id: string;
  at: string;
  direction: 'export' | 'import' | 'undo';
  /** L'autre appareil (nom seulement). */
  peer?: string;
  encrypted?: boolean;
  counts: Record<string, number>;
}

export interface ExportPreview {
  included: { id: string; label: string; sensitivity: Sensitivity }[];
  /** Confidentiels : seulement avec votre accord. */
  confidential: { id: string; label: string }[];
  excluded: { id: string; label: string; reason: string }[];
}

interface ItemState {
  hash: string | null; // null : supprimé sur cet appareil
  clock: VersionClock;
}
interface State {
  device: Device;
  items: Record<string, ItemState>;
  journal: JournalEntry[];
}
interface Backup {
  id: string;
  at: string;
  peer: string;
  items: { id: string; kind: SyncItemKind; label: string; content: unknown | null }[];
}

export class SyncRefusedError extends Error {
  override name = 'SyncRefusedError';
}
export class PasswordRequiredError extends Error {
  override name = 'PasswordRequiredError';
}

const JOURNAL_SIZE = 50;
const BACKUPS = 3;
const MAX_PACKAGE_CHARS = 64 * 1024 * 1024;
/** Comment un élément non envoyé est décrit dans le paquet (jamais par son nom). */
const UNNAMED: Record<SyncItemKind, string> = { project: 'Un projet', history: 'Un historique de versions', draft: 'Un brouillon du Code Studio' };
export const hashContent = (content: unknown) => sha256(canonicalJson(content));
const NEVER_SYNCED = 'Jamais synchronisés : réglages et journal de Forge Control, politique de l’IA, journaux d’exécution, clés et secrets.';
export { NEVER_SYNCED };

/**
 * Forge Sync : prépare un paquet pour un autre appareil, lit un paquet reçu, montre le plan,
 * et n'applique qu'après autorisation, **sans jamais écraser silencieusement** : un élément
 * modifié des deux côtés est un conflit que l'humain tranche, et tout ce qui est remplacé
 * est d'abord sauvegardé (« annuler la dernière synchronisation »).
 */
export class SyncEngine {
  private readonly state: VersionedStore<State>;
  private readonly backups: VersionedStore<Backup[]>;
  private readonly sources: Map<SyncItemKind, SyncSource>;

  constructor(
    private readonly options: {
      brand: BrandId;
      storage: StorageAdapter;
      sources: SyncSource[];
      gate: Gate;
      defaultDeviceName?: string;
      now?: () => Date;
    },
  ) {
    this.state = new VersionedStore<State>(options.storage, 'state', {
      version: 1,
      defaults: () => ({ device: { id: createId('dev').replace(/[^a-z0-9_]/g, '').toLowerCase(), name: options.defaultDeviceName ?? 'Cet appareil' }, items: {}, journal: [] }),
    });
    this.backups = new VersionedStore<Backup[]>(options.storage, 'backups', { version: 1, defaults: () => [] });
    this.sources = new Map(options.sources.map((s) => [s.kind, s]));
  }

  private now(): Date {
    return this.options.now?.() ?? new Date();
  }
  private stamp(): string {
    return this.now().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  }

  async device(): Promise<Device> {
    return (await this.state.load()).device;
  }

  async rename(name: string): Promise<Device> {
    const clean = name.trim().slice(0, 60);
    if (!clean) throw new SyncRefusedError('Donnez un nom à cet appareil.');
    const s = await this.state.load();
    await this.state.set({ ...s, device: { ...s.device, name: clean } });
    return { ...s.device, name: clean };
  }

  async journal(): Promise<JournalEntry[]> {
    return (await this.state.load()).journal;
  }

  async lastBackup(): Promise<{ at: string; peer: string; count: number } | undefined> {
    const b = (await this.backups.load())[0];
    return b && { at: b.at, peer: b.peer, count: b.items.length };
  }

  /** Lit les sources et met à jour les horloges : chaque changement local compte une version de plus. */
  private async scan(): Promise<{ state: State; local: Map<string, LocalItem & { kind: SyncItemKind; hash: string }> }> {
    const s = await this.state.load();
    const me = s.device.id;
    const local = new Map<string, LocalItem & { kind: SyncItemKind; hash: string }>();
    for (const source of this.sources.values()) {
      for (const item of await source.list()) {
        if (!item.id.startsWith(`${source.kind}:`)) throw new Error(`Élément mal nommé : ${item.id}`);
        local.set(item.id, { ...item, kind: source.kind, hash: hashContent(item.content) });
      }
    }
    const items: Record<string, ItemState> = { ...s.items };
    let changed = false;
    for (const [id, item] of local) {
      const st = items[id];
      if (!st) items[id] = { hash: item.hash, clock: { [me]: 1 } };
      else if (st.hash !== item.hash) items[id] = { hash: item.hash, clock: tick(st.clock, me) };
      else continue;
      changed = true;
    }
    for (const [id, st] of Object.entries(items)) {
      if (st.hash !== null && !local.has(id)) {
        items[id] = { hash: null, clock: tick(st.clock, me) };
        changed = true;
      }
    }
    const next = { ...s, items };
    if (changed) await this.state.set(next);
    return { state: next, local };
  }

  /** Ce qu'un paquet contiendrait, sans rien créer. */
  async preview(): Promise<ExportPreview> {
    const { local } = await this.scan();
    const out: ExportPreview = { included: [], confidential: [], excluded: [] };
    for (const item of [...local.values()].sort((a, b) => a.id.localeCompare(b.id))) {
      if (item.sensitivity === 'secret') out.excluded.push({ id: item.id, label: item.label, reason: 'marqué « secret » : ne quitte jamais cet appareil' });
      else if (containsSecret(canonicalJson(item.content))) out.excluded.push({ id: item.id, label: item.label, reason: 'contient une valeur qui ressemble à un secret (clé, mot de passe, jeton) : rangez-la dans le coffre-fort' });
      else if (item.sensitivity === 'confidential') out.confidential.push({ id: item.id, label: item.label });
      else out.included.push({ id: item.id, label: item.label, sensitivity: item.sensitivity });
    }
    return out;
  }

  /**
   * Crée le paquet (texte JSON). Les éléments confidentiels n'y sont mis qu'avec l'accord de
   * Forge Control ; les secrets, jamais. Avec un mot de passe, le paquet est chiffré.
   */
  async exportPackage(options: {
    includeConfidential?: boolean;
    password?: string;
    /** Enregistre le fichier (fenêtre « Enregistrer sous »…) ; `false` si l'humain a annulé : rien n'est alors noté au journal. */
    save?: (text: string, filename: string) => Promise<boolean>;
  } = {}): Promise<{ text: string; filename: string; count: number; saved: boolean }> {
    const preview = await this.preview();
    const { state, local } = await this.scan();
    const chosen = [...preview.included];
    const excluded = [...preview.excluded];
    if (preview.confidential.length) {
      if (options.includeConfidential) {
        await this.options.gate.authorize({
          kind: 'data.migrate',
          target: 'sync',
          reason: 'Mettre des données confidentielles dans un paquet de synchronisation',
          details: { éléments: preview.confidential.map((c) => c.label), chiffré: options.password ? 'oui' : 'non' },
        });
        chosen.push(...preview.confidential.map((c) => ({ ...c, sensitivity: 'confidential' as const })));
      } else excluded.push(...preview.confidential.map((c) => ({ ...c, reason: 'confidentiel : non inclus sans votre accord' })));
    }
    const pkg: SyncPackage = {
      format: SYNC_FORMAT,
      version: SYNC_FORMAT_VERSION,
      brand: this.options.brand,
      device: state.device,
      createdAt: this.now().toISOString(),
      items: chosen.map((c) => {
        const item = local.get(c.id)!;
        return { id: item.id, kind: item.kind, label: item.label, hash: item.hash, clock: state.items[item.id]!.clock, sensitivity: c.sensitivity as SyncItem['sensitivity'], content: item.content };
      }),
      // Le paquet dit ce qui n'est pas envoyé, sans le nommer : le nom d'un projet confidentiel est lui-même confidentiel.
      excluded: excluded.map((e) => ({ id: e.id.slice(0, 100), label: UNNAMED[local.get(e.id)?.kind ?? 'project'], reason: e.reason.slice(0, 300) })),
    };
    const plain = JSON.stringify(pkg);
    const text = options.password ? JSON.stringify(await encryptText(plain, options.password)) : plain;
    const safeName = state.device.name.normalize('NFD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'appareil';
    const filename = `forge-sync-${safeName}-${this.stamp()}.json`;
    const saved = options.save ? await options.save(text, filename) : true;
    if (saved) await this.record({ direction: 'export', encrypted: !!options.password, counts: { envoyés: pkg.items.length, exclus: pkg.excluded.length } });
    return { text, filename, count: pkg.items.length, saved };
  }

  /** Lit un paquet reçu (déchiffré si besoin) et le valide. Rien n'est modifié. */
  async readPackage(text: string, password?: string): Promise<SyncPackage> {
    if (text.length > MAX_PACKAGE_CHARS) throw new SyncRefusedError('Paquet trop volumineux (64 Mo au plus).');
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      throw new SyncRefusedError('Ce fichier n’est pas un paquet de synchronisation de Forge (JSON illisible).');
    }
    if (raw && typeof raw === 'object' && (raw as { encrypted?: unknown }).encrypted === true) {
      if (!password) throw new PasswordRequiredError('Ce paquet est protégé par un mot de passe.');
      return this.readPackage(await decryptText(raw, password));
    }
    const parsed = SyncPackageSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new SyncRefusedError(`Paquet refusé : ${issue ? `${issue.path.join('.') || 'paquet'} — ${issue.message}` : 'format inconnu'}.`);
    }
    const pkg = parsed.data;
    if (pkg.brand !== this.options.brand) throw new SyncRefusedError(`Ce paquet appartient à « ${pkg.brand} » : les données des marques restent séparées.`);
    if (pkg.device.id === (await this.device()).id) throw new SyncRefusedError('Ce paquet a été créé sur cet appareil : ouvrez-le sur l’autre appareil.');
    if (new Set(pkg.items.map((i) => i.id)).size !== pkg.items.length) throw new SyncRefusedError('Paquet refusé : un élément y figure deux fois.');
    return pkg;
  }

  /** Compare le paquet à cet appareil : ce qui arriverait, sans rien faire. */
  async plan(pkg: SyncPackage): Promise<SyncPlan> {
    const { state, local } = await this.scan();
    const entries: PlanEntry[] = [];
    const internal: SyncPlan['internal'] = { remote: new Map(), merged: new Map(), resolutions: new Map(), localHashes: new Map() };
    const stamp = this.stamp();
    for (const r of pkg.items) {
      const base = { id: r.id, kind: r.kind, label: r.label };
      const source = this.sources.get(r.kind);
      const refuse = (reason: string) => entries.push({ ...base, action: 'refused', reason });
      if (!source || !r.id.startsWith(`${r.kind}:`)) {
        refuse('type d’élément inconnu ici');
        continue;
      }
      if (hashContent(r.content) !== r.hash) {
        refuse('empreinte incorrecte : le contenu a été modifié ou abîmé');
        continue;
      }
      const invalid = source.validate(r.content, r.id);
      if (invalid) {
        refuse(invalid);
        continue;
      }
      if (containsSecret(canonicalJson(r.content))) {
        refuse('contient une valeur qui ressemble à un secret : non importé');
        continue;
      }
      const li = local.get(r.id);
      const st = state.items[r.id];
      internal.remote.set(r.id, r);
      internal.localHashes.set(r.id, li?.hash ?? null);
      if (!li) {
        if (st && st.hash === null) {
          const order = compareClocks(st.clock, r.clock);
          if (order === 'before' || order === 'concurrent') {
            entries.push({ ...base, action: 'conflict', reason: `supprimé ici, modifié sur « ${pkg.device.name} »` });
            internal.resolutions.set(r.id, { local: null, remote: r.content });
          } else entries.push({ ...base, action: 'deleted-here', reason: 'supprimé ici : il n’est pas recréé' });
        } else entries.push({ ...base, action: 'receive' });
        continue;
      }
      if (li.hash === r.hash) {
        entries.push({ ...base, action: 'same' });
        continue;
      }
      const order = st ? compareClocks(st.clock, r.clock) : 'concurrent';
      if (order === 'after') {
        entries.push({ ...base, action: 'local-newer' });
        continue;
      }
      const merged = source.merge?.(li.content, r.content, stamp);
      if (order === 'before') {
        // L'autre appareil a vu notre version : on la remplace (fusion si la source sait le faire).
        if (merged && 'content' in merged) internal.merged.set(r.id, merged.content);
        entries.push({ ...base, action: 'receive' });
        continue;
      }
      if (merged && 'content' in merged) {
        internal.merged.set(r.id, merged.content);
        entries.push({ ...base, action: hashContent(merged.content) === li.hash ? 'local-newer' : 'merge' });
      } else {
        entries.push({ ...base, action: 'conflict', reason: merged?.conflict ?? `modifié ici et sur « ${pkg.device.name} »` });
        internal.resolutions.set(r.id, merged?.resolutions ?? { local: li.content, remote: r.content });
      }
    }
    const inPackage = new Set(pkg.items.map((i) => i.id));
    for (const item of local.values()) {
      if (!inPackage.has(item.id)) entries.push({ id: item.id, kind: item.kind, label: item.label, action: 'local-only' });
    }
    return { from: pkg.device, createdAt: this.now().toISOString(), entries, internal };
  }

  /**
   * Applique un plan. Refuse s'il reste un conflit sans choix, ou si les données locales ont
   * changé depuis le plan. Demande l'autorisation (`data.migrate`), sauvegarde ce qui sera
   * remplacé, puis écrit.
   */
  async apply(plan: SyncPlan, choices: Record<string, Choice> = {}): Promise<SyncReport> {
    const conflicts = plan.entries.filter((e) => e.action === 'conflict');
    const missing = conflicts.filter((c) => choices[c.id] !== 'local' && choices[c.id] !== 'remote');
    if (missing.length) throw new SyncRefusedError(`Choisissez une version pour : ${missing.map((m) => m.label).join(', ')}.`);
    const { state, local } = await this.scan();
    for (const [id, hash] of plan.internal.localHashes) {
      if ((local.get(id)?.hash ?? null) !== hash) throw new SyncRefusedError(`« ${local.get(id)?.label ?? id} » a changé sur cet appareil depuis la préparation : relisez le paquet.`);
    }
    const me = state.device.id;
    const writes: { entry: PlanEntry; content: unknown; clock: VersionClock }[] = [];
    const clocks: Record<string, ItemState> = {};
    const report: SyncReport = { received: 0, merged: 0, keptLocal: 0, keptRemote: 0, unchanged: 0, refused: 0 };
    for (const entry of plan.entries) {
      const r = plan.internal.remote.get(entry.id);
      const st = state.items[entry.id];
      const seen = mergeClocks(st?.clock ?? {}, r?.clock ?? {});
      if (entry.action === 'refused') report.refused++;
      else if (entry.action === 'same' || entry.action === 'local-newer' || entry.action === 'deleted-here') {
        report.unchanged++;
        if (r && st) clocks[entry.id] = { hash: st.hash, clock: seen };
      } else if (entry.action === 'receive' || entry.action === 'merge') {
        const content = plan.internal.merged.has(entry.id) ? plan.internal.merged.get(entry.id) : r!.content;
        const own = hashContent(content) !== r!.hash; // un résultat nouveau est une version de cet appareil
        writes.push({ entry, content, clock: own ? tick(seen, me) : seen });
        if (entry.action === 'merge') report.merged++;
        else report.received++;
      } else if (entry.action === 'conflict') {
        const res = plan.internal.resolutions.get(entry.id)!;
        if (choices[entry.id] === 'remote') {
          const own = hashContent(res.remote) !== r!.hash;
          writes.push({ entry, content: res.remote, clock: own ? tick(seen, me) : seen });
          report.keptRemote++;
        } else {
          report.keptLocal++;
          const current = local.get(entry.id);
          // Garder la version d'ici compte comme une nouvelle version d'ici : l'autre appareil la recevra.
          if (res.local === null) clocks[entry.id] = { hash: null, clock: tick(seen, me) };
          else if (current && hashContent(res.local) !== current.hash) writes.push({ entry, content: res.local, clock: tick(seen, me) });
          else clocks[entry.id] = { hash: current?.hash ?? null, clock: tick(seen, me) };
        }
      }
    }

    if (writes.length) {
      await this.options.gate.authorize({
        kind: 'data.migrate',
        target: 'sync',
        reason: `Recevoir des données de « ${plan.from.name} » (synchronisation)`,
        details: {
          reçus: report.received,
          fusionnés: report.merged,
          'conflits : version de l’autre appareil': report.keptRemote,
          'conflits : version d’ici': report.keptLocal,
          éléments: writes.map((w) => w.entry.label),
          sauvegarde: 'oui, avant tout remplacement',
        },
      });
      const backup: Backup = {
        id: createId('bk'),
        at: this.now().toISOString(),
        peer: plan.from.name,
        items: writes.map((w) => ({ id: w.entry.id, kind: w.entry.kind, label: w.entry.label, content: local.get(w.entry.id)?.content ?? null })),
      };
      await this.backups.set([backup, ...(await this.backups.load())].slice(0, BACKUPS));
      for (const w of writes) {
        await this.sources.get(w.entry.kind)!.write(w.entry.id, w.content);
        clocks[w.entry.id] = { hash: hashContent(w.content), clock: w.clock };
      }
    }
    const s = await this.state.load();
    await this.state.set({ ...s, items: { ...s.items, ...clocks } });
    await this.record({
      direction: 'import',
      peer: plan.from.name,
      counts: { reçus: report.received, fusionnés: report.merged, 'gardés ici': report.keptLocal, 'pris là-bas': report.keptRemote, refusés: report.refused },
    });
    return report;
  }

  /**
   * Annule la dernière synchronisation reçue : remet ce qui avait été remplacé. Les éléments
   * qui n'existaient pas avant sont **gardés** (rien n'est supprimé sans demande explicite).
   */
  async undoLast(): Promise<{ restored: number; kept: string[] }> {
    const [last, ...rest] = await this.backups.load();
    if (!last) throw new SyncRefusedError('Aucune synchronisation à annuler.');
    const restore = last.items.filter((i) => i.content !== null);
    await this.options.gate.authorize({
      kind: 'data.migrate',
      target: 'sync',
      reason: `Annuler la synchronisation reçue de « ${last.peer} » (${new Date(last.at).toLocaleString('fr-FR')})`,
      details: { remis: restore.map((i) => i.label), 'gardés (nouveaux)': last.items.filter((i) => i.content === null).map((i) => i.label) },
    });
    for (const item of restore) await this.sources.get(item.kind)!.write(item.id, item.content);
    await this.backups.set(rest);
    await this.scan(); // les éléments remis deviennent une nouvelle version d'ici
    await this.record({ direction: 'undo', peer: last.peer, counts: { remis: restore.length } });
    return { restored: restore.length, kept: last.items.filter((i) => i.content === null).map((i) => i.label) };
  }

  private async record(entry: Omit<JournalEntry, 'id' | 'at'>): Promise<void> {
    const s = await this.state.load();
    const full: JournalEntry = { id: createId('sj'), at: this.now().toISOString(), ...entry };
    await this.state.set({ ...s, journal: [full, ...s.journal].slice(0, JOURNAL_SIZE) });
  }
}
