import type { Resolution } from '@eco/core';
import type { Answer, Project } from '@eco/forge';
import { useState } from 'react';
import { Badge, Card } from '../components/ui.tsx';
import { forge, useAsync, useForgeTick } from '../forge.ts';
import { setActiveProject, useIntelligence, type Intelligence } from '../intelligence.ts';
import HubPanel from './HubPanel.tsx';

const TIER: Record<string, string> = { rules: 'Règles', knowledge: 'Connaissances', heuristic: 'Calcul', ai: 'IA générative' };

interface Exchange {
  id: number;
  question: string;
  answer: Resolution<Answer> | null;
  /** Passage par l'Intelligence Hub : modèle choisi et pourquoi, ou raison du refus. */
  route?: Intelligence['last'];
}

export default function Assistant() {
  const tick = useForgeTick();
  const ai = forge.ai();
  const intel = useIntelligence();
  const { data: projects } = useAsync(() => forge.core().projects.list(), [tick]);
  const [projectId, setProjectId] = useState('');
  const [question, setQuestion] = useState('');
  const [log, setLog] = useState<Exchange[]>([]);
  const [busy, setBusy] = useState(false);
  const settings = ai.settings();
  const project: Project | undefined = projects?.find((p) => p.id === projectId) ?? projects?.[0];

  const ask = async (q = question) => {
    if (!q.trim()) return;
    setBusy(true);
    try {
      setActiveProject(project?.id);
      if (intel) intel.last = undefined;
      const answer = await ai.ask(q, { blueprint: project?.blueprint });
      const route = answer?.tier === 'ai' || !answer ? intel?.last : undefined;
      setLog((l) => [{ id: (l[0]?.id ?? 0) + 1, question: q, answer, route }, ...l]);
      setQuestion('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page page-narrow">
      <header className="page-head">
        <div>
          <h1>Forge AI</h1>
          <p className="lead">Forge répond d’abord avec ses règles, puis avec sa base de connaissances. L’IA générative n’intervient qu’en dernier recours.</p>
        </div>
      </header>

      <Card>
        {projects && projects.length > 0 && (
          <label className="field">
            <span>Projet concerné</span>
            <select value={project?.id ?? ''} onChange={(e) => setProjectId(e.target.value)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        )}
        <form className="ask" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
          <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Posez une question à Forge…" aria-label="Question" maxLength={500} />
          <button className="btn btn-primary" disabled={busy || !question.trim()}>Demander</button>
        </form>
        <div className="chips">
          {['Quels outils utiliser ?', 'Combien de temps ?', 'Quels sont les risques ?', 'Par où commencer ?', 'Comment publier ?', 'WebGPU'].map((s) => (
            <button key={s} className="chip" onClick={() => ask(s)}>{s}</button>
          ))}
        </div>
      </Card>

      {log.map((x) => (
        <Card key={x.id} title={x.question}>
          {x.answer ? (
            <>
              <p className="pre">{x.answer.value.text}</p>
              <p className="muted">
                <Badge tone={x.answer.tier === 'ai' ? 'warn' : 'ok'}>{TIER[x.answer.tier]}</Badge> confiance {Math.round(x.answer.confidence * 100)} %{x.answer.cached && ' · depuis le cache'}
              </p>
              {x.route?.result && (
                <p className="muted route">
                  <Badge tone={x.route.result.model.location === 'local' ? 'ok' : 'warn'}>{x.route.result.model.location === 'local' ? '💻 Local' : '☁️ Distant'}</Badge>{' '}
                  {x.route.result.model.name} · {(x.route.result.durationMs / 1000).toFixed(1)} s · {x.route.result.decision.reason}
                </p>
              )}
              {x.answer.value.sources && x.answer.value.sources.length > 0 && (
                <ul className="sources">{[...new Set(x.answer.value.sources)].map((s) => <li key={s}>{/^https?:/.test(s) ? <a href={s} target="_blank" rel="noreferrer noopener">{s}</a> : s}</li>)}</ul>
              )}
            </>
          ) : (
            <p>Forge n’a pas de réponse sûre à cette question.{' '}
              {x.route?.refusal ?? (!ai.provider() ? 'Aucun fournisseur d’IA n’est branché.' : !settings.allowAI ? 'Vous pouvez autoriser l’IA en dernier recours ci-dessous.' : '')}
            </p>
          )}
        </Card>
      ))}

      <Card title="IA générative" icon="⚙️">
        <label className="toggle">
          <input type="checkbox" checked={settings.allowAI} onChange={(e) => void ai.setSettings({ allowAI: e.target.checked }).then(() => setLog((l) => [...l]))} />
          <span>Autoriser l’IA en dernier recours</span>
        </label>
        <p className="muted">
          L’IA passe par l’Intelligence Hub : il choisit un modèle local d’abord, n’envoie jamais un secret, et ne laisse
          sortir des données confidentielles qu’avec votre accord. Aucune clé d’API n’est placée dans l’interface.
        </p>
      </Card>
      {intel ? <HubPanel intel={intel} projectId={project?.id} /> : <p className="empty">Chargement de l’Intelligence Hub…</p>}
    </div>
  );
}
