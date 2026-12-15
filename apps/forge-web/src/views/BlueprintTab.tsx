import { toBlueprintV1, type Project } from '@eco/forge';
import { validateBlueprint, type Issue } from '@eco/blueprint';
import { bumpVersion, GateRefusedError, gt, namespaced } from '@eco/core';
import {
  BLUEPRINT_FILE,
  blueprintChecks,
  compact,
  ConflictError,
  Evolution,
  MemoryRepository,
  type CommitInfo,
  type StagedChange,
  type VerificationReport,
} from '@eco/evolution';
import { useEffect, useMemo, useState } from 'react';
import { Badge, Card } from '../components/ui.tsx';
import { KIND_LABELS, localUserGate } from '../control.ts';
import { download } from '../forge.ts';
import { appStorage } from '../platform.ts';

const AUTHOR = 'humain:local';
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

/** Un dépôt de versions par projet, conservé dans le navigateur (chargé à la demande). */
const evolutions = new Map<string, Promise<Evolution>>();
function evolutionFor(project: Project): Promise<Evolution> {
  let evo = evolutions.get(project.id);
  if (!evo) {
    evo = (async () => {
      const e = new Evolution({
        repo: new MemoryRepository(namespaced(appStorage(), `eco:forge:evolution:${project.id}`)),
        gate: localUserGate,
        target: project.id,
        label: `Blueprint de « ${project.name} »`,
        checks: blueprintChecks(),
      });
      await e.init({ [BLUEPRINT_FILE]: json(toBlueprintV1(project)) }, AUTHOR);
      return e;
    })();
    evolutions.set(project.id, evo);
    evo.catch(() => evolutions.delete(project.id));
  }
  return evo;
}

/** Ce qui compte pour comparer deux Blueprints : tout sauf la version et la provenance. */
function essence(text: string): string {
  try {
    const { version: _v, provenance: _p, ...rest } = JSON.parse(text) as Record<string, unknown>;
    return JSON.stringify(rest);
  } catch {
    return text;
  }
}

interface State {
  evo: Evolution;
  stable: string;
  staged: { change: StagedChange; report: VerificationReport }[];
  history: CommitInfo[];
}

function explain(e: unknown): string {
  if (e instanceof GateRefusedError) return 'Refusé : rien n’a été modifié.';
  if (e instanceof ConflictError) return 'La version stable a changé entre-temps : abandonnez cette proposition et préparez-en une nouvelle.';
  return e instanceof Error ? e.message : String(e);
}

/**
 * Onglet Blueprint : le plan du projet au format universel, validé et versionné.
 * Toute modification suit le même chemin : préparer → vérifier → intégrer (avec approbation si nécessaire).
 * Chargé à la demande.
 */
