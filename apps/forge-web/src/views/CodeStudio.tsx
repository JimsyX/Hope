import { fileContext, languageFor, type CodeWorkspace, type FileStatus } from '@eco/code-studio';
import { BLUEPRINT_FILE, type StagedChange, type VerificationReport } from '@eco/evolution';
import type { Project } from '@eco/forge';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { DiffView } from '../components/Diff.tsx';
import { Badge, Card } from '../components/ui.tsx';
import { loadEngine, preferredEngine, type EditorDiagnostic, type EditorInstance, type EngineId } from '../editor/types.ts';
import { HUMAN_AUTHOR, workspaceFor } from '../evolution.ts';
import { href } from '../router.ts';

const STATUS: Record<FileStatus, [string, string, 'ok' | 'warn' | 'danger' | 'info']> = {
  added: ['A', 'ajouté', 'ok'],
  modified: ['M', 'modifié', 'info'],
  removed: ['S', 'supprimé', 'danger'],
  conflict: ['!', 'conflit', 'warn'],
};
type Panel = 'changes' | 'check' | 'search' | 'blueprint';
const explain = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Code Studio (chargé à la demande) : éditer le brouillon d'un projet, comparer, vérifier, proposer. */
export default function CodeStudio({ project }: { project: Project }) {
  const [ws, setWs] = useState<CodeWorkspace>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let alive = true;
    // À chaque ouverture : relire la version stable (une proposition a pu être intégrée entre-temps).
    void workspaceFor(project).then(
      async (w) => {
        await w.refresh();
        if (alive) setWs(w);
      },
      (e: unknown) => alive && setError(explain(e)),
    );
    return () => {
      alive = false;
    };
  }, [project]);
  if (!ws) return <p className="empty">{error ?? 'Ouverture du Code Studio…'}</p>;
  return <Studio ws={ws} project={project} />;
}

