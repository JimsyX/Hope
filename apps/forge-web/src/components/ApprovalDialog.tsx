import { useEffect, useRef } from 'react';
import type { ApprovalRequest } from '@eco/contracts';
import { KIND_LABELS, useControl } from '../control.ts';

type Item = { id?: string; name?: string; from?: string; to?: string; notes?: string };

/**
 * Fenêtre d'approbation : apparaît dès qu'une action sensible attend une décision.
 * Par défaut, le bouton actif est « Refuser » ; Échap refuse aussi.
 */
export function ApprovalDialog() {
  const { control, pending } = useControl();
  const req = pending[0];
  const refuseRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (req) refuseRef.current?.focus();
  }, [req?.id]);

  if (!control || !req) return null;
  const decide = (verdict: 'approve' | 'reject') => {
    import('@eco/control').then(({ LOCAL_USER }) => control.decide(req.id, LOCAL_USER, verdict));
  };
  const kind = KIND_LABELS[req.kind] ?? { label: req.kind, icon: '❔' };

  return (
    <div className="modal-backdrop">
      <div
        className="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="approval-title"
        aria-describedby="approval-reason"
        onKeyDown={(e) => e.key === 'Escape' && decide('reject')}
      >
        <p className="eyebrow">Forge Control · approbation requise{pending.length > 1 ? ` · ${pending.length} en attente` : ''}</p>
        <h2 id="approval-title">
          <span aria-hidden>{kind.icon}</span> {kind.label}
        </h2>
        <p id="approval-reason" className="modal-reason">{req.reason}</p>
        <Details req={req} />
        <dl className="modal-meta">
          <dt>Demandé par</dt>
          <dd>{actorText(req)}</dd>
          <dt>Cible</dt>
          <dd><code>{req.scope.target}</code></dd>
          <dt>Expire</dt>
          <dd>{new Date(req.expiresAt).toLocaleTimeString('fr-FR')}</dd>
        </dl>
        <p className="muted small">L’autorisation ne vaut que pour cette action, une seule fois. Tout est enregistré dans le journal.</p>
        <div className="modal-actions">
          <button ref={refuseRef} className="btn" onClick={() => decide('reject')}>Refuser</button>
          <button className="btn btn-primary" onClick={() => decide('approve')}>Approuver</button>
        </div>
      </div>
    </div>
  );
}

function Details({ req }: { req: ApprovalRequest }) {
  const items = Array.isArray(req.details?.items) ? (req.details.items as Item[]) : null;
  if (items?.length) {
    return (
      <ul className="modal-items">
        {items.map((i) => (
          <li key={i.id}>
            <strong>{i.name ?? i.id}</strong> : v{i.from} → v{i.to}
            {i.notes && <span className="muted"> · {i.notes}</span>}
          </li>
        ))}
      </ul>
    );
  }
  const { from, to, files, commit } = (req.details ?? {}) as { from?: string; to?: string; files?: unknown; commit?: unknown };
  const list = Array.isArray(files) ? files.filter((f): f is string => typeof f === 'string') : [];
  return (
    <>
      {from && to && <p className="modal-items">Version actuelle v{from} → v{to}</p>}
      {typeof commit === 'string' && <p className="modal-items">Commit de départ : <code>{commit.slice(0, 12)}</code></p>}
      {list.length > 0 && (
        <ul className="modal-items" aria-label="Fichiers concernés">
          {list.slice(0, 30).map((f) => (
            <li key={f}><code>{f}</code></li>
          ))}
          {list.length > 30 && <li className="muted">… et {list.length - 30} autre(s)</li>}
        </ul>
      )}
    </>
  );
}

export function actorText(req: ApprovalRequest): string {
  const a = req.actor;
  switch (a.kind) {
    case 'human':
      return a.userId === 'local' ? 'Vous' : `Utilisateur ${a.userId}`;
    case 'agent':
      return `Agent IA « ${a.role} »`;
    case 'module':
      return `Module ${a.moduleId}`;
    case 'system':
      return `Système (${a.id})`;
  }
}
