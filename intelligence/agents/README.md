# @eco/ai-agents — agents spécialisés

Un agent = **instructions** + **outils permis** + **permissions maximales** (`AGENTS`). Il reçoit une
boîte à outils (`toolbox`) limitée à son rôle, avec son identité et son projet imposés. Aucun agent
n'a d'outil pour intégrer : il **propose**, vous **décidez** (onglet Blueprint, Forge Control).

| Agent | État | Ce qu'il fait |
|---|---|---|
| 🔎 Analyste | actif | `runAnalyst` : rapport déterministe (objectifs, fonctionnalités, tests, risques) et, si demandé, un résumé par l'IA. Lecture seule. |
| 📐 Architecte | actif | `suggestFixes` / `proposeFix` : améliorations sûres sans IA. `designFromGoal` : à partir d'un objectif, l'IA propose des fonctionnalités ; la réponse est validée (format, secrets, Blueprint) puis préparée dans Evolution. |
| Développeur, Testeur, Optimiseur, Mainteneur | prévus | activés avec le Runtime isolé (phase 8) |

Test avec un vrai modèle : `OLLAMA_TEST_URL=http://127.0.0.1:11434 pnpm test`.
