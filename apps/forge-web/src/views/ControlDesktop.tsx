import { useEffect, useState } from 'react';
import type { Decision, PermissionKind } from '@eco/contracts';
import { Badge, Card, Empty } from '../components/ui.tsx';
import { AUDIT_LABELS, KIND_LABELS } from '../control.ts';
import type { DesktopAuditEntry, PolicyLine } from '../desktop.ts';
import { loadDesktop } from '../platform.ts';

const DECISIONS: { value: Decision; label: string }[] = [
  { value: 'allow', label: 'Autoriser d’office' },
  { value: 'ask', label: 'Demander' },
  { value: 'deny', label: 'Interdire' },
];

interface State {
  policy: PolicyLine[];
  entries: DesktopAuditEntry[];
  integrity: { ok: boolean; count: number; brokenAt?: number; problem?: string };
}

/** Centre de contrôle sur ordinateur : l'état de Forge Control tenu par le backend Rust. */
export default function ControlDesktop() {
  const [state, setState] = useState<State>();
  const [message, setMessage] = useState('');
  const [rev, setRev] = useState(0);

  useEffect(() => {
    let alive = true;
    void loadDesktop()
      .then(async (d) => {
        const [policy, audit] = await Promise.all([d.controlPolicy(), d.controlAudit(200)]);
        if (alive) setState({ policy, entries: [...audit.entries].reverse(), integrity: audit.integrity });
      })
      .catch((e: unknown) => alive && setMessage(`⚠️ ${e instanceof Error ? e.message : String(e)}`));
    return () => {
      alive = false;
    };
  }, [rev]);

  const setRule = async (kind: PermissionKind, decision: Decision) => {
    setMessage('Confirmez le changement dans la fenêtre du système…');
    try {
      await (await loadDesktop()).setControlRule(kind, decision);
      setMessage(`Règle enregistrée : ${KIND_LABELS[kind]?.label} → ${DECISIONS.find((d) => d.value === decision)?.label}.`);
    } catch (e) {
      setMessage(`⚠️ ${(e as Error).message}`);
    } finally {
      setRev((r) => r + 1);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Contrôle</h1>
          <p className="lead">
            Aucune action sensible (installer, supprimer, restaurer, publier…) ne se fait sans votre accord.
            Sur cet ordinateur, la décision est prise par le cœur de l’application et chaque demande s’affiche
            dans une fenêtre du système, que ni la page ni une IA ne peuvent valider à votre place.
          </p>
        </div>
      </header>
      {message && <p className="alert alert-info" role="status">{message}</p>}
      {!state ? <p className="empty">Chargement de Forge Control…</p> : (
        <>
          <Card title="Règles pour vos propres actions" icon="📜">
            <table className="updates">
              <thead><tr><th>Action</th><th>Décision</th></tr></thead>
              <tbody>
                {state.policy.map(({ kind, decision, locked }) => (
                  <tr key={kind}>
                    <td><span aria-hidden>{KIND_LABELS[kind]?.icon}</span> {KIND_LABELS[kind]?.label ?? kind}</td>
                    <td>
                      <select aria-label={`Décision pour « ${KIND_LABELS[kind]?.label ?? kind} »`} value={decision} onChange={(e) => void setRule(kind, e.target.value as Decision)}>
                        {DECISIONS.map((d) => (
                          <option key={d.value} value={d.value} disabled={locked && d.value === 'allow'}>{d.label}</option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small">
              Chaque changement de règle se confirme dans une fenêtre du système. La publication et l’envoi de données
              confidentielles à une IA distante demandent toujours une approbation. Les règles ne s’appliquent jamais aux agents IA.
            </p>
          </Card>

          <Card
            title={`Journal (${state.integrity.count} entrées)`}
            icon="🧾"
            actions={state.integrity.ok ? <Badge tone="ok">Intégrité vérifiée</Badge> : <Badge tone="danger">Journal altéré</Badge>}
          >
            {!state.integrity.ok && (
              <p className="alert alert-danger" role="alert">
                Le journal a été modifié en dehors de Forge (entrée {state.integrity.brokenAt} : {state.integrity.problem}).
              </p>
            )}
            {!state.entries.length ? <Empty>Aucune entrée pour l’instant.</Empty> : (
              <table className="updates audit">
                <thead><tr><th>Quand</th><th>Événement</th><th>Qui</th><th>Détail</th></tr></thead>
                <tbody>
                  {state.entries.map((e) => (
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
        </>
      )}
    </div>
  );
}
