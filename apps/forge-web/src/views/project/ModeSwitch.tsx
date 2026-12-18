import { setMode, useMode } from './mode.ts';

/** Bascule Débutant / Expert : un seul réglage pour toute l'application (décision C-2). */
export function ModeSwitch() {
  const mode = useMode();
  return (
    <div className="mode-switch" role="radiogroup" aria-label="Mode d’affichage">
      <button role="radio" aria-checked={mode === 'beginner'} className={mode === 'beginner' ? 'selected' : undefined} onClick={() => setMode('beginner')} title="L’essentiel, pas à pas">
        Débutant
      </button>
      <button role="radio" aria-checked={mode === 'expert'} className={mode === 'expert' ? 'selected' : undefined} onClick={() => setMode('expert')} title="Toutes les sections du projet">
        Expert
      </button>
    </div>
  );
}
