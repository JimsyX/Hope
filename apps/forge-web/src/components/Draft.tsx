import type { CodeWorkspace } from '@eco/code-studio';
import type { StagedChange, VerificationReport } from '@eco/evolution';
import type { Project } from '@eco/forge';
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { HUMAN_AUTHOR, workspaceFor } from '../evolution.ts';
import { href } from '../router.ts';
import { Badge, Card } from './ui.tsx';

export const explain = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * Le brouillon du projet, partagé par le Code Studio et le Visual Studio. À chaque ouverture,
 * la version stable est relue (une proposition a pu être intégrée entre-temps).
 */
export function useOpenWorkspace(project: Project): { ws?: CodeWorkspace; error?: string } {
  const [state, setState] = useState<{ ws?: CodeWorkspace; error?: string }>({});
  useEffect(() => {
    let alive = true;
    void workspaceFor(project).then(
      async (w) => {
        await w.refresh();
        if (alive) setState({ ws: w });
      },
      (e: unknown) => alive && setState({ error: explain(e) }),
    );
    return () => {
      alive = false;
    };
  }, [project]);
  return state;
}

/** Contenu du brouillon, redessiné à chaque changement (d'où qu'il vienne). */
export function useDraftTree(ws: CodeWorkspace): Record<string, string> {
  const version = useSyncExternalStore(
    (cb) => ws.subscribe(cb),
    () => ws.version,
  );
  return useMemo(() => ws.tree(), [ws, version]);
}

/** « Proposer » : le brouillon devient une proposition dans Evolution ; la version stable ne change pas. */
export function ProposeCard({ ws, project, after, defaultTitle, warning, onProposed }: {
  ws: CodeWorkspace;
  /** Projet de l'utilisateur : après une proposition, lien vers son onglet Blueprint. */
  project?: Project;
  /** Sinon, ce qui est affiché après une proposition. */
  after?: ReactNode;
  defaultTitle: string;
  /** Raison de ne pas proposer tout de suite (affichée, sans bloquer). */
  warning?: string;
  onProposed?: () => void;
}) {
  const tree = useDraftTree(ws);
  const changes = useMemo(() => ws.changes(), [ws, tree]);
  const conflicts = useMemo(() => ws.conflicts(), [ws, tree]);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [proposed, setProposed] = useState<{ change: StagedChange; report: VerificationReport }>();

  return (
    <Card title="Proposer" icon="📤">
      <form className="ask" onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError(undefined);
        ws.propose(title || defaultTitle, HUMAN_AUTHOR).then(
          (p) => {
            setProposed(p);
            setTitle('');
            onProposed?.();
          },
          (err: unknown) => setError(explain(err)),
        ).finally(() => setBusy(false));
      }}>
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titre de la proposition" aria-label="Titre de la proposition" maxLength={120} />
        <button className="btn btn-primary" disabled={busy || !changes.files.length || conflicts.length > 0}>Proposer</button>
      </form>
      <p className="muted">{changes.files.length ? `${changes.files.length} fichier(s) modifié(s) dans le brouillon (onglets Code et Visuel).` : 'Le brouillon est identique à la version stable.'}</p>
      {warning && <p className="error">{warning}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {proposed && (
        <div className="notice" role="status">
          <p><Badge tone={proposed.report.ok ? 'ok' : 'danger'}>{proposed.report.ok ? 'Vérifiée' : 'À corriger'}</Badge> Proposition préparée : <strong>{proposed.change.title}</strong> ({proposed.report.diff.files.length} fichier(s))</p>
          {project ? (
            <p className="muted">La version stable n’a pas changé. <a href={href({ name: 'projet', id: project.id, tab: 'blueprint' })}>Ouvrez l’onglet Blueprint</a> pour l’intégrer ou l’abandonner.</p>
          ) : (
            after
          )}
        </div>
      )}
    </Card>
  );
}
