import type { Device, SyncPackage } from '@eco/contracts';
import type { Choice, ExportPreview, JournalEntry, PlanAction, SyncEngine, SyncPlan } from '@eco/sync';
import { useEffect, useState } from 'react';
import { explain } from '../components/Draft.tsx';
import { Badge, Card } from '../components/ui.tsx';
import { saveFile } from '../platform.ts';
import { loadSync } from '../sync.ts';

const SECTIONS: { action: PlanAction; title: string; tone: 'ok' | 'info' | 'warn' | 'danger' | 'neutral'; open: boolean }[] = [
  { action: 'conflict', title: 'Conflits : choisissez la version à garder', tone: 'warn', open: true },
  { action: 'receive', title: 'À recevoir', tone: 'info', open: true },
  { action: 'merge', title: 'Fusionnés automatiquement (sans rien perdre)', tone: 'info', open: true },
  { action: 'refused', title: 'Refusés', tone: 'danger', open: true },
  { action: 'local-newer', title: 'Plus récents ici (l’autre appareil les recevra avec votre prochain paquet)', tone: 'neutral', open: false },
  { action: 'deleted-here', title: 'Supprimés ici (pas recréés)', tone: 'neutral', open: false },
  { action: 'same', title: 'Déjà à jour', tone: 'ok', open: false },
  { action: 'local-only', title: 'Seulement sur cet appareil', tone: 'neutral', open: false },
];
const DIRECTION = { export: 'Paquet créé', import: 'Synchronisation reçue', undo: 'Synchronisation annulée' };

/** Page « Synchronisation » : travailler sur plusieurs appareils, par paquets, sans écrasement silencieux. */
export default function SyncView() {
  const [engine, setEngine] = useState<SyncEngine>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    loadSync().then(setEngine, (e: unknown) => setError(explain(e)));
  }, []);
  if (!engine) return <p className="empty">{error ?? 'Chargement de la synchronisation…'}</p>;
  return <SyncPage engine={engine} />;
}

function SyncPage({ engine }: { engine: SyncEngine }) {
  const [device, setDevice] = useState<Device>();
  const [name, setName] = useState('');
  const [rev, setRev] = useState(0);
  const refresh = () => setRev((r) => r + 1);
  useEffect(() => {
    void engine.device().then((d) => (setDevice(d), setName(d.name)));
  }, [engine]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Synchronisation</h1>
          <p className="lead">
          Travaillez sur plusieurs appareils. Créez un <strong>paquet</strong> ici, puis ouvrez-le sur l’autre appareil : rien ne passe par Internet,
          c’est vous qui transportez le fichier (clé USB, dossier partagé, e-mail…). Une modification faite des deux côtés n’est jamais écrasée sans
          votre choix, et tout ce qui est remplacé est d’abord sauvegardé.
          </p>
        </div>
      </header>
      <Card title="Cet appareil" icon="💻">
        <form className="row" onSubmit={(e) => { e.preventDefault(); void engine.rename(name).then((d) => setDevice(d)); }}>
          <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Nom de cet appareil" maxLength={60} />
          <button className="btn" disabled={!name.trim() || name.trim() === device?.name}>Renommer</button>
        </form>
        <p className="muted"><small>Ce nom apparaît sur l’autre appareil quand il reçoit vos paquets.</small></p>
      </Card>
      <SendCard engine={engine} rev={rev} onDone={refresh} />
      <ReceiveCard engine={engine} onDone={refresh} />
      <HistoryCard engine={engine} rev={rev} onDone={refresh} />
    </div>
  );
}

