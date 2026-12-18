import type { AnswerValue, Question } from '@eco/core';
import { useState } from 'react';

/**
 * Une question du questionnaire, en grands choix faciles à toucher.
 * Partagée par la création rapide (« Créer ») et le questionnaire complet.
 */
export function QuestionStep({
  question: q,
  initial,
  onSubmit,
  onBack,
  placeholder,
}: {
  question: Question;
  initial?: AnswerValue;
  onSubmit: (v: AnswerValue | undefined) => void;
  onBack?: () => void;
  placeholder?: string;
}) {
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
            <button className="btn btn-primary" disabled={q.required !== false && !multi.length} onClick={() => onSubmit(multi)}>
              {q.required === false && !multi.length ? 'Aucune, continuer →' : 'Continuer →'}
            </button>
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
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={500} placeholder={placeholder} />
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
