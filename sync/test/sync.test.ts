import { describe, expect, it } from 'vitest';
import { canonicalJson, GateRefusedError, MemoryStorage, sha256, type Gate, type GateRequest } from '@eco/core';
import type { Sensitivity, SyncPackage } from '@eco/contracts';
import {
  compareClocks,
  isAncestor,
  mergeClocks,
  mergeHistories,
  PasswordRequiredError,
  SyncEngine,
  SyncRefusedError,
  validateHistory,
  WrongPasswordError,
  type HistoryContent,
  type StoredCommit,
  type SyncSource,
} from '../src/index.ts';

/** Un « appareil » de test : ses propres données, son propre moteur. */
function device(name: string, opts: { gate?: Gate } = {}) {
  const data = { project: new Map<string, unknown>(), draft: new Map<string, unknown>(), history: new Map<string, HistoryContent>() };
  const sensitivity = new Map<string, Sensitivity>();
  const requests: GateRequest[] = [];
  const kv = (kind: 'project' | 'draft'): SyncSource => ({
    kind,
    list: async () => [...data[kind]].map(([id, content]) => ({ id, label: `${kind} ${id}`, content, sensitivity: sensitivity.get(id) ?? 'internal' })),
    validate: (c) => (c && typeof c === 'object' ? null : 'contenu illisible'),
    write: async (id, c) => void data[kind].set(id, c),
  });
  const history: SyncSource = {
    kind: 'history',
    list: async () => [...data.history].map(([id, content]) => ({ id, label: `historique ${id}`, content, sensitivity: 'internal' })),
    validate: validateHistory,
    write: async (id, c) => void data.history.set(id, c as HistoryContent),
    merge: (l, r, stamp) => mergeHistories(l as HistoryContent, r as HistoryContent, stamp),
  };
  const gate: Gate = {
    async authorize(r) {
      requests.push(r);
      return opts.gate?.authorize(r);
    },
  };
  const engine = new SyncEngine({ brand: 'forge', storage: new MemoryStorage(), sources: [kv('project'), kv('draft'), history], gate, defaultDeviceName: name });
  return { engine, data, sensitivity, requests };
}

async function send(from: ReturnType<typeof device>, to: ReturnType<typeof device>, choices: Record<string, 'local' | 'remote'> = {}) {
  const pkg = await to.engine.readPackage((await from.engine.exportPackage()).text);
  const plan = await to.engine.plan(pkg);
  const report = await to.engine.apply(plan, choices);
  return { plan, report, actions: Object.fromEntries(plan.entries.map((e) => [e.id, e.action])) };
}

function commit(commits: Record<string, StoredCommit>, parent: string | null, tree: Record<string, string>, message: string): string {
  const c: StoredCommit = { parent, tree, message, author: 'humain:local', at: '2026-12-16T10:00:00.000Z' };
  const id = sha256(canonicalJson(c));
  commits[id] = c;
  return id;
}

describe('horloges de version', () => {
  it('distinguent « à jour », « plus récent » et « modifié des deux côtés »', () => {
    expect(compareClocks({ dev_a: 1 }, { dev_a: 1 })).toBe('equal');
    expect(compareClocks({ dev_a: 1 }, { dev_a: 2 })).toBe('before');
    expect(compareClocks({ dev_a: 2, dev_b: 1 }, { dev_a: 2 })).toBe('after');
    expect(compareClocks({ dev_a: 2 }, { dev_a: 1, dev_b: 1 })).toBe('concurrent');
    expect(mergeClocks({ dev_a: 2 }, { dev_a: 1, dev_b: 3 })).toEqual({ dev_a: 2, dev_b: 3 });
  });
});

