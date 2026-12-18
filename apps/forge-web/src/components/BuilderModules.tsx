import { useEffect, useState } from 'react';
import { builderHost } from '../builder-host.ts';
import type { BuilderModuleInfo, BuilderModuleStatus } from '../builder-modules.ts';
import { useAsync } from '../forge.ts';
import { Badge } from './ui.tsx';

const STATUS: Record<BuilderModuleStatus, { label: string; tone: 'ok' | 'warn' | 'danger' | 'neutral' }> = {
  actif: { label: 'actif', tone: 'ok' },
  desactive: { label: 'désactivé', tone: 'neutral' },
  modifie: { label: 'modifié : à réactiver', tone: 'warn' },
  invalide: { label: 'refusé', tone: 'danger' },
  erreur: { label: 'erreur', tone: 'danger' },
};

/** Modules créés avec Forge Builder (dossier « modules/ ») : désactivés tant que tu ne les actives pas. */
export function BuilderModules() {
  const [n, setN] = useState(0);
  useEffect(() => builderHost.subscribe(() => setN((x) => x + 1)), []);
  const list = useAsync(() => builderHost.list(), [n]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(id: string, action: 'enable' | 'disable') {
    setBusy(id);
    setError(null);
    try {
      await builderHost[action](id);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      setN((x) => x + 1);
    }
  }

  const modules = list.data ?? [];
  return (
    <section aria-labelledby="titre-modules-builder">
      <h2 id="titre-modules-builder">Modules créés avec Forge</h2>
      <p className="muted">
        Chaque module de ce dossier a été relu et éprouvé par Forge Lab avant d’arriver ici. Il démarre désactivé : son activation te sera demandée, et il ne peut utiliser que son propre stockage et ses propres messages.
      </p>
      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {list.loading && !list.data && <p className="muted">Chargement…</p>}
      {list.data && modules.length === 0 && <p className="muted">Aucun pour l’instant. Crée-en un dans « Améliorer Forge » › « Nouveau module ».</p>}
      <div className="modules">
        {modules.map((m) => <BuilderModuleCard key={m.id} info={m} busy={busy === m.id} onAction={(a) => void run(m.id, a)} />)}
      </div>
    </section>
  );
}

function BuilderModuleCard({ info, busy, onAction }: { info: BuilderModuleInfo; busy: boolean; onAction: (action: 'enable' | 'disable') => void }) {
  const s = STATUS[info.status];
  const m = info.manifest;
  return (
    <div className="module" data-module={info.id}>
      <div className="module-head">
        <span className="module-icon" aria-hidden>{m?.icon ?? '🧩'}</span>
        <strong>{m?.name ?? info.folder}</strong>
        <Badge tone={s.tone}>{s.label}</Badge>
      </div>
      <p className="muted">{m?.description ?? `modules/${info.folder}`}</p>
      {info.problems.length > 0 && (
        <ul className="error">
          {info.problems.slice(0, 5).map((p) => <li key={`${p.path}${p.message}`}>{p.path} : {p.message}</li>)}
        </ul>
      )}
      {info.error && <small className="error">{info.error}</small>}
      <div className="module-foot">
        <small className="muted">{info.id}{m && ` · v${m.version}`}</small>
        {info.status === 'actif' ? (
          <button className="btn btn-small" disabled={busy} onClick={() => onAction('disable')}>Désactiver</button>
        ) : info.status !== 'invalide' ? (
          <button className="btn btn-small btn-primary" disabled={busy} onClick={() => onAction('enable')} aria-label={`Activer ${m?.name ?? info.id}`}>
            {info.status === 'modifie' ? 'Réactiver' : 'Activer'}
          </button>
        ) : null}
      </div>
    </div>
  );
}
