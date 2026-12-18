import type { Project } from '@eco/forge';
import { useMemo } from 'react';
import { Badge, Card, Empty } from '../../components/ui.tsx';
import { forge } from '../../forge.ts';
import { projectInputs } from './inputs.ts';
import { checkId, setDone, useDone } from './progress.ts';

/** Espace « Tester », l'essentiel : une liste de vérification mémorisée et la sécurité en mots simples. */
export function TestSpace({ project }: { project: Project }) {
  const done = useDone(project.id);
  const { groups } = useMemo(() => projectInputs(project), [project]);
  const findings = useMemo(() => forge.security().audit(project), [project]);
  const total = groups.reduce((n, g) => n + g.checks.length, 0);
  const ticked = groups.reduce((n, g) => n + g.checks.filter((c) => done.has(checkId(g.name, c))).length, 0);

  return (
    <div className="stack">
      <p className="muted" aria-live="polite">{ticked} vérification{ticked > 1 ? 's' : ''} sur {total} · cochées sur cet appareil</p>
      <div className="grid-2">
        {groups.map((g) => (
          <Card key={g.name} title={g.name}>
            <ul className="checklist">
              {g.checks.map((c) => {
                const id = checkId(g.name, c);
                return (
                  <li key={id} className={done.has(id) ? 'is-done' : undefined}>
                    <label><input type="checkbox" checked={done.has(id)} onChange={(e) => setDone(project.id, id, e.target.checked)} /> <span>{c}</span></label>
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
        <Card title="Sécurité" icon="🛡️">
          {findings.length ? (
            <ul className="list">
              {findings.map((f) => (
                <li key={f.title}>
                  <Badge tone={f.severity === 'critique' || f.severity === 'élevé' ? 'danger' : f.severity === 'moyen' ? 'warn' : 'info'}>{f.severity}</Badge>
                  <span><strong>{f.title}</strong><small className="why">À faire : {f.fix}</small></span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Aucun problème de sécurité détecté.</Empty>
          )}
        </Card>
      </div>
    </div>
  );
}