export default function BlueprintTab({ project }: { project: Project }) {
  const [state, setState] = useState<State>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [rev, setRev] = useState(0);
  const [draft, setDraft] = useState<string>();
  const [title, setTitle] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      const evo = await evolutionFor(project);
      const [{ tree }, staged, history] = await Promise.all([evo.current(), evo.staged(), evo.history(20)]);
      const reports = await Promise.all(staged.map(async (change) => ({ change, report: await evo.verify(change) })));
      if (alive) setState({ evo, stable: tree[BLUEPRINT_FILE] ?? '', staged: reports, history });
    })().catch((e: unknown) => alive && setError(explain(e)));
    return () => {
      alive = false;
    };
  }, [project, rev]);

  const stable = state?.stable ?? '';
  const report = useMemo(() => {
    try {
      return validateBlueprint(JSON.parse(stable));
    } catch {
      return null;
    }
  }, [stable]);
  const fromProject = useMemo(() => json(toBlueprintV1(project)), [project]);
  const drift = state ? essence(fromProject) !== essence(stable) : false;

  async function act(fn: (evo: Evolution) => Promise<unknown>) {
    if (!state) return;
    setBusy(true);
    setError(undefined);
    try {
      await fn(state.evo);
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
      setRev((r) => r + 1);
    }
  }

  function proposeFromProject() {
    const next = JSON.parse(fromProject) as { version: string };
    const current = (JSON.parse(stable) as { version?: string }).version ?? '0.0.0';
    if (!gt(next.version, current)) next.version = bumpVersion(current, 'patch');
    setDraft(json(next));
    setTitle('Mise à jour depuis le projet');
  }

  if (!state) return <p className="empty">{error ?? 'Chargement du Blueprint…'}</p>;

  return (
    <>
      <Card
        title="Blueprint v1"
        icon="🧬"
        actions={!report ? <Badge tone="danger">Illisible</Badge> : report.ok ? <Badge tone="ok">Valide</Badge> : <Badge tone="danger">{report.errors.length} erreur(s)</Badge>}
      >
        <p className="muted">
          La carte d’identité et le plan de « {project.name} », dans un format universel lisible par vous, par Forge et par une IA.
          Il ne contient aucun secret. Chaque modification est préparée à part, vérifiée, puis intégrée : la version stable ne change jamais en douce.
        </p>
        {report && <IssueList title="Erreurs" issues={report.errors} tone="alert-danger" />}
        {report && <IssueList title="Conseils" issues={report.warnings} tone="alert-info" />}
        {drift && (
          <div className="alert alert-info">
            <p>Le projet a changé depuis la dernière version du Blueprint.</p>
          </div>
        )}
        <div className="row">
          <button className="btn btn-primary" onClick={() => download(BLUEPRINT_FILE, stable)}>Télécharger {BLUEPRINT_FILE}</button>
          {drift && <button className="btn" onClick={proposeFromProject}>Préparer la mise à jour depuis le projet</button>}
          {draft === undefined && <button className="btn" onClick={() => setDraft(stable)}>Modifier le Blueprint</button>}
        </div>
      </Card>

      {error && (
        <div className="alert alert-danger" role="alert">
          <p>{error}</p>
        </div>
      )}

      {draft !== undefined && (
        <Card title="Préparer une modification" icon="✍️">
          <p className="muted">La version stable n’est pas touchée : votre modification est préparée à part, puis vérifiée.</p>
          <label className="field">
            <span>Titre de la modification</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Ex. : ajout du double saut" />
          </label>
          <label className="field">
            <span>Blueprint proposé</span>
            <textarea className="code" value={draft} onChange={(e) => setDraft(e.target.value)} rows={16} spellCheck={false} />
          </label>
          <div className="row">
            <button
              className="btn btn-primary"
              disabled={busy || !title.trim() || draft === stable}
              onClick={() =>
                void act(async (evo) => {
                  await evo.prepare({ title: title.trim(), author: AUTHOR, changes: { [BLUEPRINT_FILE]: draft } });
                  setDraft(undefined);
                  setTitle('');
                })
              }
            >
              Préparer la modification
            </button>
            <button className="btn" disabled={busy} onClick={() => setDraft(undefined)}>Annuler</button>
          </div>
        </Card>
      )}

      {state.staged.map(({ change, report: r }) => (
        <Card
          key={change.id}
          title={`Proposition : ${change.title}`}
          icon="🧪"
          actions={r.ok ? <Badge tone="ok">Vérifiée</Badge> : <Badge tone="danger">Bloquée</Badge>}
        >
          <ul className="issues" aria-label="Contrôles">
            {r.checks.map((c) => (
              <li key={c.name}>
                {c.ok ? '✅' : '❌'} <strong>{c.name}</strong>
                {c.issues.length > 0 && (
                  <ul>
                    {c.issues.map((i) => (
                      <li key={i.message}>{i.level === 'error' ? 'Erreur' : 'Conseil'} : {i.message}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          <p className="muted small">
            Permissions nécessaires : {r.kinds.map((k) => `${KIND_LABELS[k]?.icon ?? ''} ${KIND_LABELS[k]?.label ?? k}`).join(' · ')}
          </p>
          {r.diff.files.map((f) => (
            <details key={f.path} open>
              <summary>
                <code>{f.path}</code> <span className="diff-add">+{f.added}</span> <span className="diff-del">−{f.removed}</span>
              </summary>
              <pre className="code diff" aria-label={`Différences dans ${f.path}`}>
                {compact(f.lines).map((l, i) =>
                  l === null ? (
                    <span key={i} className="diff-gap">⋯{'\n'}</span>
                  ) : (
                    <span key={i} className={l.op === '+' ? 'diff-add' : l.op === '-' ? 'diff-del' : undefined}>{`${l.op} ${l.text}\n`}</span>
                  ),
                )}
              </pre>
            </details>
          ))}
          <div className="row">
            <button className="btn btn-primary" disabled={busy || !r.ok} onClick={() => void act((evo) => evo.integrate(change))}>Intégrer</button>
            <button className="btn" disabled={busy} onClick={() => void act((evo) => evo.discard(change))}>Abandonner</button>
          </div>
        </Card>
      ))}

      <Card title="Historique" icon="🕰️">
        <ol className="list" aria-label="Historique du Blueprint">
          {state.history.map((c, i) => (
            <li key={c.id}>
              <span>{i === 0 ? '⭐' : '•'}</span>
              <span>
                <strong>{c.message}</strong>
                <small>{new Date(c.at).toLocaleString('fr-FR')} · {c.author}{i === 0 ? ' · version stable' : ''}</small>
              </span>
              {i > 0 && (
                <button className="btn btn-small" disabled={busy} onClick={() => void act((evo) => evo.rollback(AUTHOR, c.id))}>
                  Revenir à cette version
                </button>
              )}
            </li>
          ))}
        </ol>
        <p className="muted small">Revenir en arrière crée une nouvelle version et demande votre approbation : rien n’est effacé.</p>
      </Card>

      <Card title="Contenu" icon="📄">
        <pre className="code" aria-label="Contenu du Blueprint">{stable}</pre>
      </Card>
    </>
  );
}

function IssueList({ title, issues, tone }: { title: string; issues: Issue[]; tone: string }) {
  if (!issues.length) return null;
  return (
    <div className={`alert ${tone}`}>
      <p><strong>{title}</strong></p>
      <ul className="issues">
        {issues.map((i) => (
          <li key={`${i.code}@${i.path}`}><code>{i.path}</code> : {i.message}</li>
        ))}
      </ul>
    </div>
  );
}