describe('Forge Sync : deux appareils', () => {
  it('premier envoi : tout est reçu, puis tout est à jour', async () => {
    const a = device('Ordinateur');
    const b = device('Portable');
    a.data.project.set('project:p1', { name: 'Luciole', v: 1 });
    a.data.draft.set('draft:p1', { changes: { 'src/a.ts': 'x' } });
    const first = await send(a, b);
    expect(first.actions).toEqual({ 'project:p1': 'receive', 'draft:p1': 'receive' });
    expect(b.data.project.get('project:p1')).toEqual({ name: 'Luciole', v: 1 });
    expect(b.requests.map((r) => r.kind)).toEqual(['data.migrate']); // une seule autorisation
    const again = await send(a, b);
    expect(Object.values(again.actions)).toEqual(['same', 'same']);
  });

  it('une modification d’un seul côté passe ; une version plus récente ici n’est jamais remplacée', async () => {
    const a = device('A');
    const b = device('B');
    a.data.project.set('project:p1', { v: 1 });
    await send(a, b);
    b.data.project.set('project:p1', { v: 2 });
    expect((await send(b, a)).actions['project:p1']).toBe('receive');
    expect(a.data.project.get('project:p1')).toEqual({ v: 2 });
    // B modifie encore ; A envoie sa version (plus ancienne) : B garde la sienne.
    b.data.project.set('project:p1', { v: 3 });
    const back = await send(a, b);
    expect(back.actions['project:p1']).toBe('local-newer');
    expect(b.data.project.get('project:p1')).toEqual({ v: 3 });
  });

  it('modifié des deux côtés : conflit, aucun écrasement sans choix, et le choix se propage', async () => {
    const a = device('A');
    const b = device('B');
    a.data.project.set('project:p1', { v: 1 });
    await send(a, b);
    a.data.project.set('project:p1', { v: 'A' });
    b.data.project.set('project:p1', { v: 'B' });
    const pkg = await b.engine.readPackage((await a.engine.exportPackage()).text);
    const plan = await b.engine.plan(pkg);
    expect(plan.entries[0]).toMatchObject({ action: 'conflict' });
    await expect(b.engine.apply(plan)).rejects.toThrow(/Choisissez une version/);
    expect(b.data.project.get('project:p1')).toEqual({ v: 'B' });
    // B garde sa version : c'est une nouvelle version de B, que A reçoit ensuite sans conflit.
    await b.engine.apply(plan, { 'project:p1': 'local' });
    expect(b.data.project.get('project:p1')).toEqual({ v: 'B' });
    expect((await send(b, a)).actions['project:p1']).toBe('receive');
    expect(a.data.project.get('project:p1')).toEqual({ v: 'B' });
  });

  it('prendre la version de l’autre appareil : l’ancienne est sauvegardée, et « annuler » la remet', async () => {
    const a = device('A');
    const b = device('B');
    a.data.project.set('project:p1', { v: 1 });
    await send(a, b);
    a.data.project.set('project:p1', { v: 'A' });
    a.data.project.set('project:p2', { nouveau: true });
    b.data.project.set('project:p1', { v: 'B' });
    const { report } = await send(a, b, { 'project:p1': 'remote' });
    expect(report).toMatchObject({ keptRemote: 1, received: 1 });
    expect(b.data.project.get('project:p1')).toEqual({ v: 'A' });
    expect(await b.engine.lastBackup()).toMatchObject({ peer: 'A', count: 2 });
    const undo = await b.engine.undoLast();
    expect(undo).toEqual({ restored: 1, kept: ['project project:p2'] });
    expect(b.data.project.get('project:p1')).toEqual({ v: 'B' });
    expect(b.data.project.has('project:p2')).toBe(true); // rien n'est supprimé sans demande
    // La sauvegarde suivante est celle du premier envoi (rien n'existait avant : rien à remettre).
    expect(await b.engine.lastBackup()).toMatchObject({ count: 1 });
    expect((await b.engine.journal()).map((j) => j.direction)).toEqual(['undo', 'import', 'import']);
  });

  it('refus de l’autorisation : rien n’est écrit', async () => {
    const a = device('A');
    const b = device('B', { gate: { authorize: async (r) => { throw new GateRefusedError('refusé', r, 'rejected'); } } });
    a.data.project.set('project:p1', { v: 1 });
    const pkg = await b.engine.readPackage((await a.engine.exportPackage()).text);
    await expect(b.engine.apply(await b.engine.plan(pkg))).rejects.toThrow(GateRefusedError);
    expect(b.data.project.size).toBe(0);
    expect(await b.engine.lastBackup()).toBeUndefined();
    await expect(b.engine.undoLast()).rejects.toThrow(/Aucune synchronisation/);
  });

  it('données modifiées ici entre le plan et l’application : refus, rien n’est écrit', async () => {
    const a = device('A');
    const b = device('B');
    a.data.project.set('project:p1', { v: 1 });
    await send(a, b);
    a.data.project.set('project:p1', { v: 2 });
    const plan = await b.engine.plan(await b.engine.readPackage((await a.engine.exportPackage()).text));
    b.data.project.set('project:p1', { v: 'modifié pendant ce temps' });
    await expect(b.engine.apply(plan)).rejects.toThrow(/a changé sur cet appareil/);
    expect(b.data.project.get('project:p1')).toEqual({ v: 'modifié pendant ce temps' });
  });

  it('une suppression ne se propage pas, et ne fait pas réapparaître l’élément', async () => {
    const a = device('A');
    const b = device('B');
    a.data.project.set('project:p1', { v: 1 });
    await send(a, b);
    b.data.project.delete('project:p1');
    expect((await send(a, b)).actions['project:p1']).toBe('deleted-here');
    expect(b.data.project.has('project:p1')).toBe(false);
    // Modifié sur A après la suppression sur B : c'est un conflit (restaurer ou laisser supprimé).
    a.data.project.set('project:p1', { v: 2 });
    const pkg = await b.engine.readPackage((await a.engine.exportPackage()).text);
    const plan = await b.engine.plan(pkg);
    expect(plan.entries[0]).toMatchObject({ action: 'conflict', reason: expect.stringMatching(/supprimé ici/) });
    await b.engine.apply(plan, { 'project:p1': 'remote' });
    expect(b.data.project.get('project:p1')).toEqual({ v: 2 });
  });
});

