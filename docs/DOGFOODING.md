# Forge améliore Forge (dogfooding)

_Phase 12 · Statut : **12a terminée** (zones et garde du noyau) · Décisions D-1 à D-6 approuvées le 17/12/2026 · Voir aussi : [SECURITY](SECURITY.md), [DECISIONS](DECISIONS.md) (ADR-076 à ADR-080)_

> **En clair** : Forge peut maintenant savoir quelles parties de lui-même il a le droit d'améliorer. Ses outils de création (**Builder**) peuvent l'être, toujours avec ton accord. Son noyau (**Core**) ne peut jamais l'être depuis Forge : il n'évolue que par la voie de développement habituelle (toi et Claude Code). Entre les deux, **Forge Lab** est l'arbitre qui éprouve chaque amélioration avant de te la présenter ; comme un arbitre, il est protégé.

## 1. Les trois parties de Forge

| Partie | Rôle | Forge peut-il la modifier ? |
|---|---|---|
| **Forge Core** | Le moteur principal, la gestion des modules, les mécanismes de sécurité, le système de sauvegardes, le gestionnaire des versions | **Jamais** |
| **Forge Builder** | Créer des modules, modifier des fonctionnalités, générer du code, tester des améliorations (en les envoyant au Lab), préparer des mises à jour | Oui, par une proposition éprouvée par le Lab et approuvée par toi |
| **Forge Lab** | 1. créer une copie de travail · 2. appliquer l'amélioration · 3. exécuter les tests · 4. vérifier que l'existant fonctionne encore · 5. présenter les résultats · 6. attendre ton autorisation | **Non** : le moteur du Lab est protégé comme le Core (seul l'écran des résultats pourra être amélioré) |

## 2. La carte des zones : `forge.zones.json`

La carte est à la racine du dépôt ; elle fait elle-même partie du Core. Sa logique est dans `core/src/zones.ts` (sans aucune dépendance).

- **Tout est Core par défaut.** Seuls les chemins listés dans `builder` sont Builder. Un nouveau dossier, un fichier inconnu, Hope ou Boreal : Core.
- **`builder`** : `dossier/` (tout son contenu) ou un chemin exact. La casse compte : `Studio/code/` n'est pas `studio/code/`.
- **`protect`** : toujours Core, même dans un dossier Builder (`chemin exact`, `dossier/` ou `**/nom` à n'importe quelle profondeur). La comparaison **ignore la casse** : un fichier `security.md` ne peut pas remplacer `SECURITY.md` sur un disque qui ne distingue pas les majuscules (macOS, Windows).
- **Chemins mal formés** (absolu, `..`, `.`, segment vide, barre oblique inverse, caractère de contrôle, point ou espace final, dossier `.git`) : Core.
- **Renommage** : l'ancien et le nouveau chemin doivent être Builder.

**Classement actuel** (vérifié par `tests/zones/repo-zones.test.ts`) :

| Zone | Contenu |
|---|---|
| Builder | Écrans de l'interface (`views/`, `components/`, `editor/`, `App.tsx`, `main.tsx`, `router.ts`, `styles.css`), Code Studio, Visual Studio, agents IA, domaine Forge (questionnaire, catalogues, modèles de projets), `modules/` (futurs modules), documents d'architecture, de feuille de route, de technologies et de conventions |
| Core (protégé dans Builder) | Fenêtre d'approbation, affichage des différences, pages Contrôle, Hub IA, Synchronisation et Mises à jour (l'humain s'y fie pour décider) ; identité et outils des agents (`roles.ts`, `toolbox.ts`) ; `forge-domain/src/index.ts` (il transmet la garde au noyau, qui sans elle laisserait tout passer) ; tous les `package.json`, `tsconfig.json`, configurations de Vite, Vitest et Playwright, `.npmrc` (dépendances et outils) |
| Core | Tout le reste : `core/`, `packages/contracts`, `control`, `evolution`, `blueprint`, `sync/`, `runtime/`, `intelligence/hub` et `providers`, le backend Rust, le branchement de la sécurité dans l'interface (`control.ts`, `desktop.ts`, `platform.ts`, `forge.ts`, `evolution.ts`, `intelligence.ts`, `sync*.ts`, `runtime/`), les tests transversaux (`tests/`), `.github/`, les scripts de signature, le lockfile, `forge.blueprint.json`, `SECURITY.md`, `DECISIONS.md`, Hope et Boreal |

## 3. Protection du noyau en trois couches

1. **Dans Forge** : le contrôle « Zones (noyau protégé) » d'Evolution (`zonesCheck`). Pour le projet « Forge » (étape 12b), un fichier Core ajouté, modifié ou supprimé est une **erreur bloquante**, que l'auteur soit un agent ou toi. Il n'existe pas de bouton « forcer » (D-2).
2. **Sur GitHub** : la **Garde du noyau** (`.github/workflows/core-guard.yml`). Une demande de fusion venant de Forge (branche `forge/…`, auteur listé dans `guard.forgeAuthors`, ou copie du dépôt) qui touche le Core est **refusée**. Les autres demandes passent, avec la liste des fichiers Core à relire.
   - Elle tourne en `pull_request_target` : le fichier de la garde, la carte et la logique viennent **toujours de `main`**. Une demande ne peut donc pas affaiblir la garde qui la juge.
   - Elle ne lit que la **liste** des fichiers (API GitHub) : le code proposé n'est ni récupéré ni exécuté, aucune dépendance n'est installée, permissions en lecture seule.
   - Au moindre doute (carte invalide, API indisponible, liste de plus de 3 000 fichiers), elle **refuse**.
   - Les noms de fichiers ne sont jamais écrits dans le journal (un nom piégé pourrait y imiter une commande GitHub), seulement dans le résumé, échappés.
3. **Dans le code** (tests de `tests/zones`) :
   - le code **exécuté** du Core n'importe jamais Builder (ses tests peuvent lire Builder : l'arbitre inspecte le joueur, jamais l'inverse) ;
   - le code Builder ne contient aucun appel privilégié : décider d'une approbation, changer une règle, consommer une autorisation, parler au nom de l'humain, appeler directement le backend du système, exécuter du texte comme du code.

## 4. Limites connues (honnêtement)

- **Dans la page web, tout le code partage le même contexte.** Un code Builder malveillant et habilement déguisé pourrait contourner la recherche d'appels privilégiés, qui n'est qu'un filet. Les vraies garanties restent : la Garde du noyau, la relecture humaine sur GitHub, et sur ordinateur et Android, Control appliqué en Rust (Core).
- **Avant que Forge puisse pousser lui-même une branche (12d)** : une construction déclenchée par l'envoi d'une branche utilise le fichier de workflow **de cette branche**, avec accès aux secrets du dépôt. Les secrets de signature seront donc d'abord déplacés dans un **environnement GitHub réservé à `main`**, et les branches `forge/…` ne construiront que l'application séparée « Forge Lab », jamais signée avec la clé permanente (D-6). Tant que ce n'est pas fait, Forge ne reçoit aucun moyen d'écrire sur GitHub (D-5).
- **Le Blueprint du dépôt** (`forge.blueprint.json`) reste Core pour l'instant : son numéro de version relève du gestionnaire des versions. La façon dont Builder décrira ses ajouts sera décidée en 12b.

## 5. La boucle d'amélioration et les étapes

1. Ouvrir « Forge » dans Forge (le code de `main` à un commit précis) — **12b**.
2. Modifier avec les outils de Builder ; le contrôle des zones s'applique — **12b**.
3. Forge Lab, niveau 1 : copie de travail, contrôles instantanés (zones, syntaxe, Blueprint, compatibilité), rapport, autorisation, proposition exportée en `.patch` que tu transmets à Claude Code — **12c**.
4. Forge Lab, niveau 2 : branche `forge/lab/…`, suite complète sur GitHub (machines jetables et isolées : le code proposé ne s'exécute jamais chez toi), comparaison avec `main` (un test qui passait et échoue bloque ; un test supprimé ou désactivé est signalé), APK « Forge Lab » installé à côté de Forge — **12d**.
5. Builder complet : création de modules dans `modules/`, agent Developer, préparation des mises à jour — **12e**.

L'intégration finale reste la fusion sur GitHub, par toi : la Garde du noyau et les tests sont exigés.

## 6. Version

L'application est en **0.0.1** (D-3). Les mises à jour Android ne dépendent pas de ce numéro (numéro de construction + 1000, toujours croissant). Le numéro de version est Core : une proposition de Forge ne peut pas le changer.

## 7. Activer la protection de `main` (D-4)

À faire **après la fusion** de la phase 12a : la Garde du noyau n'apparaît dans la liste des vérifications qu'après avoir tourné une première fois sur une demande de fusion.

1. Sur GitHub : **Settings → Rules → Rulesets → New ruleset → New branch ruleset**.
2. Nom : `Protection de main` · Enforcement status : **Active** · Target branches : **Add target → Include default branch**.
3. Cocher :
   - **Restrict deletions** et **Block force pushes** ;
   - **Require a pull request before merging** (nombre d'approbations : **0**, tu travailles seul) ;
   - **Require status checks to pass** → **Add checks** : `Garde du noyau` et `Web · types, tests, build, parcours complets`.
4. **Create**.

Les vérifications « Desktop » peuvent être ajoutées aussi (plus longues) ; « APK Android » non, car elle ne tourne pas quand seule la documentation change.
