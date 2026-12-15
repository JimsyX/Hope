import { lazy, Suspense, useState } from 'react';
import type { ControlRule, Decision, PermissionKind } from '@eco/contracts';
import { actorText } from '../components/ApprovalDialog.tsx';
import { Badge, Card, Empty } from '../components/ui.tsx';
import { AUDIT_LABELS, KIND_LABELS, useControl } from '../control.ts';
import { isDesktop } from '../platform.ts';

const ControlDesktop = lazy(() => import('./ControlDesktop.tsx'));

const KINDS = Object.keys(KIND_LABELS) as PermissionKind[];
const DECISIONS: { value: Decision; label: string }[] = [
  { value: 'allow', label: 'Autoriser d’office' },
  { value: 'ask', label: 'Demander' },
  { value: 'deny', label: 'Interdire' },
];

/** Centre de contrôle : demandes en attente, règles et journal d'audit. */
export default function ControlView() {
  // Sur ordinateur, Control vit dans le backend Rust : la page affiche son état.
  return isDesktop ? (
    <Suspense fallback={<p className="empty">Chargement de Forge Control…</p>}>
      <ControlDesktop />
    </Suspense>
  ) : (
    <ControlWeb />
  );
}

function ControlWeb() {
  const { control, pending } = useControl();
  const [message, setMessage] = useState('');
  if (!control) return <p className="empty">Chargement de Forge Control…</p>;

  const integrity = control.audit.verify();
  const entries = [...control.audit.list()].reverse().slice(0, 200);

  const setRule = async (kind: PermissionKind, decision: Decision) => {
    const { LOCAL_USER, DEFAULT_POLICY } = await import('@eco/control');
    const rule: ControlRule = { kind, decision, actorKind: 'human' };
    try {
      if (decision === DEFAULT_POLICY[kind].human) await control.removeRule(LOCAL_USER, rule);
      else await control.setRule(LOCAL_USER, rule);
      setMessage(`Règle enregistrée : ${KIND_LABELS[kind]?.label} → ${DECISIONS.find((d) => d.value === decision)?.label}.`);
    } catch (e) {
      setMessage(`⚠️ ${(e as Error).message}`);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Contrôle</h1>
          <p className="lead">
            Aucune action sensible (installer, supprimer, restaurer, publier…) ne se fait sans votre accord.
            Chaque décision est enregistrée dans un journal infalsifiable.
          </p>
        </div>
      </header>
      {message && <p className="alert alert-info" role="status">{message}</p>}

      <Card title={`En attente (${pending.length})`} icon="⏳">
        {!pending.length ? <Empty>Aucune demande en attente.</Empty> : (
          <ul className="list">
            {pending.map((r) => (
              <li key={r.id}>
                <strong>{KIND_LABELS[r.kind]?.icon} {r.reason}</strong>
                <span className="muted"> · {actorText(r)} · expire à {new Date(r.expiresAt).toLocaleTimeString('fr-FR')}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Règles pour vos propres actions" icon="📜">
        <table className="updates">
          <thead><tr><th>Action</th><th>Décision</th></tr></thead>
          <tbody>
            {KINDS.map((kind) => {
              const locked = kind === 'deploy' || kind === 'ai.cloud.sensitive';
              const current = control.check({ kind: 'human', userId: 'local' }, kind, { brand: 'forge', target: '*' });
              return (
                <tr key={kind}>
                  <td><span aria-hidden>{KIND_LABELS[kind]?.icon}</span> {KIND_LABELS[kind]?.label}</td>
                  <td>
                    <select aria-label={`Décision pour « ${KIND_LABELS[kind]?.label} »`} value={current} onChange={(e) => void setRule(kind, e.target.value as Decision)}>
                      {DECISIONS.map((d) => (
                        <option key={d.value} value={d.value} disabled={locked && d.value === 'allow'}>{d.label}</option>
                      ))}
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="muted small">La publication et l’envoi de données confidentielles à une IA distante demandent toujours une approbation. Les agents IA ne peuvent jamais approuver.</p>
      </Card>

      <Card
        title={`Journal (${integrity.count} entrées)`}
        icon="🧾"
        actions={integrity.ok ? <Badge tone="ok">Intégrité vérifiée</Badge> : <Badge tone="danger">Journal altéré</Badge>}
      >
        {!integrity.ok && (
          <p className="alert alert-danger" role="alert">
            Le journal a été modifié en dehors de Forge (entrée {integrity.brokenAt} : {integrity.problem}).
          </p>
        )}
        {!entries.length ? <Empty>Aucune entrée pour l’instant.</Empty> : (
          <table className="updates audit">
            <thead><tr><th>Quand</th><th>Événement</th><th>Qui</th><th>Détail</th></tr></thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.seq}>
                  <td className="muted">{new Date(e.at).toLocaleString('fr-FR')}</td>
                  <td>{AUDIT_LABELS[e.type] ?? e.type}{e.kind ? <span className="muted"> · {KIND_LABELS[e.kind]?.label ?? e.kind}</span> : null}</td>
                  <td>{e.actor === 'humain:local' ? 'Vous' : e.actor}</td>
                  <td>{e.note ?? e.target}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}
