import { compact, type FileDiff } from '@eco/evolution';

/** Différences d'un ou plusieurs fichiers, ligne par ligne (contexte réduit). */
export function DiffView({ files, open = true }: { files: FileDiff[]; open?: boolean }) {
  return (
    <>
      {files.map((f) => (
        <details key={f.path} open={open}>
          <summary>
            <code>{f.path}</code> <span className="diff-add">+{f.added}</span> <span className="diff-del">−{f.removed}</span>
          </summary>
          <pre className="code diff" tabIndex={0} aria-label={`Différences dans ${f.path}`}>
            {compact(f.lines).map((l, i) =>
              l === null ? (
                <span key={i} className="diff-gap">⋯{'\n'}</span>
              ) : (
                <span key={i} className={l.op === '+' ? 'diff-add' : l.op === '-' ? 'diff-del' : undefined}>{`${l.op} ${l.text}\n`}</span>
              ),
            )}
          </pre>
        </details>
      ))}
    </>
  );
}
