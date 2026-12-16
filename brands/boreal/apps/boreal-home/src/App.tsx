import { useEffect, useRef, useState } from 'react';
import { BorealLibrary, ImportRefusedError, type LibraryGame } from './library.ts';

/** Ludothèque de Boreal, dans l'espace de données de la marque BOREAL. */
const library = new BorealLibrary();

type Notice = { tone: 'ok' | 'error'; text: string; undo?: LibraryGame };

export function App() {
  const [games, setGames] = useState<LibraryGame[]>();
  const [notice, setNotice] = useState<Notice>();
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = () => library.list().then(setGames);
  useEffect(() => {
    void refresh();
  }, []);

  async function importFile(file: File) {
    setBusy(true);
    setNotice(undefined);
    try {
      const { game, status } = await library.importArchive(await file.text());
      const text =
        status === 'added' ? `« ${game.name} » ${game.version} rejoint la ludothèque.`
        : status === 'updated' ? `« ${game.name} » passe en version ${game.version} (avant : ${game.previousVersions[0]}).`
        : `« ${game.name} » ${game.version} est déjà dans la ludothèque.`;
      setNotice({ tone: 'ok', text });
      await refresh();
    } catch (e) {
      setNotice({ tone: 'error', text: e instanceof ImportRefusedError ? e.message : `Import impossible : ${String((e as Error)?.message ?? e)}` });
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function remove(game: LibraryGame) {
    const removed = await library.remove(game.id);
    setNotice({ tone: 'ok', text: `« ${game.name} » a été retiré de la ludothèque.`, undo: removed });
    await refresh();
  }

  async function undo(game: LibraryGame) {
    await library.restore(game);
    setNotice({ tone: 'ok', text: `« ${game.name} » est de retour.` });
    await refresh();
  }

  async function toggleFavorite(game: LibraryGame) {
    await library.setFavorite(game.id, !game.favorite);
    await refresh();
  }

  return (
    <div className="shell">
      <div className="aurora" aria-hidden="true" />
      <header className="top">
        <div className="brand">
          <span className="logo" aria-hidden="true">✦</span>
          <div>
            <h1>Boreal</h1>
            <p>Divertissement et jeux</p>
          </div>
        </div>
        <button className="btn primary" onClick={() => fileInput.current?.click()} disabled={busy}>
          ＋ Ajouter un jeu créé avec Forge
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Archive de jeu Forge"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importFile(f);
          }}
        />
      </header>

      <main>
        {notice && (
          <div className={`notice ${notice.tone}`} role="status">
            <span>{notice.text}</span>
            {notice.undo && (
              <button className="btn small" onClick={() => void undo(notice.undo!)}>
                Annuler
              </button>
            )}
          </div>
        )}

        <section aria-labelledby="ludo">
          <h2 id="ludo">Ludothèque</h2>
          {!games ? (
            <p className="muted">Chargement…</p>
          ) : games.length === 0 ? (
            <div className="empty">
              <p className="big">Aucun jeu pour l’instant.</p>
              <ol>
                <li>Dans Forge, créez un projet de type <strong>Jeu vidéo</strong>.</li>
                <li>Sur la page du projet, choisissez <strong>« ⬇ Télécharger l’archive »</strong>.</li>
                <li>Ici, cliquez sur <strong>« Ajouter un jeu créé avec Forge »</strong> et choisissez ce fichier.</li>
              </ol>
            </div>
          ) : (
            <ul className="grid" aria-label="Jeux de la ludothèque">
              {games.map((g) => (
                <li key={g.id} className="card">
                  <div className="cover" aria-hidden="true">{g.name.slice(0, 1).toUpperCase()}</div>
                  <div className="body">
                    <h3>
                      {g.name} <span className="version">v{g.version}</span>
                    </h3>
                    <p className="summary">{g.summary || 'Pas encore de description.'}</p>
                    {g.technologies.length > 0 && (
                      <p className="tags">
                        {g.technologies.slice(0, 5).map((t) => (
                          <span key={t}>{t}</span>
                        ))}
                      </p>
                    )}
                    <div className="actions">
                      <button className="btn" disabled title="Arrive quand Forge saura exporter une version jouable du jeu">
                        ▶ Jouer (bientôt)
                      </button>
                      <button className="btn ghost" aria-pressed={g.favorite} onClick={() => void toggleFavorite(g)} aria-label={`Favori : « ${g.name} »`} title={g.favorite ? 'Favori (cliquer pour enlever)' : 'Mettre en favori'}>
                        {g.favorite ? '★' : '☆'}
                      </button>
                      <button className="btn ghost" onClick={() => void remove(g)} aria-label={`Retirer « ${g.name} »`}>
                        Retirer
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      <footer className="foot">
        Vos jeux et vos préférences restent dans l’espace de Boreal, sur cet appareil : Forge et Hope n’y ont pas accès.
      </footer>
    </div>
  );
}
