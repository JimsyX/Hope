import { matchesPath, unitTestPatterns } from '@eco/code-studio';
import { BLUEPRINT_FILE } from '@eco/evolution';
import { DEFAULT_LIMITS, type JournalEntry, type LogLine, type RunHandle, type RunKind, type RunStatus } from '@eco/runtime';
import { useEffect, useMemo, useState } from 'react';
import { loadRuntime } from '../runtime/index.ts';
import { explain } from './Draft.tsx';
import { Badge } from './ui.tsx';

/** Ce que le Runtime garantit, affiché avant chaque lancement (mêmes valeurs que la demande d'approbation). */
const LIMITS_TEXT = `Temps : ${DEFAULT_LIMITS.wallMs / 1000} s · Mémoire : ${DEFAULT_LIMITS.memoryMb} Mo · Sortie : ${DEFAULT_LIMITS.outputKb} Ko · Réseau : aucun · Fichiers : copie en lecture seule`;

const TONE: Record<RunStatus, ['ok' | 'warn' | 'danger' | 'info' | 'neutral', string]> = {
  ok: ['ok', 'Terminé'],
  passed: ['ok', 'Tests réussis'],
  failed: ['danger', 'Tests en échec'],
  error: ['danger', 'Erreur'],
  timeout: ['warn', 'Temps dépassé'],
  memory: ['warn', 'Mémoire dépassée'],
  'output-limit': ['warn', 'Sortie trop longue'],
  stopped: ['neutral', 'Arrêté'],
};
const LOG_ICON: Record<LogLine['level'], string> = { log: '›', info: 'ℹ', warn: '⚠', error: '✖', debug: '·', system: '⚙' };
const runnable = (path: string) => /\.(m?[jt]sx?|cts)$/.test(path) && !path.endsWith('.d.ts');

/**
 * Panneau « Exécuter » du Code Studio : lance les tests ou un fichier du **brouillon** dans le
 * Runtime isolé. Chaque lancement demande une approbation (Forge Control, `system.exec`).
 */
export function RunPanel({ projectId, files, path }: { projectId: string; files: Record<string, string>; path: string }) {
  const [handle, setHandle] = useState<RunHandle>();
  const [waiting, setWaiting] = useState(false);
  const [message, setMessage] = useState<string>();
  const [history, setHistory] = useState<JournalEntry[]>([]);
  const [isolation, setIsolation] = useState<string>();
  const [, setTick] = useState(0);

  const tests = useMemo(() => {
    const patterns = unitTestPatterns(files[BLUEPRINT_FILE]);
    const code = Object.keys(files).filter(runnable).sort();
    const declared = patterns.length ? code.filter((p) => patterns.some((pattern) => matchesPath(pattern, p))) : [];
    return declared.length ? declared : code.filter((p) => /\.(test|spec)\.(m?[jt]sx?)$/.test(p));
  }, [files]);

  const refreshHistory = () =>
    void loadRuntime()
      .then(async (rt) => {
        setIsolation(rt.isolation);
        setHistory((await rt.journal()).filter((e) => e.projectId === projectId).slice(0, 10));
      })
      .catch((e: unknown) => setMessage(`Runtime indisponible : ${explain(e)}`));
  useEffect(refreshHistory, [projectId]);

  useEffect(() => {
    if (!handle) return;
    const off = handle.subscribe(() => setTick((t) => t + 1));
    void handle.result.then(() => {
      setTick((t) => t + 1);
      refreshHistory();
    });
    return () => void off();
  }, [handle]);

  async function launch(kind: RunKind, entries: string[], label: string) {
    setMessage(undefined);
    setWaiting(true);
    try {
      const rt = await loadRuntime();
      // Le brouillon tel qu'il est maintenant : une copie, le code exécuté ne peut pas la modifier.
      setHandle(await rt.run({ projectId, kind, entries, files, label }));
    } catch (e) {
      setMessage(`Rien n’a été exécuté : ${explain(e)}`);
    } finally {
      setWaiting(false);
    }
  }

  const running = handle && !handle.finished;
  const result = handle?.finished;
  const logs = handle?.logs ?? [];
  const shown = logs.length > 500 ? logs.slice(-500) : logs;

  return (
    <div aria-label="Exécution isolée">
      <p className="muted">
        Le code du brouillon s’exécute <strong>hors de Forge</strong>, dans un moteur isolé{isolation ? ` (${isolation})` : ''} : pas de réseau,
        pas d’accès à vos fichiers ni à vos clés, et un arrêt forcé au-delà des limites. Chaque lancement vous est demandé.
      </p>
      <p className="muted"><small>{LIMITS_TEXT}</small></p>
      <div className="row">
        <button className="btn" disabled={waiting || !!running || !tests.length} onClick={() => void launch('tests', tests, `Tests (${tests.length} fichier(s))`)}>
          ▶ Lancer les tests{tests.length ? ` (${tests.length})` : ''}
        </button>
        <button className="btn" disabled={waiting || !!running || !runnable(path) || !(path in files)} onClick={() => void launch('script', [path], path)}>
          ▶ Exécuter ce fichier
        </button>
        {running && <button className="btn btn-danger" onClick={() => handle.stop()}>■ Arrêter</button>}
      </div>
      {!tests.length && <p className="muted"><small>Aucun fichier de tests : nommez-les <code>*.test.ts</code> ou déclarez une suite « unit » dans le Blueprint.</small></p>}
      {waiting && <p className="muted" role="status">En attente de votre approbation…</p>}
      {message && <p className="muted" role="alert">{message}</p>}

      {handle && (
        <>
          <p>
            <strong>{handle.request.label}</strong>{' '}
            {result ? <Badge tone={TONE[result.status][0]}>{TONE[result.status][1]}</Badge> : <Badge tone="info">En cours…</Badge>}
            {result && <span className="muted"> · {result.durationMs} ms</span>}
          </p>
          {handle.tests.length > 0 && (
            <table className="run-tests" aria-label="Résultats des tests">
              <tbody>
                {handle.tests.map((t, i) => (
                  <tr key={i} className={`run-${t.status}`}>
                    <td>{t.status === 'passed' ? '✅' : t.status === 'skipped' ? '⏭️' : '❌'}</td>
                    <td><code>{t.file}</code></td>
                    <td>{t.name}{t.error && <div className="run-error">{t.error}</div>}</td>
                    <td className="muted">{t.durationMs} ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <ol className="run-log" aria-label="Journal d’exécution">
            {shown.map((l, i) => (
              <li key={i} className={`lvl-${l.level}`}>
                <span aria-hidden>{LOG_ICON[l.level]}</span> {l.text}
              </li>
            ))}
          </ol>
        </>
      )}

      {history.length > 0 && (
        <details>
          <summary>Historique des exécutions ({history.length})</summary>
          <ul className="issues" aria-label="Historique des exécutions">
            {history.map((h) => (
              <li key={h.id}>
                <Badge tone={TONE[h.status][0]}>{TONE[h.status][1]}</Badge> {h.label}{' '}
                <span className="muted">
                  · {new Date(h.at).toLocaleString('fr-FR')} · {h.durationMs} ms
                  {h.kind === 'tests' && ` · ${h.tests.passed} réussi(s), ${h.tests.failed} échec(s)`}
                </span>
              </li>
            ))}
          </ul>
          <p className="muted"><small>Le journal garde ce qui s’est passé, jamais le code ni la sortie.</small></p>
        </details>
      )}
    </div>
  );
}
