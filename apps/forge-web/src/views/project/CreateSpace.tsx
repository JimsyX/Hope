import type { Project } from '@eco/forge';
import { useMemo } from 'react';
import { Card } from '../../components/ui.tsx';
import { href } from '../../router.ts';
import { projectInputs } from './inputs.ts';
import { AUTO_DONE, isDone, progressOf, setDone, stepId, useDone } from './progress.ts';

/** Espace « Créer », l'essentiel : la prochaine étape, le plan à cocher et les outils choisis. */
export function CreateSpace({ project }: { project: Project }) {
  const done = useDone(project.id);
  const { plan, groups } = useMemo(() => projectInputs(project), [project]);
  const progress = progressOf(plan, groups, done);
  const next = progress.next;

  return (
    <div className="grid-2 create-space">
      <div className="stack">
        <Card className="next-step" title="Prochaine étape" icon="➜">
          {next ? (
            <>
              <p className="eyebrow">{next.group}</p>
              <p className="next-title">{next.title}</p>
              {next.tool && <p className="muted">Avec {next.tool}</p>}
              <div className="row">
                <button className="btn btn-primary" onClick={() => setDone(project.id, next.id, true)}>C’est fait ✓</button>
              </div>
            </>
          ) : (
            <>
              <p className="next-title">Toutes les étapes sont faites 🎉</p>
              <p className="muted">Il reste à vérifier le projet, puis à le publier.</p>
              <div className="row">
                <a className="btn btn-primary" href={href({ name: 'projet', id: project.id, tab: 'tests' })}>Tester →</a>
                <a className="btn" href={href({ name: 'projet', id: project.id, tab: 'diffuser' })}>Publier</a>
              </div>
            </>
          )}
        </Card>
        <Card title="Outils choisis pour toi" icon="🧰">
          <ul className="list">
            {project.blueprint.tools.map(({ item, reasons }) => (
              <li key={item.id}>
                <span aria-hidden>{item.icon}</span>
                <span>
                  <strong>{item.name}</strong>
                  {reasons[0]?.because && <small>{reasons[0].because}</small>}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <Card title="Les étapes" icon="🛠️">
        <ol className="stages">
          {plan
            .filter((s) => s.tasks.length)
            .map((s) => (
              <li key={s.id}>
                <strong>{s.title}</strong>
                <ul className="checklist">
                  {s.tasks.map((t) => {
                    const id = stepId(s.id, t.title);
                    const auto = AUTO_DONE.has(id);
                    return (
                      <li key={id} className={isDone(done, id) ? 'is-done' : undefined}>
                        <label>
                          <input type="checkbox" checked={isDone(done, id)} disabled={auto} onChange={(e) => setDone(project.id, id, e.target.checked)} />
                          <span>
                            {t.title}
                            {t.tool && <small> · {t.tool}</small>}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
        </ol>
      </Card>
    </div>
  );
}
