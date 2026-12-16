# @eco/runtime — Forge Runtime

Exécuter le code d'un projet **en sécurité** : hors de la page, sans réseau, sans écriture, avec des
limites, un arrêt forcé, une approbation à chaque lancement et un journal.

> **En clair** : quand vous cliquez sur « ▶ Lancer les tests », Forge ne fait pas tourner votre code
> dans sa propre fenêtre. Il démarre un petit moteur JavaScript enfermé dans une « boîte » (un worker),
> lui donne une **copie** de vos fichiers, et le détruit à la fin, ou dès qu'il dépasse ses limites.
> Dans cette boîte, Internet, vos fichiers et le système n'existent tout simplement pas.

## Fichiers

| Fichier | Rôle |
|---|---|
| `src/job.ts` | Types : travail, limites (par défaut, plafonds, minimums), lignes de journal, résultats |
| `src/runtime.ts` | `Runtime` : vérifie la demande, demande `system.exec` à Forge Control, surveille (arrêt forcé), journalise |
| `src/backends.ts` | Moteurs : `workerBackend` (un worker par exécution, application) et `inlineBackend` (tests automatisés) |
| `src/sandbox.ts` | Le moteur isolé : QuickJS en WebAssembly, limites, chargement des modules du projet |
| `src/modules.ts` | Résolution des imports (fichiers du projet seulement), TypeScript → JavaScript (sucrase) |
| `src/harness.ts` | Code exécuté dans le moteur : `console`, module de tests compatible Vitest |
| `src/worker.ts` | Point d'entrée du worker (importé par `apps/forge-web/src/runtime/sandbox.worker.ts`) |

## Utilisation

```ts
import { Runtime, workerBackend } from '@eco/runtime';

const runtime = new Runtime({
  gate,                                   // Forge Control : system.exec est toujours demandé
  backend: workerBackend(() => new Worker(new URL('./sandbox.worker.ts', import.meta.url), { type: 'module' })),
  journal: storage,                       // facultatif : 100 dernières exécutions, sans code ni sortie
});

const run = await runtime.run({ projectId, kind: 'tests', entries: ['src/a.test.ts'], files });
run.subscribe(() => afficher(run.logs, run.tests));
const result = await run.result;          // ok | passed | failed | error | timeout | memory | output-limit | stopped
run.stop();                               // arrêt forcé : le worker est détruit
```

## Garanties (vérifiées par `test/runtime.test.ts`)

- Aucune API réseau, stockage, DOM, minuterie, processus ou Tauri dans le moteur.
- Imports d'adresses, de modules du système (`node:fs`…), de paquets externes, de chemins absolus ou hors du projet : refusés.
- `network: 'allowlist'` et `fs: 'project-rw'` : refusés avant toute demande d'approbation.
- Boucle infinie, mémoire, récursion, sortie excessive, promesse jamais résolue : arrêtées avec un message clair.
- Le moteur ne peut pas fabriquer de faux résultats de tests ni relancer les tests.
- Chaque exécution repart de zéro (nouveau worker, nouveau moteur).

## Limites connues

- Seul JavaScript/TypeScript s'exécute (pas de processus natif : reporté, voir `docs/DECISIONS.md` ADR-049).
- Pas de paquets npm dans le code exécuté, pas de minuteries, pas de réseau.
- Le module de tests couvre le sous-ensemble courant de Vitest (`describe`, `it`/`test`, `expect`, hooks `beforeEach`/`afterEach`, `skip`) ; pas de simulations (`vi.fn`) ni d'instantanés.
