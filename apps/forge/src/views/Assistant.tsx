import type { Resolution } from '@eco/core';
import type { Answer, Project } from '@eco/forge';
import { useState } from 'react';
import { Badge, Card } from '../components/ui.tsx';
import { forge, useAsync, useForgeTick } from '../forge.ts';

const TIER: Record<string, string> = { rules: 'Règles', knowledge: 'Connaissances', heuristic: 'Calcul', ai: 'IA générative' };

interface Exchange {
  id: number;
  question: string;
  answer: Resolution<Answer> | null;
}

export default function Assistant() {
  const tick = useForgeTick();
  const ai = forge.ai();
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
      const answer = await ai.ask(q, { blueprint: project?.blueprint });
      setLog((l) => [{ id: (l[0]?.id ?? 0) + 1, question: q, answer }, ...l]);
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
              {x.answer.value.sources && x.answer.value.sources.length > 0 && (
                <ul className="sources">{[...new Set(x.answer.value.sources)].map((s) => <li key={s}>{/^https?:/.test(s) ? <a href={s} target="_blank" rel="noreferrer noopener">{s}</a> : s}</li>)}</ul>
              )}
            </>
          ) : (
            <p>Forge n’a pas de réponse sûre à cette question.{' '}
              {!ai.provider() ? 'Aucun fournisseur d’IA n’est branché.' : !settings.allowAI ? 'Vous pouvez autoriser l’IA en dernier recours ci-dessous.' : ''}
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
          Fournisseur : {ai.provider()?.label ?? 'aucun branché'}. Le cerveau accepte n’importe quel fournisseur (Gemini, Claude, modèle local) via une interface unique ;
          les clés d’API ne doivent jamais être placées dans le code de l’application web.
        </p>
      </Card>
    </div>
  );
}