function Studio({ ws, project }: { ws: CodeWorkspace; project: Project }) {
  const version = useSyncExternalStore(
    (cb) => ws.subscribe(cb),
    () => ws.version,
  );
  const rev = useMemo(() => ws.tree(), [ws, version]);
  const files = useMemo(() => Object.keys(rev).sort(), [rev]);
  const removed = useMemo(() => ws.changes().files.filter((f) => f.status === 'removed').map((f) => f.path), [ws, rev]);
  const [path, setPath] = useState<string>(() => (BLUEPRINT_FILE in ws.tree() ? BLUEPRINT_FILE : (ws.files()[0] ?? '')));
  const [engineId, setEngineId] = useState<EngineId>(preferredEngine);
  const [engineReady, setEngineReady] = useState(false);
  const [diagnostics, setDiagnostics] = useState<Record<string, EditorDiagnostic[]>>({});
  const [panel, setPanel] = useState<Panel>('changes');
  const [newPath, setNewPath] = useState('');
  const [renaming, setRenaming] = useState<string>();
  const [query, setQuery] = useState('');
  const [report, setReport] = useState<VerificationReport>();
  const [title, setTitle] = useState('');
  const [proposed, setProposed] = useState<{ change: StagedChange; report: VerificationReport }>();
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorInstance | null>(null);
  const opened = useRef<string | null>(null);

  // L'éditeur (Monaco ou CodeMirror) est chargé à la demande.
  useEffect(() => {
    let alive = true;
    setEngineReady(false);
    void loadEngine(engineId).then((engine) => {
      if (!alive || !host.current) return;
      editor.current = engine.create(host.current, {
        onChange: (p, value) => {
          setReport(undefined);
          ws.write(p, value).catch((e: unknown) => setMessage(explain(e)));
        },
        onDiagnostics: (p, list) => setDiagnostics((d) => ({ ...d, [p]: list })),
      });
      opened.current = null;
      setEngineReady(true);
    }).catch((e: unknown) => {
      if (!alive) return;
      // Repli : l'éditeur léger fonctionne partout.
      setMessage(`L’éditeur ${engineId === 'monaco' ? 'Monaco' : 'CodeMirror'} n’a pas pu démarrer (${explain(e)}).${engineId === 'monaco' ? ' CodeMirror prend le relais.' : ''}`);
      if (engineId === 'monaco') setEngineId('codemirror');
    });
    return () => {
      alive = false;
      editor.current?.dispose();
      editor.current = null;
    };
  }, [ws, engineId]);

  // Fichier affiché ; le contenu suit le brouillon s'il change ailleurs (annulation, conflit…).
  useEffect(() => {
    const ed = editor.current;
    if (!ed || !engineReady) return;
    const content = rev[path];
    if (content === undefined) {
      if (opened.current) ed.close(opened.current);
      opened.current = null;
      return;
    }
    if (opened.current !== path) {
      ed.open(path, content, languageFor(path));
      opened.current = path;
    } else ed.sync(path, content);
  }, [path, rev, engineReady]);

  async function act(fn: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setMessage(undefined);
    try {
      await fn();
      if (done) setMessage(done);
    } catch (e) {
      setMessage(explain(e));
    } finally {
      setBusy(false);
    }
  }

  const changes = useMemo(() => ws.changes(), [ws, rev]);
  const conflicts = useMemo(() => ws.conflicts(), [ws, rev]);
  const hits = useMemo(() => (query.trim().length >= 2 ? ws.search(query) : []), [ws, rev, query]);
  const context = useMemo(() => fileContext(rev[BLUEPRINT_FILE], path), [rev, path]);
  const syntaxErrors = Object.entries(diagnostics).filter(([p]) => p in rev).flatMap(([p, list]) => list.filter((d) => d.severity === 'error').map((d) => ({ path: p, ...d })));
  const status = (p: string) => ws.status(p);
  const current = rev[path];

  return (
    <>
      <Card
        title="Code Studio"
        icon="💻"
        actions={
          <label className="inline-field">
            <span className="muted">Éditeur</span>
            <select aria-label="Éditeur" value={engineId} onChange={(e) => setEngineId(e.target.value as EngineId)}>
              <option value="monaco">Monaco</option>
              <option value="codemirror">CodeMirror (tactile)</option>
            </select>
          </label>
        }
      >
        <p className="muted">
          Vous modifiez un <strong>brouillon</strong> : la version stable de « {project.name} » ne change pas. Comparez, vérifiez, puis proposez ;
          la proposition s’intègre (ou non) depuis l’onglet Blueprint, avec votre approbation si nécessaire. Le brouillon est conservé si vous fermez Forge.
        </p>
        {conflicts.length > 0 && (
          <div className="alert alert-danger" role="alert">
            <strong>La version stable a changé pendant votre travail.</strong> Pour chaque fichier, choisissez la version à garder :
            <ul>
              {conflicts.map((c) => (
                <li key={c}>
                  <code>{c}</code>{' '}
                  <button className="btn btn-small" onClick={() => void act(() => ws.keepMine(c))}>Garder ma version</button>{' '}
                  <button className="btn btn-small" onClick={() => void act(() => ws.revert(c))}>Prendre la version stable</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="studio">
          <aside className="studio-files" aria-label="Fichiers du projet">
            <form className="studio-new" onSubmit={(e) => { e.preventDefault(); void act(async () => { const p = await ws.create(newPath); setPath(p); setNewPath(''); }); }}>
              <input value={newPath} onChange={(e) => setNewPath(e.target.value)} placeholder="src/jeu.ts" aria-label="Nouveau fichier" maxLength={200} />
              <button className="btn btn-small" disabled={!newPath.trim() || busy}>Créer</button>
            </form>
            <ul className="file-list">
              {files.map((f) => {
                const s = status(f);
                const depth = f.split('/').length - 1;
                return (
                  <li key={f}>
                    <button className={f === path ? 'active' : undefined} style={{ paddingLeft: `${0.5 + depth * 0.8}rem` }} onClick={() => setPath(f)} title={f}>
                      {f.split('/').pop()}
                      {depth > 0 && <span className="muted"> · {f.split('/').slice(0, -1).join('/')}</span>}
                      {s && <span className={`file-status status-${STATUS[s][2]}`} title={STATUS[s][1]}>{STATUS[s][0]}</span>}
                    </button>
                  </li>
                );
              })}
              {removed.map((f) => (
                <li key={f}>
                  <button className="removed" onClick={() => void act(() => ws.revert(f))} title="Annuler la suppression">
                    {f} <span className="file-status status-danger">S</span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
          <section className="studio-main">
            <div className="studio-bar">
              {current !== undefined ? (
                renaming !== undefined ? (
                  <form className="studio-new" onSubmit={(e) => { e.preventDefault(); void act(async () => { const p = await ws.rename(path, renaming); setPath(p); setRenaming(undefined); }); }}>
                    <input value={renaming} onChange={(e) => setRenaming(e.target.value)} aria-label="Nouveau nom" autoFocus />
                    <button className="btn btn-small">Renommer</button>
                    <button type="button" className="btn btn-small" onClick={() => setRenaming(undefined)}>Annuler</button>
                  </form>
                ) : (
                  <>
                    <code>{path}</code> <Badge>{languageFor(path)}</Badge>
                    {context.components.map((c) => <Badge key={c.id} tone="accent">🧩 {c.name}</Badge>)}
                    {context.suites.length > 0 && <Badge tone="info">✅ fichier de test</Badge>}
                    <span className="spacer" />
                    {status(path) && <button className="btn btn-small" onClick={() => void act(() => ws.revert(path))}>Annuler mes changements</button>}
                    {path !== BLUEPRINT_FILE && <button className="btn btn-small" onClick={() => setRenaming(path)}>Renommer</button>}
                    {path !== BLUEPRINT_FILE && <button className="btn btn-small" onClick={() => void act(() => ws.remove(path))}>Supprimer</button>}
                  </>
                )
              ) : (
                <span className="muted">Choisissez ou créez un fichier.</span>
              )}
            </div>
            <div ref={host} className="studio-editor" data-engine={engineId} />
            {!engineReady && <p className="muted">Chargement de l’éditeur…</p>}
            {message && <p className="muted" role="status">{message}</p>}
          </section>
        </div>
      </Card>

      <Card>
        <nav className="tabs" aria-label="Outils du Code Studio">
          {([
            ['changes', `Modifications (${changes.files.length})`],
            ['check', 'Vérifier'],
            ['search', 'Rechercher'],
            ['blueprint', 'Blueprint et tests'],
          ] as [Panel, string][]).map(([id, label]) => (
            <a key={id} href="#" className={panel === id ? 'active' : undefined} aria-current={panel === id ? 'page' : undefined} onClick={(e) => { e.preventDefault(); setPanel(id); }}>{label}</a>
          ))}
        </nav>

        {panel === 'changes' && (changes.files.length ? (
          <>
            <DiffView files={changes.files} open={changes.files.length <= 3} />
            <div className="row"><button className="btn" disabled={busy} onClick={() => void act(() => ws.discardAll(), 'Brouillon vidé : vous êtes revenu à la version stable.')}>Tout annuler</button></div>
          </>
        ) : <p className="muted">Aucun changement par rapport à la version stable.</p>)}

        {panel === 'check' && (
          <>
            <p className="muted">
              Mêmes contrôles qu’avant une intégration : Blueprint valide, version, aucun secret, fichiers JSON lisibles, cohérence Blueprint ↔ fichiers.
              L’éditeur signale aussi les erreurs de syntaxe. L’<strong>exécution</strong> des tests arrivera avec l’environnement isolé (phase 9) : rien n’est exécuté ici.
            </p>
            <button className="btn" disabled={busy} onClick={() => void act(async () => setReport(await ws.check(HUMAN_AUTHOR)))}>Vérifier le brouillon</button>
            {syntaxErrors.length > 0 && (
              <ul className="issues" aria-label="Erreurs de syntaxe">
                {syntaxErrors.map((d, i) => (
                  <li key={i}>❌ <a href="#" onClick={(e) => { e.preventDefault(); setPath(d.path); setTimeout(() => editor.current?.reveal(d.line, d.column), 50); }}>{d.path}:{d.line}</a> {d.message}</li>
                ))}
              </ul>
            )}
            {report && (
              <ul className="issues" aria-label="Contrôles du brouillon">
                <li><Badge tone={report.ok ? 'ok' : 'danger'}>{report.ok ? 'Prêt à proposer' : 'À corriger'}</Badge></li>
                {report.checks.map((c) => (
                  <li key={c.name}>
                    {c.ok ? '✅' : '❌'} <strong>{c.name}</strong>
                    {c.issues.length > 0 && <ul>{c.issues.map((i) => <li key={i.message}>{i.level === 'error' ? 'Erreur' : 'Conseil'} : {i.message}</li>)}</ul>}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}

        {panel === 'search' && (
          <>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher dans tous les fichiers…" aria-label="Rechercher dans le code" />
            <ul className="issues" aria-label="Résultats de recherche">
              {hits.map((h) => (
                <li key={`${h.path}:${h.line}`}>
                  <a href="#" onClick={(e) => { e.preventDefault(); setPath(h.path); setTimeout(() => editor.current?.reveal(h.line, h.column), 50); }}>{h.path}:{h.line}</a> <code>{h.text}</code>
                </li>
              ))}
              {query.trim().length >= 2 && !hits.length && <li className="muted">Aucun résultat.</li>}
            </ul>
          </>
        )}

        {panel === 'blueprint' && (
          <div aria-label="Lien avec le Blueprint">
            <p><strong>{path}</strong></p>
            <p>Composant : {context.components.length ? context.components.map((c) => `${c.name} (${c.id})`).join(', ') : <span className="muted">aucun — déclarez-le dans le Blueprint (architecture.components[].paths) pour relier ce fichier au plan.</span>}</p>
            <p>Tests : {context.suites.length ? context.suites.map((s) => `${s.id} (${s.kind})`).join(', ') : <span className="muted">ce fichier ne fait partie d’aucune suite de tests.</span>}</p>
            {context.features.length > 0 && <p>Fonctionnalités couvertes : {context.features.map((f) => f.name).join(', ')}</p>}
          </div>
        )}
      </Card>

      <Card title="Proposer" icon="📤">
        <form className="ask" onSubmit={(e) => {
          e.preventDefault();
          void act(async () => {
            setProposed(await ws.propose(title || 'Modification depuis le Code Studio', HUMAN_AUTHOR));
            setTitle('');
            setReport(undefined);
          });
        }}>
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Titre de la proposition" aria-label="Titre de la proposition" maxLength={120} />
          <button className="btn btn-primary" disabled={busy || !changes.files.length || conflicts.length > 0}>Proposer</button>
        </form>
        {syntaxErrors.length > 0 && <p className="error">L’éditeur signale {syntaxErrors.length} erreur(s) de syntaxe : corrigez-les avant de proposer.</p>}
        {proposed && (
          <div className="notice" role="status">
            <p><Badge tone={proposed.report.ok ? 'ok' : 'danger'}>{proposed.report.ok ? 'Vérifiée' : 'À corriger'}</Badge> Proposition préparée : <strong>{proposed.change.title}</strong> ({proposed.report.diff.files.length} fichier(s))</p>
            <p className="muted">La version stable n’a pas changé. <a href={href({ name: 'projet', id: project.id, tab: 'blueprint' })}>Ouvrez l’onglet Blueprint</a> pour l’intégrer ou l’abandonner.</p>
          </div>
        )}
      </Card>
    </>
  );
}
