// Garde du noyau (phase 12a, voir docs/DOGFOODING.md).
//
// Exécutée par .github/workflows/core-guard.yml (« pull_request_target ») : ce script, la carte des zones
// et la logique de décision viennent toujours de main, jamais de la demande jugée. Il ne lit que la LISTE
// des fichiers modifiés (API GitHub) : aucun fichier proposé n'est téléchargé ni exécuté.
//
// Les noms de fichiers viennent de la demande : ils ne sont jamais écrits dans le journal (où ils pourraient
// imiter une commande GitHub), seulement dans le résumé, échappés.
import { appendFileSync, readFileSync } from 'node:fs';
import { guardDecision, parseZoneMap, type FileChange, type GuardDecision } from '../../core/src/zones.ts';

interface PullRequestEvent {
  pull_request: {
    number: number;
    changed_files: number;
    user: { login: string };
    head: { ref: string; repo: { full_name: string } | null };
    base: { repo: { full_name: string } };
  };
}

const env = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`variable ${name} manquante`);
  return v;
};

const MAX_PAGES = 30; // l'API GitHub ne liste pas plus de 3 000 fichiers ; au-delà, la liste est incomplète

async function changedFiles(number: number): Promise<FileChange[]> {
  const api = process.env['GITHUB_API_URL'] ?? 'https://api.github.com';
  const out: FileChange[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await fetch(`${api}/repos/${env('GITHUB_REPOSITORY')}/pulls/${number}/files?per_page=100&page=${page}`, {
      headers: { authorization: `Bearer ${env('GITHUB_TOKEN')}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' },
    });
    if (!res.ok) throw new Error(`API GitHub : réponse ${res.status}`);
    const batch = (await res.json()) as { filename: string; previous_filename?: string }[];
    for (const f of batch) out.push(f.previous_filename !== undefined ? { path: f.filename, previousPath: f.previous_filename } : { path: f.filename });
    if (batch.length < 100) break;
  }
  return out;
}

const html = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[\u0000-\u001f\u007f]/g, '�');

function summary(d: GuardDecision, total: number): string {
  const lines = [`## Garde du noyau : ${d.ok ? '✅ acceptée' : '❌ refusée'}`, ''];
  lines.push(d.strict ? '- Demande **venant de Forge** (branche `forge/…`, auteur Forge ou copie du dépôt) : le Core lui est interdit.' : '- Demande de la voie de développement habituelle : le Core peut changer, avec relecture humaine.');
  lines.push(`- ${total} fichier(s) examiné(s), ${d.core.length} dans Forge Core.`);
  for (const p of d.problems) lines.push(`- **${html(p)}**`);
  if (d.core.length) {
    lines.push('', d.strict ? '### Fichiers du Core refusés' : '### Fichiers du Core à relire', '');
    for (const v of d.core.slice(0, 200)) lines.push(`- <code>${html(v.path)}</code> : ${html(v.reason)}`);
    if (d.core.length > 200) lines.push(`- … et ${d.core.length - 200} autre(s)`);
  }
  return `${lines.join('\n')}\n`;
}

async function main(): Promise<void> {
  const event = JSON.parse(readFileSync(env('GITHUB_EVENT_PATH'), 'utf8')) as PullRequestEvent;
  const pr = event.pull_request;
  const map = parseZoneMap(JSON.parse(readFileSync('forge.zones.json', 'utf8')));
  const files = await changedFiles(pr.number);
  const decision = guardDecision(
    map,
    { headRef: pr.head.ref, author: pr.user.login, fromFork: !pr.head.repo || pr.head.repo.full_name !== pr.base.repo.full_name, changedFiles: pr.changed_files },
    files,
  );
  const out = process.env['GITHUB_STEP_SUMMARY'];
  if (out) appendFileSync(out, summary(decision, files.length));
  console.log(`Garde du noyau : ${files.length} fichier(s), ${decision.core.length} dans le Core, demande ${decision.strict ? 'venant de Forge' : 'habituelle'}.`);
  if (!decision.ok) {
    console.log('::error title=Garde du noyau::Cette demande venant de Forge modifie Forge Core (ou sa liste de fichiers est incomplète). Détail dans le résumé de l’exécution.');
    process.exitCode = 1;
  } else if (decision.core.length) {
    console.log('::notice title=Garde du noyau::Cette demande modifie Forge Core : relecture humaine attentive avant de fusionner.');
  }
}

main().catch((e: unknown) => {
  // Au moindre doute (carte invalide, API indisponible), la garde refuse.
  console.log(`::error title=Garde du noyau::Vérification impossible, demande refusée par prudence : ${html(String((e as Error).message ?? e))}`);
  process.exitCode = 1;
});
