import { useState } from 'react';
import { selfProject } from '../self.ts';
import { explain } from './Draft.tsx';
import { Card } from './ui.tsx';

/** Assistant « Nouveau module » : prépare les fichiers d'un module créé avec Forge Builder dans le brouillon. */
export function NewModule() {
  const [folder, setFolder] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('🧩');
  const [done, setDone] = useState<string[]>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    setDone(undefined);
    setBusy(true);
    try {
      setDone(await selfProject().newModule({ folder, name, description, icon }));
      setFolder('');
      setName('');
      setDescription('');
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Nouveau module" icon="🧩">
      <p className="muted">
        Un module ajoute une fonction à Forge sans toucher Forge Core. L’assistant prépare sa fiche, son code, sa notice et un test dans le
        brouillon. Ensuite : « Proposer » dans le Code Studio, Forge Lab, ta fusion, puis ton accord pour l’activer (dans « Coulisses »).
      </p>
      <form className="form-grid" onSubmit={(e) => void create(e)}>
        <label>
          Nom du dossier
          <input value={folder} onChange={(e) => setFolder(e.target.value.toLowerCase())} placeholder="minuteur" pattern="[a-z][a-z0-9\-]{1,30}[a-z0-9]" required />
          <small className="muted">Minuscules, chiffres et tirets. Le module s’appellera « builder.{folder || 'nom'} ».</small>
        </label>
        <label>
          Titre
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Minuteur de concentration" required />
        </label>
        <label>
          Ce qu’il fait
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Compte le temps passé sur un projet." required />
        </label>
        <label>
          Icône
          <input value={icon} onChange={(e) => setIcon(e.target.value)} maxLength={4} />
        </label>
        <button className="btn btn-primary" disabled={busy}>Préparer le module</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {done && (
        <div role="status">
          <p>Ajouté au brouillon :</p>
          <ul>
            {done.map((p) => <li key={p}><code>{p}</code></li>)}
          </ul>
          <p className="muted">Relis et complète ces fichiers dans le Code Studio ci-dessous, puis « Proposer ».</p>
        </div>
      )}
    </Card>
  );
}
