import type { AnswerValue, Question, QuestionnaireSession } from '@eco/core';
import { useMemo, useState } from 'react';
import { forge } from '../forge.ts';
import { navigate } from '../router.ts';

export default function NewProject() {
  const core = forge.core();
  const session = useMemo<QuestionnaireSession>(() => core.startQuestionnaire(), [core]);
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
          <h1>Nouveau projet</h1>
          <p className="lead">{core.questionnaire.description}</p>
        </div>
      </header>
      <div className="progress" aria-label={`${progress.answered} questions sur ${progress.total}`}>
        <div style={{ width: `${Math.round(progress.ratio * 100)}%` }} />
      </div>

      {shown ? (
        <QuestionStep key={shown.id} question={shown} initial={session.getAnswer(shown.id)} onSubmit={(v) => submit(shown, v)} onBack={history.length ? back : undefined} />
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

function QuestionStep({ question: q, initial, onSubmit, onBack }: { question: Question; initial?: AnswerValue; onSubmit: (v: AnswerValue | undefined) => void; onBack?: () => void }) {
  const [multi, setMulti] = useState<string[]>(Array.isArray(initial) ? initial : []);
  const [text, setText] = useState(typeof initial === 'string' ? initial : '');
  const pick = (v: AnswerValue) => onSubmit(v);

  return (
    <div className="card question">
      {q.section && <p className="eyebrow">{q.section}</p>}
      <h2>{q.text}</h2>
      {q.help && <p className="muted">{q.help}</p>}

      {q.kind === 'single' && (
        <div className="choices">
          {q.options?.map((o) => (
            <button key={o.value} className={`choice ${initial === o.value ? 'selected' : ''}`} onClick={() => pick(o.value)}>
              {o.icon && <span className="choice-icon" aria-hidden>{o.icon}</span>}
              <span><strong>{o.label}</strong>{o.description && <small>{o.description}</small>}</span>
            </button>
          ))}
        </div>
      )}

      {q.kind === 'multi' && (
        <>
          <div className="choices">
            {q.options?.map((o) => {
              const on = multi.includes(o.value);
              return (
                <button key={o.value} aria-pressed={on} className={`choice ${on ? 'selected' : ''}`} onClick={() => setMulti((m) => (on ? m.filter((x) => x !== o.value) : [...m, o.value]))}>
                  {o.icon && <span className="choice-icon" aria-hidden>{o.icon}</span>}
                  <span><strong>{o.label}</strong></span>
                  <span className="tick" aria-hidden>{on ? '✓' : ''}</span>
                </button>
              );
            })}
          </div>
          <div className="row">
            {onBack && <button className="btn" onClick={onBack}>← Retour</button>}
            <button className="btn btn-primary" disabled={q.required !== false && !multi.length} onClick={() => onSubmit(multi)}>Continuer →</button>
          </div>
        </>
      )}

      {q.kind === 'boolean' && (
        <div className="choices choices-2">
          <button className={`choice ${initial === true ? 'selected' : ''}`} onClick={() => pick(true)}><strong>Oui</strong></button>
          <button className={`choice ${initial === false ? 'selected' : ''}`} onClick={() => pick(false)}><strong>Non</strong></button>
        </div>
      )}

      {q.kind === 'text' && (
        <>
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={500} placeholder="Ex. : un jeu de plateforme où l’on joue une luciole qui éclaire la forêt" />
          <div className="row">
            {onBack && <button className="btn" onClick={onBack}>← Retour</button>}
            <button className="btn" onClick={() => onSubmit(undefined)}>Passer</button>
            <button className="btn btn-primary" disabled={!text.trim()} onClick={() => onSubmit(text)}>Continuer →</button>
          </div>
        </>
      )}

      {(q.kind === 'single' || q.kind === 'boolean') && onBack && (
        <div className="row"><button className="btn" onClick={onBack}>← Retour</button></div>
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
