import { FORGE_MODULES, type Project, type VersionsAPI } from '@eco/forge';
import { useMemo, useState } from 'react';
import { Badge, Card, Empty } from '../../components/ui.tsx';
import { download, forge } from '../../forge.ts';
import { slug } from './inputs.ts';

/** Espace « Publier », l'essentiel : où publier, télécharger l'archive, enregistrer une version. */
export function PublishSpace({ project, readme }: { project: Project; readme: string }) {
  const network = forge.network();
  const plan = useMemo(() => network.publishPlan(project.blueprint), [network, project.blueprint]);
  const [note, setNote] = useState('');
  const [state, setState] = useState<{ ok?: string; error?: string }>({});

  const save = async () => {
    setState({});
    try {
      const versions = forge.kernel.registry.api<VersionsAPI>(FORGE_MODULES.versions);
      const next = await forge.core().projects.update(project.id, { content: { ...project.content, lastNote: note } }, { bump: versions.suggestBump(['contenu']), note: note || 'Contenu' });
      setNote('');
      setState({ ok: `Version ${next.version} enregistrée.` });
    } catch (e) {
      setState({ error: (e as Error).message });
    }
  };

  return (
    <div className="grid-2">
      <Card title="Où publier" icon="🚀">
        {plan.length ? (
          <ul className="list">
            {plan.map((p) => (
              <li key={p.target.id}>
                <span aria-hidden>{p.target.icon}</span>
                <span>
                  <strong>{p.target.name}</strong> {p.target.external && <Badge tone="warn">compte tiers</Badge>}
                  <small>{p.steps.length} étape{p.steps.length > 1 ? 's' : ''} : {p.steps[0]}{p.steps.length > 1 ? '…' : ''}</small>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Ce projet reste pour toi : aucune publication prévue.</Empty>
        )}
      </Card>
      <div className="stack">
        <Card title="Enregistrer une version" icon="🏷️">
          <p className="muted">Une sauvegarde de l’état actuel : tu pourras toujours y revenir.</p>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Qu’est-ce qui a changé ?" maxLength={200} aria-label="Ce qui a changé" />
          <div className="row">
            <button className="btn btn-primary" onClick={save}>Enregistrer la version</button>
          </div>
          {state.ok && <p className="ok" role="status">{state.ok}</p>}
          {state.error && <p className="error">{state.error}</p>}
        </Card>
        <Card title="Archive portable" icon="📦">
          <p className="muted">Tout le projet dans un seul fichier, sans service externe.</p>
          <button className="btn" onClick={() => download(`${slug(project.name)}-v${project.version}.forge.json`, network.bundle(forge.builder().scaffold(project, readme)))}>⬇ Télécharger l’archive</button>
        </Card>
      </div>
    </div>
  );
}