describe('Forge Sync : secrets et confidentialité', () => {
  const KEY = `sk-proj-${'A'.repeat(32)}`;

  it('un élément qui contient un secret ne part jamais (et le paquet ne le contient pas)', async () => {
    const a = device('A');
    a.data.project.set('project:p1', { v: 1 });
    a.data.draft.set('draft:p1', { changes: { 'src/api.ts': `const cle = "${KEY}";` } });
    a.data.project.set('project:p2', { v: 1 });
    a.sensitivity.set('project:p2', 'secret');
    const preview = await a.engine.preview();
    expect(preview.excluded.map((e) => e.id)).toEqual(['draft:p1', 'project:p2']);
    const { text, count } = await a.engine.exportPackage();
    expect(count).toBe(1);
    expect(text).not.toContain(KEY);
    expect(text).toContain('ressemble à un secret');
  });

  it('un enregistrement annulé ne laisse aucune trace « paquet créé » au journal', async () => {
    const a = device('A');
    a.data.project.set('project:p1', { v: 1 });
    const cancelled = await a.engine.exportPackage({ save: async () => false });
    expect(cancelled.saved).toBe(false);
    expect(await a.engine.journal()).toEqual([]);
    let written = '';
    const ok = await a.engine.exportPackage({ save: async (text, name) => { written = `${name}:${text.length}`; return true; } });
    expect(ok.saved).toBe(true);
    expect(written).toMatch(/^forge-sync-.+\.json:\d+$/);
    expect((await a.engine.journal()).map((j) => j.direction)).toEqual(['export']);
  });

  it('un secret glissé dans un paquet fabriqué est refusé à la réception', async () => {
    const a = device('A');
    const b = device('B');
    a.data.project.set('project:p1', { v: 1 });
    const pkg = JSON.parse((await a.engine.exportPackage()).text) as SyncPackage;
    const content = { v: 1, cle: KEY };
    pkg.items[0] = { ...pkg.items[0]!, content, hash: sha256(canonicalJson(content)) };
    const plan = await b.engine.plan(await b.engine.readPackage(JSON.stringify(pkg)));
    expect(plan.entries[0]).toMatchObject({ action: 'refused', reason: expect.stringMatching(/secret/) });
    await b.engine.apply(plan);
    expect(b.data.project.size).toBe(0);
  });

  it('confidentiel : exclu par défaut ; inclus seulement avec l’accord de Control', async () => {
    const a = device('A');
    a.data.project.set('project:p1', { v: 1 });
    a.sensitivity.set('project:p1', 'confidential');
    const without = await a.engine.exportPackage();
    expect(without.count).toBe(0);
    expect(a.requests).toEqual([]);
    // Le paquet signale l'élément non envoyé sans le nommer (le nom aussi est confidentiel).
    expect(without.text).not.toContain('project project:p1');
    expect((JSON.parse(without.text) as SyncPackage).excluded).toEqual([{ id: 'project:p1', label: 'Un projet', reason: expect.stringMatching(/confidentiel/) }]);
    const withConsent = await a.engine.exportPackage({ includeConfidential: true });
    expect(withConsent.count).toBe(1);
    expect(a.requests[0]).toMatchObject({ kind: 'data.migrate', reason: expect.stringMatching(/confidentielles/) });
    const refusing = device('C', { gate: { authorize: async (r) => { throw new GateRefusedError('refusé', r, 'rejected'); } } });
    refusing.data.project.set('project:p1', { v: 1 });
    refusing.sensitivity.set('project:p1', 'confidential');
    await expect(refusing.engine.exportPackage({ includeConfidential: true })).rejects.toThrow(GateRefusedError);
  });
});

