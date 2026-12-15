import type { ReactNode } from 'react';

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'ok' | 'warn' | 'danger' | 'accent' | 'info'; children: ReactNode }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function Card({ title, icon, actions, children, className }: { title?: ReactNode; icon?: string; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className ?? ''}`}>
      {(title || actions) && (
        <header className="card-head">
          {title && <h3>{icon && <span className="card-icon" aria-hidden>{icon}</span>}{title}</h3>}
          {actions && <div className="card-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

export function Meter({ value, max = 10, label }: { value: number; max?: number; label: string }) {
  const pct = Math.round((value / max) * 100);
  return (
    <div className="meter" role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label={label}>
      <div className="meter-bar" style={{ width: `${pct}%` }} />
    </div>
  );
}

export const maturityTone = (m: string) => (m === 'disponible' ? 'ok' : m === 'prototype' ? 'info' : 'neutral') as 'ok' | 'info' | 'neutral';
