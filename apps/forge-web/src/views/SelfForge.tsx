import type { CodeWorkspace } from '@eco/code-studio';
import { useCallback, useEffect, useState } from 'react';
import { explain } from '../components/Draft.tsx';
import { Badge, Card } from '../components/ui.tsx';
import { selfProject } from '../self.ts';
import { SELF_ID, SELF_REF, SELF_REPO, zoneOfPath, type SelfSource } from '../self-project.ts';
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
              Contrôles du projet « Forge » : zones (aucun fichier de Forge Core), aucun secret, syntaxe. Les tests de Forge seront exécutés par Forge Lab
              (étape 12c).
            </p>
          }
          proposeAfter={
            <p className="muted">
              Proposition enregistrée : cette application n’a pas changé. Forge Lab (étape 12c) l’éprouvera et vous présentera les résultats avant toute
              intégration.
            </p>
          }
        />
      )}
    </div>
  );
}