describe('Forge Sync : paquets reçus (données extérieures)', () => {
  it('contenu altéré, paquet d’une autre marque ou de cet appareil, fichier illisible : refusés', async () => {
    const a = device('A');
    const b = device('B');
    a.data.project.set('project:p1', { v: 1 });
    const text = (await a.engine.exportPackage()).text;
    const altered = JSON.parse(text) as SyncPackage;
    altered.items[0]!.content = { v: 999 };
    const plan = await b.engine.plan(await b.engine.readPackage(JSON.stringify(altered)));
    expect(plan.entries[0]).toMatchObject({ action: 'refused', reason: expect.stringMatching(/empreinte/) });
    await expect(b.engine.readPackage(JSON.stringify({ ...JSON.parse(text), brand: 'hope' }))).rejects.toThrow(/marques restent séparées/);
    await expect(a.engine.readPackage(text)).rejects.toThrow(/créé sur cet appareil/);
    await expect(b.engine.readPackage('pas du json')).rejects.toThrow(SyncRefusedError);
    await expect(b.engine.readPackage(JSON.stringify({ format: 'autre' }))).rejects.toThrow(/Paquet refusé/);
  });

  it('chiffrement : illisible sans le mot de passe, mauvais mot de passe refusé', async () => {
    const a = device('A');
    const b = device('B');
    a.data.project.set('project:p1', { name: 'Luciole' });
    const { text } = await a.engine.exportPackage({ password: 'phrase de passe longue' });
    expect(text).not.toContain('Luciole');
    await expect(b.engine.readPackage(text)).rejects.toThrow(PasswordRequiredError);
    await expect(b.engine.readPackage(text, 'mauvais mot de passe')).rejects.toThrow(WrongPasswordError);
    const tampered = JSON.parse(text) as { data: string };
    tampered.data = `${tampered.data.slice(0, -8)}AAAAAAA=`;
    await expect(b.engine.readPackage(JSON.stringify(tampered), 'phrase de passe longue')).rejects.toThrow(WrongPasswordError);
    const pkg = await b.engine.readPackage(text, 'phrase de passe longue');
    expect(pkg.items[0]!.content).toEqual({ name: 'Luciole' });
    await expect(a.engine.exportPackage({ password: 'court' })).rejects.toThrow(/trop court/);
  });
});

