import { Badge, Empty } from '../components/ui.tsx';
import { forge, useAsync, useForgeTick } from '../forge.ts';
import { href } from '../router.ts';

export default function Projects() {
  const tick = useForgeTick();
  const core = forge.core();
  const { data: projects, loading } = useAsync(() => core.projects.list(), [tick]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Projets</h1>
          <p className="lead">Chaque projet est versionné : vous pouvez toujours revenir en arrière.</p>
        </div>
        <a className="btn btn-primary" href="#/nouveau">✨ Nouveau projet</a>
      </header>
      {loading && !projects && <Empty>Chargement…</Empty>}
      {projects && !projects.length && <Empty>Aucun projet pour l’instant. Commencez par le questionnaire : Forge choisira les outils pour vous.</Empty>}
      <div className="projects">
        {projects?.map((p) => {
          const type = core.catalogs.projectTypes.get(p.blueprint.projectType);
          return (
            <a key={p.id} className="project" href={href({ name: 'projet', id: p.id })}>
              <span className="project-icon" aria-hidden>{type?.icon}</span>
              <span>
                <strong>{p.name}</strong>
                <small>{type?.name} · {p.blueprint.tools.length} outils · modifié le {new Date(p.updatedAt).toLocaleDateString('fr-FR')}</small>
              </span>
              <Badge tone="accent">v{p.version}</Badge>
            </a>
          );
        })}
      </div>
    </div>
  );
}