function SendCard({ engine, rev, onDone }: { engine: SyncEngine; rev: number; onDone: () => void }) {
  const [preview, setPreview] = useState<ExportPreview>();
  const [confidential, setConfidential] = useState(false);
  const [protect, setProtect] = useState(true);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [canEncrypt, setCanEncrypt] = useState(true);
  useEffect(() => {
    void engine.preview().then(setPreview, (e: unknown) => setMessage(explain(e)));
    void import('@eco/sync').then((m) => setCanEncrypt(m.encryptionAvailable()));
  }, [engine, rev]);

  const passwordProblem = protect && canEncrypt ? (password.length < 8 ? '8 caractères au moins' : password !== confirm ? 'les deux mots de passe diffèrent' : null) : null;
  async function create() {
    setBusy(true);
    setMessage(undefined);
    try {
      const pkg = await engine.exportPackage({ includeConfidential: confidential, ...(protect && canEncrypt && { password }), save: (text, name) => saveFile(name, text) });
      if (!pkg.saved) {
        setMessage('Enregistrement annulé : aucun paquet créé.');
        return;
      }
      setMessage(`Paquet créé (${pkg.count} élément(s))${protect && canEncrypt ? ', protégé par votre mot de passe' : ''} : ouvrez-le sur l’autre appareil.`);
      setPassword('');
      setConfirm('');
      onDone();
    } catch (e) {
      setMessage(`Aucun paquet créé : ${explain(e)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Envoyer vers un autre appareil" icon="📤">
      {!preview ? <p className="muted">Préparation…</p> : (
        <>
          <p>Le paquet contiendra :</p>
          <ul className="issues" aria-label="Contenu du paquet">
            {preview.included.map((i) => <li key={i.id}>✅ {i.label}</li>)}
            {!preview.included.length && <li className="muted">Rien à envoyer pour l’instant.</li>}
          </ul>
          {preview.confidential.length > 0 && (
            <label className="check">
              <input type="checkbox" checked={confidential} onChange={(e) => setConfidential(e.target.checked)} />
              Inclure aussi les données <strong>confidentielles</strong> ({preview.confidential.map((c) => c.label).join(', ')}) — votre accord sera demandé
            </label>
          )}
          {preview.excluded.length > 0 && (
            <ul className="issues" aria-label="Exclus du paquet">
              {preview.excluded.map((e) => <li key={e.id}>🚫 {e.label} : {e.reason}</li>)}
            </ul>
          )}
          <p className="muted"><small>Jamais synchronisés : réglages et journal de Forge Control, politique de l’IA, journaux d’exécution, clés et secrets. Une suppression ne se propage pas d’un appareil à l’autre.</small></p>
          {canEncrypt ? (
            <>
              <label className="check">
                <input type="checkbox" checked={protect} onChange={(e) => setProtect(e.target.checked)} />
                Protéger le paquet par un mot de passe (recommandé : le fichier peut passer par une clé USB ou un dossier partagé)
              </label>
              {protect && (
                <div className="row">
                  <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Mot de passe du paquet" placeholder="Mot de passe" autoComplete="new-password" />
                  <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label="Confirmer le mot de passe" placeholder="Confirmer" autoComplete="new-password" />
                  {password && passwordProblem && <span className="muted">{passwordProblem}</span>}
                </div>
              )}
              {protect && <p className="muted"><small>Le mot de passe n’est enregistré nulle part : notez-le, il sera demandé sur l’autre appareil.</small></p>}
            </>
          ) : <p className="muted"><small>Le chiffrement n’est pas disponible ici : le paquet sera en clair.</small></p>}
          <div className="row">
            <button className="btn btn-primary" disabled={busy || !preview.included.length && !confidential || !!passwordProblem} onClick={() => void create()}>
              Créer le paquet
            </button>
          </div>
        </>
      )}
      {message && <p className="muted" role="status">{message}</p>}
    </Card>
  );
}

function ReceiveCard({ engine, onDone }: { engine: SyncEngine; onDone: () => void }) {
  const [text, setText] = useState<string>();
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [pkg, setPkg] = useState<SyncPackage>();
  const [plan, setPlan] = useState<SyncPlan>();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [inputKey, setInputKey] = useState(0);

  const reset = () => {
    setText(undefined);
    setNeedsPassword(false);
    setPassword('');
    setPkg(undefined);
    setPlan(undefined);
    setChoices({});
    setInputKey((k) => k + 1);
  };

  async function open(content: string, pw?: string) {
    setBusy(true);
    setMessage(undefined);
    try {
      const read = await engine.readPackage(content, pw);
      setNeedsPassword(false);
      setPassword('');
      setPkg(read);
      setPlan(await engine.plan(read));
      setChoices({});
    } catch (e) {
      if (e instanceof Error && e.name === 'PasswordRequiredError') setNeedsPassword(true);
      else setMessage(explain(e));
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!plan) return;
    setBusy(true);
    setMessage(undefined);
    try {
      const r = await engine.apply(plan, choices);
      reset();
      setMessage(`Synchronisation appliquée : ${r.received} reçu(s), ${r.merged} fusionné(s), ${r.keptRemote + r.keptLocal} conflit(s) résolu(s), ${r.unchanged} inchangé(s)${r.refused ? `, ${r.refused} refusé(s)` : ''}.`);
      onDone();
    } catch (e) {
      setMessage(`Rien n’a été modifié : ${explain(e)}`);
    } finally {
      setBusy(false);
    }
  }

  const conflicts = plan?.entries.filter((e) => e.action === 'conflict') ?? [];
  const unresolved = conflicts.filter((c) => !choices[c.id]).length;
  const writes = plan?.entries.filter((e) => ['receive', 'merge', 'conflict'].includes(e.action)).length ?? 0;

  return (
    <Card title="Recevoir d’un autre appareil" icon="📥">
      <input
        key={inputKey}
        type="file"
        accept=".json,application/json"
        aria-label="Paquet de synchronisation"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          setPlan(undefined);
          void file.text().then((t) => {
            setText(t);
            void open(t);
          });
        }}
      />
      {needsPassword && text && (
        <form className="row" onSubmit={(e) => { e.preventDefault(); void open(text, password); }}>
          <span>Ce paquet est protégé :</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="Mot de passe du paquet reçu" placeholder="Mot de passe" autoFocus />
          <button className="btn" disabled={!password || busy}>Ouvrir</button>
        </form>
      )}
      {busy && <p className="muted">Lecture…</p>}
      {plan && pkg && (
        <div aria-label="Plan de synchronisation">
          <p>
            Paquet de <strong>« {plan.from.name} »</strong>, créé le {new Date(pkg.createdAt).toLocaleString('fr-FR')}. Rien n’est encore modifié :
            vérifiez, choisissez pour chaque conflit, puis appliquez.
          </p>
          {SECTIONS.map((s) => {
            const list = plan.entries.filter((e) => e.action === s.action);
            if (!list.length) return null;
            return (
              <details key={s.action} open={s.open} className="sync-section">
                <summary><Badge tone={s.tone}>{list.length}</Badge> {s.title}</summary>
                <ul className="issues">
                  {list.map((e) => (
                    <li key={e.id}>
                      {e.label}
                      {e.reason && <span className="muted"> — {e.reason}</span>}
                      {e.action === 'conflict' && (
                        <div className="row" role="radiogroup" aria-label={`Choix pour ${e.label}`}>
                          <label className="check">
                            <input type="radio" name={e.id} checked={choices[e.id] === 'local'} onChange={() => setChoices((c) => ({ ...c, [e.id]: 'local' }))} />
                            Garder la version de cet appareil
                          </label>
                          <label className="check">
                            <input type="radio" name={e.id} checked={choices[e.id] === 'remote'} onChange={() => setChoices((c) => ({ ...c, [e.id]: 'remote' }))} />
                            Prendre celle de « {plan.from.name} »
                          </label>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </details>
            );
          })}
          {pkg.excluded.length > 0 && (
            <p className="muted"><small>Non envoyés par l’autre appareil : {pkg.excluded.map((x) => `${x.label} (${x.reason})`).join(' ; ')}.</small></p>
          )}
          <div className="row">
            <button className="btn btn-primary" disabled={busy || unresolved > 0} onClick={() => void apply()}>
              {writes ? 'Appliquer la synchronisation' : 'Tout est déjà à jour : terminer'}
            </button>
            <button className="btn" disabled={busy} onClick={reset}>Abandonner</button>
            {unresolved > 0 && <span className="muted">{unresolved} conflit(s) sans choix</span>}
          </div>
          <p className="muted"><small>Ce qui sera remplacé est sauvegardé d’abord : vous pourrez annuler.</small></p>
        </div>
      )}
      {message && <p className="muted" role="status">{message}</p>}
    </Card>
  );
}

function HistoryCard({ engine, rev, onDone }: { engine: SyncEngine; rev: number; onDone: () => void }) {
  const [journal, setJournal] = useState<JournalEntry[]>([]);
  const [last, setLast] = useState<{ at: string; peer: string; count: number }>();
  const [message, setMessage] = useState<string>();
  useEffect(() => {
    void engine.journal().then(setJournal);
    void engine.lastBackup().then(setLast);
  }, [engine, rev]);

  async function undo() {
    setMessage(undefined);
    try {
      const r = await engine.undoLast();
      setMessage(`Synchronisation annulée : ${r.restored} élément(s) remis comme avant.${r.kept.length ? ` Gardés (ils n’existaient pas avant) : ${r.kept.join(', ')}.` : ''}`);
      onDone();
    } catch (e) {
      setMessage(`Rien n’a été modifié : ${explain(e)}`);
    }
  }

  return (
    <Card title="Historique" icon="🕘">
      {last ? (
        <div className="row">
          <button className="btn" onClick={() => void undo()}>Annuler la dernière synchronisation</button>
          <span className="muted">reçue de « {last.peer} » le {new Date(last.at).toLocaleString('fr-FR')} ({last.count} élément(s))</span>
        </div>
      ) : <p className="muted">Aucune synchronisation reçue à annuler.</p>}
      {message && <p className="muted" role="status">{message}</p>}
      <ul className="issues" aria-label="Journal de synchronisation">
        {journal.map((j) => (
          <li key={j.id}>
            <strong>{DIRECTION[j.direction]}</strong>
            {j.peer && <> · « {j.peer} »</>} · {new Date(j.at).toLocaleString('fr-FR')}
            {j.encrypted && <> · <Badge tone="ok">chiffré</Badge></>}
            <span className="muted"> · {Object.entries(j.counts).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`).join(', ') || 'rien'}</span>
          </li>
        ))}
        {!journal.length && <li className="muted">Rien pour l’instant.</li>}
      </ul>
      <p className="muted"><small>Le journal garde ce qui s’est passé, jamais le contenu.</small></p>
    </Card>
  );
}
