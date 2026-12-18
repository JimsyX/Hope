# Feuille de route de Forge

_Statut : **approuvée** · Règle : **un seul grand système à la fois**_

## Où en est-on ?

| Phase | État |
|---|---|
| 0 · Audit et documents | ✅ Terminée et approuvée |
| 1 · Hygiène et fondations | ✅ Terminée : S1 corrigée, Vitest 5, pnpm, dossiers réorganisés, `packages/contracts` (Zod, manifeste v2), tests e2e versionnés |
| 2 · Forge Control | ✅ Terminée : `packages/control` (politique, approbations à usage unique, journal chaîné), porte (`Gate`) dans le cœur, fenêtre d'approbation et page Contrôle |
| 3 · Blueprint v1 | ✅ Terminée : schéma, validation en 3 niveaux, migrations de format, JSON Schema publiés (`docs/schemas`), conversion sans perte, onglet Blueprint, `forge.blueprint.json` du dépôt vérifié contre le code |
| 4 · Evolution | ✅ Terminée : `packages/evolution` (préparer à part → vérifier : diff + contrôles de validité et de compatibilité → intégrer avec approbation et sauvegarde → revenir en arrière sans rien effacer), dépôt en base (web) et dépôt Git (desktop), aucun écrasement silencieux ; scénario complet testé sur les deux dépôts et dans l'interface |
| 5 · Desktop Tauri 2 | ✅ Terminée pour Linux (construit, 20 tests Rust, test de fumée, approbation native vérifiée à l'écran) : `apps/forge-desktop` (SQLite, coffre-fort du système, Forge Control en Rust avec fenêtres du système, reprise des données du navigateur). Windows et macOS : construits par la CI (`.github/workflows/ci.yml`) dès sa première exécution |
| 6 · Intelligence Hub | ✅ Terminée : `intelligence/hub` (classification de la sensibilité, politiques par marque et par projet, routeur local d'abord, autorisation de Control pour tout envoi confidentiel), `intelligence/providers` (Ollama, llama.cpp, compatibles OpenAI), `intelligence/agents` (Analyste et Architecte ; les 4 autres déclarés). Desktop : moteurs locaux et IA distantes joints par le backend Rust (clés dans le trousseau, revérification du contenu). Critères vérifiés : tests de routage (une tâche confidentielle ne sort jamais sans approbation) et réponses réelles d'un modèle local hors ligne (Ollama, navigateur et backend Rust) |
| 7 · Code Studio | ✅ Terminée : `studio/code` (`@eco/code-studio` : brouillon conservé au-dessus d'Evolution, arborescence, recherche, lien fichier ↔ Blueprint ↔ tests, renommer/supprimer/annuler, conflits si la version stable a bougé), contrôles d'Evolution étendus (aucun secret, JSON lisible, cohérence Blueprint ↔ fichiers), éditeurs Monaco (ordinateur et web) et CodeMirror 6 (écrans tactiles) derrière une même interface, chargés à la demande. Critères vérifiés : ouvrir, modifier, comparer, vérifier, proposer et intégrer depuis l'éditeur (Playwright, et dans la vraie fenêtre desktop via WebDriver). « Tester » = contrôles + erreurs de syntaxe : **aucun code n'est exécuté** avant le Runtime isolé (phase 9) |
| 8 · Visual Studio | ✅ Terminée : `studio/visual` (`@eco/visual-studio` : Blueprint → graphe, modifications visuelles → Blueprint, disposition automatique par couche, fichiers de départ, validateur rattaché aux éléments du graphe), onglet « Visuel » (XYFlow, chargé à la demande) qui écrit dans le **même brouillon** que le Code Studio. Critère vérifié : aller-retour visuel → Blueprint → code, cohérent selon le validateur (3 niveaux), puis proposé et intégré (tests unitaires, Playwright avec prototype gelé, vraie fenêtre desktop via WebDriver) |
| 9 · Runtime | ✅ Terminée : `runtime/host` (`@eco/runtime` : code exécuté dans QuickJS compilé en WebAssembly, à l'intérieur d'un worker dédié créé pour une seule exécution ; limites de temps, de mémoire et de sortie ; arrêt forcé par destruction du worker ; imports limités aux fichiers du projet ; approbation `system.exec` à chaque lancement ; journal sans code ni sortie ; tests au format Vitest), onglet « ▶ Exécuter » du Code Studio. Critères vérifiés : tests d'évasion (aucune API réseau, système ou navigateur dans le moteur ; imports d'adresses, de modules du système, de paquets et hors du projet refusés ; écriture et liste d'adresses refusées), boucle infinie, mémoire, récursion et sortie stoppées (tests unitaires, Playwright avec la CSP du desktop, vraie fenêtre desktop avec approbation native). Processus natif restreint : **reporté** (ADR-049) |
| 10 · Sync | ✅ Terminée : `sync/` (`@eco/sync` : horloges de version par appareil, plan sans effet, conflits tranchés par l'humain, fusion des historiques d'Evolution sans perte, sauvegarde avant remplacement et annulation, paquet chiffré AES-256-GCM par mot de passe, secrets détectés et exclus à l'envoi **et** à la réception), page « Synchronisation » de Forge (projets, historiques, brouillons du Code Studio). Pas de serveur : un **paquet** transporté par l'utilisateur (clé USB, dossier partagé, e-mail). Critères vérifiés : aucun écrasement silencieux (tests de conflits : modification des deux côtés, modification locale après le plan, annulation), secrets jamais transmis (exclus du paquet, paquet fabriqué contenant un secret refusé), confidentiels seulement avec accord (tests unitaires, Playwright entre deux appareils, vraie fenêtre desktop : réception avec approbation native, paquet chiffré enregistré par la fenêtre « Enregistrer » du système). Serveur de synchronisation : **reporté** (ADR-054) |
| 11 · Mobile et marques | ✅ Terminée (Android ; iOS préparé) : **Android** — Forge construit en APK depuis le même projet Tauri que l'ordinateur (même interface, backend Rust, SQLite, Control), coffre-fort non disponible sur mobile (refus expliqué), « Enregistrer » via le sélecteur de documents d'Android ; **HOPE** — données dans l'espace `eco:hope` du cerveau commun (anciennes données reprises sans être effacées), plus aucune ressource chargée depuis Internet (S5 : Tailwind, polices, icônes et avatars embarqués), CSP stricte, l'application se lance enfin hors d'AI Studio ; **BOREAL** — première application : ludothèque des jeux créés avec Forge (archive `.forge.json`), données dans `eco:boreal`. Critères vérifiés : données HOPE/BOREAL isolées (tests `tests/brands`, Playwright sur Hope et Boreal), APK construit et analysé (test : arm64 et x86_64 ; version optimisée pour téléphone : arm64, 14,7 Mo, trafic en clair interdit), backend desktop inchangé (tests Rust, test de fumée). **Non vérifié ici** : lancement sur un appareil ou un émulateur (pas d'accélération matérielle dans cet environnement) ; iOS (exige un Mac) |
| 12a · Forge améliore Forge : zones et garde du noyau | ✅ 17/12/2026 : Forge en trois parties (Core, Builder, Lab), carte `forge.zones.json` (Core par défaut), contrôle « Zones » dans Evolution, **Garde du noyau** sur GitHub, tests du dépôt (le Core n'importe pas Builder ; Builder sans appel privilégié), application en version **0.0.1**. Voir [DOGFOODING](DOGFOODING.md). Étapes suivantes : 12b (Forge s'ouvre lui-même), 12c et 12d (Forge Lab), 12e (Builder complet) |
| 12b · Forge ouvre son propre code | ✅ 18/12/2026 : page « Améliorer Forge » ; permission **« Télécharger depuis Internet »** (`net.download`) ; téléchargement limité au dépôt public de Forge (backend Rust sur ordinateur et Android, fenêtre de 10 min après accord), chaque fichier vérifié par son empreinte Git ; seuls Builder et le contexte copiés ; Core en lecture seule (brouillon verrouillé, éditeurs en lecture seule, contrôle « Zones ») ; rien n'est exécuté. Étape suivante : 12c (Forge Lab niveau 1) |
| 12c · Forge Lab, niveau 1 | ✅ 18/12/2026 : paquet Core `@eco/lab` ; six étapes (copie de travail, application, contrôles, fonctionnalités existantes, résultats, autorisation) sans exécuter de code proposé ; permission **« Approuver une amélioration de Forge »** (toujours demandée, humaine seulement) ; `.patch` Git avec empreinte, vérifié par `verify-lab-patch.ts` puis envoyé sur une branche `forge/lab/…`. Étape suivante : 12d (Forge Lab niveau 2 : tests sur GitHub, APK « Forge Lab ») |
| 13a · Interface immersive : langage visuel et navigation | ✅ 18/12/2026 : accueil « Créer », « Atelier » devenu **« Coulisses »** ; rail à gauche sur ordinateur, **onglets en bas** et feuille « Plus » sur téléphone ; **palette d'actions Ctrl K** ; une couleur par produit (Forge, Hope, Boreal), surfaces translucides, icônes dessinées, ambiance animée qui s'arrête d'elle-même (animations réduites, fenêtre cachée, batterie faible, économie de données) ; polices Space Grotesk et Inter **intégrées** (aucune ressource externe). Étapes suivantes : 13b (créer en moins d'une minute), 13c (projet simplifié), 13d (finition et vitesse). Voir ADR-090 à 093 |
| Après 11 · Consolidation | ✅ 16/12/2026 : **APK construit par GitHub Actions** (`android.yml`, signé, vérifié, téléchargeable dans « Actions ») ; **tests d'intégration entre phases** (`tests/integration` : un projet du questionnaire au retour en arrière en passant par le Visual Studio, le Code Studio, le Runtime et Control ; deux appareils synchronisés ; agents et IA ; mises à jour et exécution). Ils ont trouvé et fait corriger **deux défauts de confidentialité** (ADR-073 : données d'un projet confidentiel envoyées à une IA distante sans accord ; ADR-074 : nom d'un projet confidentiel dans un paquet de synchronisation) |

> **En clair** : on construit Forge comme une maison. D'abord les fondations et les règles de sécurité, ensuite les murs (plan de projet, évolution, desktop), puis les pièces (IA, studios, exécution, synchronisation). Chaque étape a des **critères de sortie** : on ne passe à la suivante que quand ils sont vérifiés.

Chaque phase suit la méthode : objectif → architecture → fichiers → technologies → développement progressif → tests → corrections → documentation.

```mermaid
flowchart LR
  P0[0 · Audit & docs] --> P1[1 · Hygiène & fondations]
  P1 --> P2[2 · Control]
  P2 --> P3[3 · Blueprint v1]
  P3 --> P4[4 · Evolution]
  P4 --> P5[5 · Desktop Tauri]
  P5 --> P6[6 · Intelligence Hub]
  P6 --> P7[7 · Code Studio]
  P7 --> P8[8 · Visual Studio]
  P8 --> P9[9 · Runtime]
  P9 --> P10[10 · Sync]
  P10 --> P11[11 · Mobile & marques]
```

| Phase | Objectif | Contenu principal | Critères de sortie |
|---|---|---|---|
| **0 · Audit et documents** | Savoir d'où l'on part et où l'on va | AUDIT et les 8 documents de `docs/` | Documents relus et **approuvés** |
| **1 · Hygiène et fondations** | Repartir sur une base saine | Correction S1 de Hope (clé API) · Vitest 5 · décision pnpm (P-01) · réorganisation des dossiers (P-02, scope `@eco` conservé) · `packages/contracts` avec Zod · `ModuleManifest` v2 | Tous les tests verts · `npm audit` sans faille critique · ancienne et nouvelle interface Forge fonctionnelles · aucune fonctionnalité perdue (test e2e existant toujours vert) |
| **2 · Forge Control** | Personne, ni humain ni IA, ne fait d'action sensible sans autorisation | Permissions, décisions `allow`/`ask`/`deny`, jetons d'approbation, journal d'audit chaîné, Centre d'approbation (interface) | Toute action sensible existante (rollback, installation de module, suppression de projet) passe par Control · tests qui prouvent qu'un appel sans jeton est refusé |
| **3 · Blueprint v1** | Un format de projet universel et vérifiable | Schéma Zod, validateur 3 niveaux, migration depuis le plan actuel, vue « Blueprint » | Les projets existants sont convertis sans perte · JSON Schema publié · tests de validation |
| **4 · Evolution** | Faire évoluer Forge et les projets sans rien casser | Espaces temporaires, Git, comparaison (diff), tests de compatibilité, sauvegarde, rollback, intégration soumise à approbation | Scénario complet testé : proposer → tester → approuver → intégrer → revenir en arrière |
| **5 · Desktop Tauri 2** | Forge devient une vraie application de bureau (**desktop uniquement** ; le mobile fera l'objet d'une validation séparée, décision P-04) | Shell Tauri, Control et stockage en Rust, SQLite, coffre à secrets (trousseau du système), adaptateurs de plateforme | Build Windows, Linux et macOS en CI · les données migrent depuis localStorage · aucune clé dans l'interface |
| **6 · Intelligence Hub** | Une IA hybride, locale d'abord, qui respecte la confidentialité | Adaptateurs Ollama et llama.cpp, adaptateur compatible OpenAI, routeur, politiques, agents Architect et Analyst en premier | Tests de routage : une tâche `confidential` ne sort jamais sans approbation · fonctionne hors ligne avec un modèle local |
| **7 · Code Studio** | Éditer du code dans Forge | Monaco (desktop/web), CodeMirror 6 (mobile), lié au Blueprint, aux tests et à Evolution | Ouvrir, modifier, comparer, tester et proposer une modification depuis l'éditeur |
| **8 · Visual Studio** | Voir et modifier le projet sous forme de graphe | XYFlow construit à partir du Blueprint (`relations`, `components`) ; une modification visuelle devient un correctif du Blueprint | Aller-retour visuel → Blueprint → code cohérent, vérifié par le validateur |
| **9 · Runtime** | Exécuter du code généré en sécurité | Processus isolés avec limites, Web Workers / iframes isolées sur le web, journal, arrêt forcé | Tests d'évasion : accès réseau et fichiers refusés, dépassement de limite stoppé |
| **10 · Sync** | Travailler sur plusieurs appareils | Plan de synchronisation, détection de conflits, résolution assistée, exclusion des secrets | Aucun écrasement silencieux (tests de conflits) · secrets jamais transmis |
| **11 · Mobile et marques** | Forge partout ; HOPE et BOREAL sur les mêmes fondations (le mobile demande d'abord **ta validation séparée**) | Android et iOS via Tauri, migration de Hope dans `brands/hope`, démarrage de BOREAL | Applications mobiles fonctionnelles · données HOPE/BOREAL isolées (tests) |
| **12 · Forge améliore Forge** | Améliorer Forge avec Forge, sans jamais pouvoir toucher son noyau | 12a zones et garde du noyau · 12b Forge s'ouvre lui-même · 12c Forge Lab niveau 1 (contrôles instantanés, proposition `.patch`) · 12d Forge Lab niveau 2 (suite complète sur GitHub, APK « Forge Lab » séparé) · 12e Builder complet (modules, agent Developer, mises à jour) | Toute proposition de Forge qui touche le Core est refusée dans Forge **et** sur GitHub · une amélioration Builder fait le tour complet jusqu'à une nouvelle version |

## Ce qui n'est **pas** prévu tant que ce n'est pas mesuré

- **Turborepo** : seulement si les temps de build deviennent un problème mesuré.
- **Optimisations de performance** : seulement après mesure (profilage, budgets de taille).
- **Moteurs de génération** (musique, vidéo, 3D) : ce sont des modules qui viendront **sur** ces fondations, phase par phase, une fois Control, Evolution et Runtime en place.

## Prérequis matériels connus

| Cible | Besoin |
|---|---|
| Linux desktop | bibliothèques `webkit2gtk-4.1`, `gtk+-3.0`, `libsoup-3.0`, `dbus` (installées par la CI, listées dans `apps/forge-desktop/README.md`) |
| macOS / iOS | un Mac avec Xcode (impossible à compiler depuis Linux) |
| Android | Android SDK et NDK |
| IA locale | Ollama ou llama.cpp sur la machine de l'utilisateur ; un GPU accélère mais n'est pas obligatoire |
