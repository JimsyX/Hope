import { toBlueprintV1, type Project } from '@eco/forge';
import { validateBlueprint, type Issue } from '@eco/blueprint';
import { useMemo } from 'react';
import { Badge, Card } from '../components/ui.tsx';
import { download } from '../forge.ts';

/** Onglet Blueprint : le plan du projet au format universel, validé. Chargé à la demande. */
export default function BlueprintTab({ project }: { project: Project }) {
  const v1 = useMemo(() => toBlueprintV1(project), [project]);
  const json = useMemo(() => JSON.stringify(v1, null, 2), [v1]);
  const report = useMemo(() => validateBlueprint(JSON.parse(json)), [json]);

  return (
    <>
      <Card
        title="Blueprint v1"
        icon="🧬"
        actions={report.ok ? <Badge tone="ok">Valide</Badge> : <Badge tone="danger">{report.errors.length} erreur(s)</Badge>}
      >
        <p className="muted">
          La carte d’identité et le plan de « {project.name} », dans un format universel lisible par vous, par Forge et par une IA.
          Il ne contient aucun secret. Les réponses au questionnaire y sont conservées sans perte.
        </p>
        <IssueList title="Erreurs" issues={report.errors} tone="alert-danger" />
        <IssueList title="Conseils" issues={report.warnings} tone="alert-info" />
        <div className="row">
          <button className="btn btn-primary" onClick={() => download('forge.blueprint.json', `${json}\n`)}>Télécharger forge.blueprint.json</button>
        </div>
      </Card>
      <Card title="Contenu" icon="📄">
        <pre className="code" aria-label="Contenu du Blueprint">{json}</pre>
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
