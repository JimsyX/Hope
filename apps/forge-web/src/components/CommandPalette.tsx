import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { forge } from '../forge.ts';
import { destinationCommands, searchCommands, type Command } from '../nav.ts';
import { navigate } from '../router.ts';
import { Icon } from './Icon.tsx';

/**
 * Palette d'actions (phase 13a) : Ctrl K (ou ⌘ K) depuis n'importe quelle page, puis taper quelques
 * lettres. Elle mène aux pages de Forge et aux projets ; elle ne déclenche jamais d'action sensible.
 */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [projects, setProjects] = useState<Command[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const restore = useRef<Element | null>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    restore.current = document.activeElement;
    setQuery('');
    setActive(0);
    input.current?.focus();
    let live = true;
    void forge
      .core()
      .projects.list()
      .then((list) => {
        if (live) setProjects(list.map((p) => ({ id: `projet:${p.id}`, label: p.name, hint: 'Ouvrir le projet', icon: 'projects' as const, route: { name: 'projet' as const, id: p.id }, keywords: ['projet'] })));
      }, () => undefined);
    return () => {
      live = false;
      if (restore.current instanceof HTMLElement) restore.current.focus();
    };
  }, [open]);

  const results = useMemo(() => searchCommands([...destinationCommands(), ...projects], query), [projects, query]);
  if (!open) return null;

  const go = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    navigate(c.route);
  };
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') onClose();
    else if (e.key === 'ArrowDown') setActive((a) => Math.min(a + 1, results.length - 1));
    else if (e.key === 'ArrowUp') setActive((a) => Math.max(a - 1, 0));
    else if (e.key === 'Enter') go(results[active]);
    else if (e.key === 'Tab') e.preventDefault(); // le focus reste dans la palette
    else return;
    e.preventDefault();
  };

  return (
    <div className="palette-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Palette d’actions" onKeyDown={onKey}>
        <div className="palette-field">
          <Icon name="search" size={20} />
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-activedescendant={results[active] ? `${id}-${active}` : undefined}
            aria-label="Aller à une page ou un projet"
            placeholder="Aller à… (une page, un projet)"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
          />
          <kbd>Échap</kbd>
        </div>
        <ul id={`${id}-list`} role="listbox" aria-label="Résultats" className="palette-list">
          {results.map((c, i) => (
            <li
              key={c.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : undefined}
              onMouseEnter={() => setActive(i)}
              onClick={() => go(c)}
            >
              <Icon name={c.icon} size={20} />
              <span>
                <strong>{c.label}</strong>
                <small>{c.hint}</small>
              </span>
            </li>
          ))}
          {!results.length && <li className="palette-empty">Rien ne correspond à « {query} ».</li>}
        </ul>
      </div>
    </div>
  );
}

/** Ouvre la palette avec Ctrl K / ⌘ K, sauf pendant une demande d'autorisation (elle a la priorité). */
export function usePaletteShortcut(open: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || !(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      if (document.querySelector('[role="alertdialog"]')) return;
      e.preventDefault();
      open();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
}
