import type { AnswerValue, Question, QuestionnaireSession } from '@eco/core';
import { useEffect, useMemo, useState } from 'react';
import { QuestionStep } from '../components/QuestionStep.tsx';
import { clearHandOff, peekHandOff } from '../handoff.ts';
import { forge } from '../forge.ts';
import { navigate } from '../router.ts';

export default function NewProject() {
  const core = forge.core();
  // Reprend ce que la création rapide a déjà compris, s'il y en a.
  const session = useMemo<QuestionnaireSession>(() => core.startQuestionnaire(peekHandOff()), [core]);
  useEffect(clearHandOff, []);
  const [, setRev] = useState(0);
  const [history, setHistory] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const refresh = () => setRev((r) => r + 1);

  // Ordre naturel : questions obligatoires sans réponse, et questions facultatives pas encore vues.
  const visited = new Set(history);
  const next = session.visibleQuestions().find((q) => (q.required === false ? !visited.has(q.id) : session.getAnswer(q.id) === undefined));
  const shown = (editing ? session.question(editing) : next) ?? null;
  const progress = session.progress();

  const submit = (q: Question, value: AnswerValue | undefined) => {
    if (value !== undefined) {
      const r = session.answer(q.id, value);
      if (!r.ok) return alert(r.error);
    }
    setHistory((h) => [...h.filter((id) => id !== q.id), q.id]);
    setEditing(null);
    refresh();
  };

  const back = () => {
    const prev = history[history.length - 1];
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setEditing(prev);
  };

  const create = async () => {
    setSaving(true);
    try {
      const bp = core.blueprint({ ...session.getAnswers() });
      const project = await core.projects.create(name || 'Mon projet', bp);
      navigate({ name: 'projet', id: project.id });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page page-narrow">
      <header className="page-head">
        <div>
          <p className="eyebrow"><a href="#/">← Création rapide</a></p>
          <h1>Toutes les questions</h1>
          <p className="lead">{core.questionnaire.description}</p>
        </div>
      </header>
      <div className="progress" role="progressbar" aria-label="Questions répondues" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.answered} aria-valuetext={`${progress.answered} sur ${progress.total}`}>
        <div style={{ width: `${Math.round(progress.ratio * 100)}%` }} />
      </div>

      {shown ? (
        <QuestionStep key={shown.id} question={shown} initial={session.getAnswer(shown.id)} onSubmit={(v) => submit(shown, v)} onBack={history.length ? back : undefined} placeholder="Ex. : un jeu de plateforme où l’on joue une luciole qui éclaire la forêt" />
      ) : (
        <div className="card">
          <h2>Dernière étape</h2>
          <label className="field">
            <span>Nom du projet</span>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Mon projet" maxLength={80} onKeyDown={(e) => e.key === 'Enter' && create()} />
          </label>
          <Summary session={session} onEdit={(id) => setEditing(id)} />
          <div className="row">
            <button className="btn" onClick={back}>← Retour</button>
            <button className="btn btn-primary" disabled={saving} onClick={create}>🔥 Créer le projet</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Summary({ session, onEdit }: { session: QuestionnaireSession; onEdit: (id: string) => void }) {
  return (
    <dl className="summary">
      {session.visibleQuestions().map((q) => {
        const a = session.getAnswer(q.id);
        if (a === undefined) return null;
        const values = Array.isArray(a) ? a : [a];
        const labels = values.map((v) => (typeof v === 'boolean' ? (v ? 'Oui' : 'Non') : q.options?.find((o) => o.value === v)?.label ?? String(v)));
        return (
          <div key={q.id}>
            <dt>{q.text}</dt>
            <dd>{labels.join(', ')} <button className="link" onClick={() => onEdit(q.id)}>modifier</button></dd>
          </div>
        );
      })}
    </dl>
  );
}
