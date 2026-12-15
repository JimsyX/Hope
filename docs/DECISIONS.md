# Registre des décisions (ADR)

> **En clair** : chaque choix important est noté ici avec sa raison. Plus tard, on sait **pourquoi** les choses sont comme elles sont, et on peut changer d'avis en connaissance de cause.

Statuts : ✅ **Acceptée** · 🟡 **Proposée** (attend ton approbation) · ⛔ **Remplacée**

## Décisions déjà en place

| ID | Décision | Raison | Statut |
|---|---|---|---|
| ADR-001 | Monorepo avec **npm workspaces** | Simple, aucun outil à installer ; partage du cœur entre Forge, Hope et Boreal | ✅ (peut être remplacée par P-01) |
| ADR-002 | Cœur **sans aucune dépendance** | Léger, portable (web, desktop, mobile), indépendant des interfaces et des IA | ✅ |
| ADR-003 | Modules **chargés à la demande**, manifestes séparés du code | Démarrage rapide ; la liste des modules est connue sans charger leur code | ✅ |
| ADR-004 | Résolution **déterministe d'abord** : règles → connaissances → heuristiques → IA | Réponses rapides, gratuites, explicables ; IA en dernier recours | ✅ (complétée par P-09) |
| ADR-005 | Routeur par **hash** et CSS **sans framework** | Fonctionne sans serveur ni configuration ; aucune dépendance de style | ✅ |
| ADR-006 | Persistance dans **localStorage** avec versions et migrations | Suffisant pour le prototype web | ✅ (temporaire : SQLite en phase 5) |
| ADR-007 | Application Hope existante **déplacée** dans `apps/hope` sans modification de son code | Ne rien casser ; la migrer plus tard en connaissance de cause | ✅ |

## Décisions proposées (à approuver)

### P-01 · Passer de npm à pnpm
- **Pourquoi** : pnpm est plus strict (un paquet ne peut utiliser que ce qu'il déclare), plus rapide et plus économe en disque. Il est déjà installé.
- **Coût** : nouvelle commande (`pnpm` au lieu de `npm`), régénération du fichier de verrouillage.
- **Alternative** : rester sur npm (fonctionne aujourd'hui).

### P-02 · Réorganiser les dossiers selon le plan cible et renommer le scope `@eco` → `@forge`
- **Pourquoi** : aligner le dépôt sur la structure demandée (`core/`, `intelligence/`, `studio/`, `runtime/`, `sync/`, `brands/`…).
- **Coût** : déplacement de fichiers (historique Git conservé), mise à jour des imports.
- **Alternative** : garder `packages/` et `@eco` ; seulement ajouter les nouveaux dossiers.

### P-03 · Zod pour les contrats
- **Pourquoi** : validation à l'exécution + types TypeScript + JSON Schema à partir d'une seule définition.
- **Limite** : uniquement dans `packages/contracts`. Le cœur reste sans dépendance.

### P-04 · Tauri 2 comme application desktop puis mobile
- **Pourquoi** : stack demandée ; applications légères ; backend Rust pour la sécurité (Control, secrets, Runtime).
- **Contrainte** : iOS et macOS se compilent sur un Mac ; Linux a besoin de bibliothèques système.

### P-05 · Monaco pour le Code Studio, CodeMirror 6 en solution mobile
- **Pourquoi** : Monaco est le plus complet sur desktop, mais il n'est pas pris en charge sur mobile ; une interface `CodeEditor` commune cache la différence.

### P-06 · Mise à jour vers Vitest 5
- **Pourquoi** : corrige 3 failles signalées par `npm audit` (outils de développement uniquement, pas l'application livrée).

### P-07 · Corriger l'exposition de la clé API dans Hope (S1)
- **Pourquoi** : la clé Gemini est aujourd'hui insérée dans le code envoyé au navigateur : n'importe qui peut la lire.
- **Proposition** : retirer la clé du code client ; passer les appels par un relais serveur (web) ou par le backend Rust avec le trousseau du système (desktop). Si la clé a déjà été publiée, la **révoquer**.
- **Effet visible** : l'assistant IA de Hope ne fonctionnera plus en web pur tant que le relais n'existe pas.

### P-08 · Git comme base d'Evolution
- **Pourquoi** : historique, comparaisons, branches et retours en arrière, standards et éprouvés.
- **Web** : historique stocké dans la base, exportable vers Git.

### P-09 · Concilier « IA en dernier recours » et l'IA hybride
- **Proposition** : on garde l'ordre déterministe d'abord (ADR-004). Quand l'IA est nécessaire, l'Intelligence Hub choisit le moteur (local d'abord, puis cloud selon le mode et la confidentialité).
- **Changement de positionnement** : Forge, d'abord pensé comme « sans code », devient **hybride** : sans code (questionnaire, Visual Studio) **et** avec code (Code Studio). Hope passe de « bien-être » à « bien-être, outils personnels et technologies d'IA ».

### P-10 · Vérification des permissions côté backend
- **Pourquoi** : une vérification dans l'interface peut être contournée. Control s'exécute en Rust (desktop/mobile) ou sur un serveur (web). L'interface et l'IA ne font que **demander**.
- **Conséquence** : en web pur, sans serveur, les actions sensibles (déploiement, IA cloud avec données confidentielles) sont désactivées.

## Modèle pour une nouvelle décision

```md
### ADR-0XX · Titre
- Contexte : …
- Décision : …
- Alternatives étudiées : …
- Conséquences : …
- Statut : proposée | acceptée | remplacée par ADR-0YY
```
