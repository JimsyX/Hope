import type { CodeWorkspace } from '@eco/code-studio';
import type { StagedChange } from '@eco/evolution';
import type { LabStep } from '@eco/lab';
import { useCallback, useEffect, useState } from 'react';
import { explain } from '../components/Draft.tsx';
import { Badge, Card } from '../components/ui.tsx';
import { saveFile } from '../platform.ts';
import { selfProject } from '../self.ts';
import { SELF_ID, SELF_REF, SELF_REPO, zoneOfPath, type LabExport, type LabRecord, type SelfSource } from '../self-project.ts';
import { Studio } from './CodeStudio.tsx';

const date = (iso: string) => (iso ? new Date(iso).toLocaleString('fr-CA', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const locked = (path: string) => zoneOfPath(path) !== 'builder';

/** Page « Améliorer Forge » : le code de Forge ouvert dans Forge (Forge Builder modifiable, Forge Core en lecture seule). */
export default function SelfForge() {
  const [source, setSource] = useState<SelfSource | null>();
  const [ws, setWs] = useState<CodeWorkspace>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();

  const open = useCallback(async () => {
    const s = await selfProject().source();
    setSource(s);
    if (s) setWs(await selfProject().workspace());
  }, []);

  useEffect(() => {
    open().catch((e: unknown) => setError(explain(e)));
  }, [open]);

  async function download() {
    setError(undefined);
    setBusy('Demande d’autorisation…');
    try {
      await selfProject().importSource((done, total) => setBusy(`Téléchargement et vérification : ${done} / ${total} fichiers`));
      await open();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Améliorer Forge</h1>
          <p className="lead">
            Le code de Forge, ouvert dans Forge. Vous pouvez modifier <strong>Forge Builder</strong> (pages, composants, éditeurs, studios, agents, modules,
            documentation). <strong>Forge Core</strong> (moteur, modules, sécurité, sauvegardes, versions) reste en lecture seule : Forge ne peut jamais le modifier.
          </p>
        </div>
      </header>

      <Card
        title="Code source"
        icon="⬇️"
        actions={
          <button className="btn btn-primary" onClick={() => void download()} disabled={!!busy || source === undefined}>
            {source ? 'Mettre à jour depuis GitHub' : 'Télécharger depuis GitHub'}
          </button>
        }
      >
        {source === undefined && !error && <p className="muted">Chargement…</p>}
        {source === null && (
          <p className="muted">
            Le code de Forge n’est pas encore sur cet appareil. Le téléchargement lit seulement le dépôt public <code>{SELF_REPO}</code> (branche {SELF_REF}),
            après votre accord « Télécharger depuis Internet ». Chaque fichier est vérifié par son empreinte Git.
          </p>
        )}
        {source && (
          <dl className="summary">
            <dt>Version</dt>
            <dd>
              <code>{source.commit.slice(0, 7)}</code> — {source.message} <span className="muted">({date(source.committedAt)})</span>
            </dd>
            <dt>Copié le</dt>
            <dd>{date(source.importedAt)}</dd>
            <dt>Fichiers</dt>
            <dd>
              {source.files} fichiers copiés
              {source.skipped.length > 0 && (
                <details>
                  <summary>{source.skipped.length} fichier(s) ignoré(s)</summary>
                  <ul>
                    {source.skipped.map((s) => (
                      <li key={s.path}>
                        <code>{s.path}</code> : {s.reason}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </dd>
          </dl>
        )}
        {busy && <p role="status">{busy}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <p className="row">
          <Badge tone="ok">✏️ Forge Builder : modifiable</Badge>
          <Badge tone="warn">🔒 Forge Core : lecture seule</Badge>
        </p>
      </Card>

      {ws && <LabCard ws={ws} />}

      {ws && (
        <Studio
          ws={ws}
          name="Forge"
          projectId={SELF_ID}
          readOnly={locked}
          canRun={false}
          notice={
            <p className="muted">
              Vous modifiez un <strong>brouillon</strong> du code de Forge : cette application ne change pas. Seuls les fichiers de Forge Builder sont
              modifiables ; une proposition qui toucherait Forge Core est refusée par le contrôle « Zones », puis par la garde du noyau sur GitHub.
            </p>
          }
          checksText={
            <p className="muted">
              Contrôles du projet « Forge » : zones (aucun fichier de Forge Core), aucun secret, syntaxe. Après « Proposer », Forge Lab éprouve la
              proposition ; les tests de Forge tournent sur GitHub (niveau 2).
            </p>
          }
          proposeAfter={
            <p className="muted">
              Proposition enregistrée : cette application n’a pas changé. Elle apparaît dans <strong>Forge Lab</strong>, plus haut : éprouvez-la, puis
              décidez.
            </p>
          }
        />
      )}
    </div>
  );
}

const ICON: Record<LabStep['status'], string> = { ok: '✅', warn: '⚠️', fail: '❌', waiting: '⏳' };

/** Forge Lab, niveau 1 : éprouver une proposition, voir le rapport, autoriser et exporter le .patch. */
function LabCard({ ws }: { ws: CodeWorkspace }) {
  const [items, setItems] = useState<{ change: StagedChange; record: LabRecord | null }[]>();
  const [busy, setBusy] = useState<string>();
  const [message, setMessage] = useState<string>();
  const [exported, setExported] = useState<LabExport & { id: string }>();

  const reload = useCallback(() => selfProject().lab.list().then(setItems), []);
  // Une proposition faite dans le Code Studio vide le brouillon : la liste se met à jour.
  useEffect(() => {
    void reload();
    return ws.subscribe(() => void reload());
  }, [ws, reload]);

  async function act(id: string, fn: () => Promise<void>) {
    setBusy(id);
    setMessage(undefined);
    try {
      await fn();
    } catch (e) {
      setMessage(explain(e));
    } finally {
      setBusy(undefined);
      await reload();
    }
  }

  const approve = (change: StagedChange) =>
    act(change.id, async () => {
      const out = await selfProject().lab.approve(change);
      setExported({ ...out, id: change.id });
      const saved = await saveFile(out.filename, out.text, 'text/x-diff');
      setMessage(saved ? `Fichier « ${out.filename} » enregistré.` : 'Enregistrement annulé : le patch reste affiché ci-dessous.');
    });

  return (
    <Card title="Forge Lab" icon="🧪">
      <p className="muted">
        Chaque proposition passe par six étapes : copie de travail, application, contrôles, fonctionnalités existantes, résultats, puis{' '}
        <strong>votre autorisation</strong>. Rien du code proposé n’est exécuté sur cet appareil, et rien n’est intégré ici : une amélioration autorisée
        devient un fichier <code>.patch</code> à transmettre à Claude Code, qui le vérifie et l’envoie sur GitHub, où vous décidez de la fusion.
      </p>
      {items === undefined && <p className="muted">Chargement…</p>}
      {items?.length === 0 && <p className="muted">Aucune proposition. Modifiez des fichiers de Forge Builder ci-dessous, puis « Proposer ».</p>}
      {message && <p className="notice" role="status">{message}</p>}
      {items?.map(({ change, record }) => (
        <section key={change.id} className="card" aria-label={`Proposition : ${change.title}`}>
          <h3>
            {change.title} {record?.status === 'approved' && <Badge tone="ok">Autorisée</Badge>}
          </h3>
          <p className="muted"><small>Préparée le {date(change.at)}</small></p>
          {record && (
            <ol className="issues" aria-label="Rapport de Forge Lab">
              {record.report.steps.map((s) => (
                <li key={s.n}>
                  <span aria-hidden>{ICON[s.status]}</span> <strong>{s.n}. {s.title}</strong> : {s.summary}
                  {s.details.length > 0 && (
                    <details>
                      <summary>Détails</summary>
                      <ul>
                        {s.details.map((d, i) => (
                          <li key={i}>{d}</li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              ))}
            </ol>
          )}
          {record?.sha256 && (
            <p className="muted"><small>Dernier patch autorisé le {date(record.approvedAt ?? '')} · empreinte <code>{record.sha256.slice(0, 16)}…</code></small></p>
          )}
          <div className="row">
            <button className="btn" disabled={!!busy} onClick={() => void act(change.id, async () => void (await selfProject().lab.trial(change)))}>
              {record ? 'Éprouver à nouveau' : 'Éprouver dans Forge Lab'}
            </button>
            {record?.report.ready && (
              <button className="btn btn-primary" disabled={!!busy} onClick={() => void approve(change)}>
                Autoriser et exporter le .patch
              </button>
            )}
            <button className="btn" disabled={!!busy} onClick={() => void act(change.id, () => selfProject().lab.discard(change))}>
              Abandonner
            </button>
          </div>
          {exported?.id === change.id && (
            <details>
              <summary>Voir le patch (empreinte {exported.sha256.slice(0, 16)}…)</summary>
              <pre className="code" aria-label="Contenu du patch">{exported.text}</pre>
            </details>
          )}
        </section>
      ))}
    </Card>
  );
}