describe('Forge Sync : historiques (Evolution)', () => {
  function base() {
    const commits: Record<string, StoredCommit> = {};
    const c0 = commit(commits, null, { 'forge.blueprint.json': '{}' }, 'Création');
    return { commits, c0 };
  }

  it('validation : versions vérifiées par leur empreinte, références existantes', () => {
    const { commits, c0 } = base();
    expect(validateHistory({ refs: { main: c0 }, commits })).toBeNull();
    const forged = { ...commits, [c0]: { ...commits[c0]!, message: 'modifié' } };
    expect(validateHistory({ refs: { main: c0 }, commits: forged })).toMatch(/altérée/);
    expect(validateHistory({ refs: { main: 'f'.repeat(64) }, commits })).toMatch(/absente/);
    expect(validateHistory({ refs: { '../../x': c0 }, commits })).toMatch(/refusée/);
  });

  it('avance d’un seul côté : fusion automatique ; proposition déjà intégrée retirée ; sauvegardes réunies', () => {
    const { commits, c0 } = base();
    const c1 = commit(commits, c0, { 'forge.blueprint.json': '{"a":1}' }, 'Proposition intégrée sur B');
    const local: HistoryContent = { refs: { main: c0, 'staging/p1': c1 }, commits: { [c0]: commits[c0]! , [c1]: commits[c1]! } };
    const remote: HistoryContent = { refs: { main: c1, 'backup/x': c0 }, commits };
    const merged = mergeHistories(local, remote, '20261216T100000Z');
    expect('content' in merged && merged.content.refs).toEqual({ main: c1, 'backup/x': c0 });
    expect(isAncestor(commits, c0, c1)).toBe(true);
  });

  it('version stable divergente : conflit, et l’autre version est gardée en sauvegarde quel que soit le choix', async () => {
    const { commits, c0 } = base();
    const ca = commit(commits, c0, { f: 'A' }, 'Sur A');
    const cb = commit(commits, c0, { f: 'B' }, 'Sur B');
    const a = device('A');
    const b = device('B');
    a.data.history.set('history:p1', { refs: { main: c0 }, commits: { [c0]: commits[c0]! } });
    await send(a, b);
    a.data.history.set('history:p1', { refs: { main: ca }, commits: { [c0]: commits[c0]!, [ca]: commits[ca]! } });
    b.data.history.set('history:p1', { refs: { main: cb }, commits: { [c0]: commits[c0]!, [cb]: commits[cb]! } });
    const plan = await b.engine.plan(await b.engine.readPackage((await a.engine.exportPackage()).text));
    expect(plan.entries[0]).toMatchObject({ action: 'conflict', reason: expect.stringMatching(/version stable/) });
    await b.engine.apply(plan, { 'history:p1': 'local' });
    const h = b.data.history.get('history:p1')!;
    expect(h.refs.main).toBe(cb);
    expect(Object.entries(h.refs).find(([k]) => k.startsWith('backup/sync-'))?.[1]).toBe(ca);
    expect(Object.keys(h.commits).sort()).toEqual([c0, ca, cb].sort());
    // A reçoit ensuite la version choisie, sans conflit, et garde lui aussi la sienne en sauvegarde.
    expect((await send(b, a)).actions['history:p1']).toBe('receive');
    expect(a.data.history.get('history:p1')!.refs.main).toBe(cb);
    expect(Object.values(a.data.history.get('history:p1')!.refs)).toContain(ca);
  });
});
