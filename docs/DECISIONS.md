# Registre des décisions (ADR)

> **En clair** : chaque choix important est noté ici avec sa raison. Plus tard, on sait **pourquoi** les choses sont comme elles sont, et on peut changer d'avis en connaissance de cause.

Statuts : ✅ **Acceptée** · 🟡 **Proposée** (attend ton approbation) · ⛔ **Remplacée**

## Décisions déjà en place

| ID | Décision | Raison | Statut |
|---|---|---|---|
| ADR-001 | Monorepo avec **npm workspaces** | Simple, aucun outil à installer ; partage du cœur entre Forge, Hope et Boreal | ⛔ remplacée par P-01 (pnpm) |
| ADR-002 | Cœur **sans aucune dépendance** | Léger, portable (web, desktop, mobile), indépendant des interfaces et des IA | ✅ |
| ADR-003 | Modules **chargés à la demande**, manifestes séparés du code | Démarrage rapide ; la liste des modules est connue sans charger leur code | ✅ |
| ADR-004 | Résolution **déterministe d'abord** : règles → connaissances → heuristiques → IA | Réponses rapides, gratuites, explicables ; IA en dernier recours | ✅ (complétée par P-09) |
| ADR-005 | Routeur par **hash** et CSS **sans framework** | Fonctionne sans serveur ni configuration ; aucune dépendance de style | ✅ |
| ADR-006 | Persistance dans **localStorage** avec versions et migrations | Suffisant pour le prototype web | ✅ (temporaire : SQLite en phase 5) |
| ADR-007 | Application Hope existante **déplacée** dans `apps/hope` sans modification de son code | Ne rien casser ; la migrer plus tard en connaissance de cause | ✅ |

## Décisions de la mission 1 (approuvées le 2026-12-15)

| ID | Décision | Statut | Réalisation |
|---|---|---|---|
| P-01 | pnpm | ✅ Acceptée | ✅ Faite |
| P-02 | Réorganisation des dossiers | ✅ Acceptée **avec conditions** : préserver imports, fonctionnalités et historique | ✅ Faite (dossiers) · scope `@eco` **conservé** |
| P-03 | Zod pour les contrats | ✅ Acceptée | ✅ Faite (`packages/contracts`) |
| P-04 | Tauri 2 | ✅ Acceptée **avec condition** : desktop d'abord, mobile validé séparément | ✅ Phase 5 (desktop : `apps/forge-desktop`) ; mobile validé par la propriétaire (« lance la phase 11 ») : Android en phase 11 (même projet), iOS préparé |
| P-05 | Monaco + CodeMirror mobile | ✅ Acceptée | ✅ Phase 7 (`studio/code`, éditeurs dans `apps/forge-web/src/editor`) |
| P-06 | Vitest 5 | ✅ Acceptée **avec condition** : vérifier la compatibilité, conserver les 34 tests | ✅ Faite (34 tests d'origine conservés) |
| P-07 | Clé Gemini de Hope | ✅ Acceptée | ✅ Fuite corrigée · historique vérifié · révocation : **à faire par toi** |
| P-08 | Git pour Evolution | ✅ Acceptée | ✅ Phase 4 (`GitRepository` ; historique en base sur le web) |
| P-09 | Déterministe d'abord + IA hybride | ✅ Acceptée | ⏳ Phase 6 |
| P-10 | Permissions vérifiées au backend | ✅ Acceptée | ✅ Phase 2 (TypeScript) et phase 5 (Rust, desktop) |

Détail de chaque décision, tel que proposé :

### P-01 · Passer de npm à pnpm
- **Pourquoi** : pnpm est plus strict (un paquet ne peut utiliser que ce qu'il déclare), plus rapide et plus économe en disque. Il est déjà installé.
- **Coût** : nouvelle commande (`pnpm` au lieu de `npm`), régénération du fichier de verrouillage.
- **Alternative** : rester sur npm (fonctionne aujourd'hui).

### P-02 · Réorganiser les dossiers selon le plan cible et renommer le scope `@eco` → `@forge`
- **Pourquoi** : aligner le dépôt sur la structure demandée (`core/`, `intelligence/`, `studio/`, `runtime/`, `sync/`, `brands/`…).
- **Coût** : déplacement de fichiers (historique Git conservé), mise à jour des imports.
- **Alternative** : garder `packages/` et `@eco` ; seulement ajouter les nouveaux dossiers.
- **Réalisé** : déplacements uniquement, avec `git mv`. Pour **préserver les imports**, le renommage `@eco` → `@forge` n'a **pas** été fait : il modifierait chaque import. Il pourra faire l'objet d'une décision séparée.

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

## Décisions prises pendant la réalisation

| ID | Décision | Raison | Statut |
|---|---|---|---|
| ADR-008 | Hope : relais IA côté serveur (plugin Vite, dev et preview) | Corrige S1 sans perdre les fonctions IA ; relais limité à la machine locale, même origine, modèles et options autorisés | ✅ |
| ADR-009 | Le build statique de Hope n'a pas de relais | Publier Hope en ligne demandera un vrai relais serveur (avec Control, phase 2+) | ✅ |
| ADR-010 | `@playwright/test` épinglé en 1.63.0 | Correspond au navigateur installé ; mise à jour volontaire, jamais implicite | ✅ |
| ADR-011 | Scripts d'installation : seul `esbuild` autorisé | Politique de pnpm 10 ; ceux de `@google/genai` et `protobufjs` sont examinés et inutiles | ✅ |
| ADR-012 | Manifeste v2 : champs inconnus refusés, migration v1 → v2 prudente (aucune permission, web uniquement) | Aucune permission ne peut se cacher ; on ne suppose jamais qu'un module marche sur une plateforme non vérifiée | ✅ |
| ADR-013 | Le cœur ne dépend pas de Control : il reçoit une porte (`Gate`) | Le cœur reste indépendant (principe 1) ; une autre implémentation (Rust, serveur) peut prendre le relais sans toucher au cœur | ✅ |
| ADR-014 | Toute action inconnue de Control est refusée | Échouer en sécurité : une action nouvelle doit être ajoutée explicitement à la politique | ✅ |
| ADR-015 | Empreintes SHA-256 du journal calculées en TypeScript pur | `crypto.subtle` n'existe qu'en contexte sécurisé (HTTPS/localhost) ; vérifié contre Node | ✅ |
| ADR-016 | Plusieurs mises à jour = une seule approbation (`applyMany`) | Une demande lisible plutôt qu'une série de fenêtres ; chaque élément reste détaillé | ✅ |
| ADR-017 | Control chargé à la demande dans l'interface | Démarrage inchangé (+2 Ko) ; Control et Zod forment un fichier séparé | ✅ |
| ADR-018 | Le dépôt a son propre `forge.blueprint.json`, vérifié par les tests | Preuve continue que le Blueprint reste cohérent avec le code ; un écart fait échouer les tests | ✅ |
| ADR-019 | Les extensions du Blueprint passent par des champs `x-…` ; le plan du questionnaire est conservé dans `x-intake` | Format strict (pas de faute de frappe silencieuse) mais extensible ; conversion sans perte | ✅ |
| ADR-020 | Détection des secrets dans le cœur (`core/src/secrets.ts`), partagée par Control et Blueprint | Une seule définition ; une référence `secret://` n'est jamais prise pour un secret | ✅ |
| ADR-021 | Evolution repose sur un port `Repository` à deux implémentations : en base (web) et Git (desktop, outils) | Même cycle partout ; sur desktop, l'historique est un vrai dépôt Git lisible avec les outils habituels (P-08) | ✅ |
| ADR-022 | Le dépôt Git est piloté par les commandes de « plomberie » (`hash-object`, `write-tree`, `commit-tree`, `update-ref` conditionnel) | Aucun dossier de travail à salir, aucune dépendance ajoutée ; `update-ref` conditionnel empêche tout écrasement silencieux | ✅ |
| ADR-023 | Une intégration demande une autorisation par type d'action touchée (modifier, supprimer, installer, migrer) | L'humain voit précisément ce qu'il approuve ; un refus partiel annule tout | ✅ |
| ADR-024 | Le Blueprint d'un projet a son propre historique (Evolution), distinct des versions du projet | Évite une double approbation pour la même action ; l'onglet signale quand le projet a changé et propose la mise à jour, qui suit le même cycle | ✅ |
| ADR-025 | L'empreinte SHA-256 passe dans le cœur (`core/src/hash.ts`) | Partagée par le journal de Control et les commits d'Evolution ; une version altérée est détectée à la lecture | ✅ |
| ADR-026 | Le desktop réutilise l'interface web ; `platform.ts` détecte Tauri et charge `desktop.ts` à part | Une seule interface à maintenir ; rien n'est ajouté au démarrage du web (+0,4 Ko) | ✅ |
| ADR-027 | Sur desktop, les demandes d'approbation s'affichent dans une fenêtre du système, y compris pour changer une règle | La page (et une IA qui la piloterait) ne peut ni ouvrir ni valider ces fenêtres : seul l'humain répond | ✅ |
| ADR-028 | Liste fermée de commandes (13 en phase 5, 19 en phase 6) (`build.rs` + `capabilities/main.json`), CSP stricte, `freezePrototype`, aucune permission de plugin côté page | Surface minimale : la page ne peut rien faire d'autre que demander | ✅ |
| ADR-029 | Secrets dans le trousseau du système (`keyring`), jamais renvoyés à la page, pas de repli en clair | Exigence « clés en stockage sécurisé, jamais dans le code client » ; remplacer ou supprimer un secret est demandé | ✅ |
| ADR-030 | SQLite via `rusqlite` (embarqué) plutôt que le plugin SQL de Tauri | Le SQL n'est pas exposé à la page ; journal et règles dans des tables qu'elle ne peut pas écrire | ✅ |
| ADR-031 | CI déclenchée seulement sur `main`, les demandes de fusion et à la main | Pas de calcul inutile sur les branches de travail ; Windows et macOS sont construits par la CI | ✅ |
| ADR-032 | Quatre niveaux de sensibilité (`public` < `internal` < `confidential` < `secret`) ; une demande prend le niveau le plus élevé de ses parties, détecté ou déclaré | Une détection automatique ne peut que monter le niveau, jamais le baisser ; un secret n'est jamais envoyé, nulle part | ✅ |
| ADR-033 | Routeur = fonction pure (filtres stricts, puis score) ; le Hub seul demande l'autorisation et exécute | Les règles de confidentialité sont testables sans réseau ni modèle ; les replis ne se font que parmi les modèles permis | ✅ |
| ADR-034 | L'autorisation d'un envoi confidentiel est un jeton à usage unique que le backend consomme lui-même (`control_grant` → `consume_kind`) ; le backend reclasse le contenu | La page ne peut ni réutiliser une autorisation, ni minimiser la sensibilité ; sans jeton, le backend demande dans une fenêtre du système | ✅ |
| ADR-035 | Un seul adaptateur pour tout serveur compatible OpenAI (llama.cpp, services distants) ; Ollama par son API native | Moins de code ; Ollama expose la taille des modèles, utile pour estimer leur niveau | ✅ |
| ADR-036 | Les agents reçoivent une boîte à outils limitée à leur rôle, avec identité et projet imposés ; aucun outil d'intégration | Un agent propose (Evolution), l'humain décide ; la sortie d'un modèle est validée (Zod, secrets, Blueprint) et Forge calcule lui-même les identifiants | ✅ |
| ADR-037 | Le Hub est chargé à la demande (Assistant, onglet Agents) ; dans le navigateur, seuls les moteurs de `localhost` sont joints | Démarrage inchangé (bundle principal 85,8 Ko gzip) ; aucune clé ni IA distante dans le navigateur | ✅ |
| ADR-038 | Le Code Studio écrit dans un **brouillon** conservé au-dessus d'Evolution, jamais dans la version stable ; il propose, l'intégration reste dans l'onglet Blueprint | Un seul chemin vers la version stable (contrôles + Control) pour l'humain comme pour les agents ; un brouillon survit à la fermeture ; un conflit est signalé, jamais écrasé | ✅ |
| ADR-039 | Deux moteurs derrière une même interface `EditorEngine` : Monaco 0.58.0 (ordinateur, web) et CodeMirror 6 (écran tactile), versions épinglées, chargés à la demande ; si Monaco ne se charge pas, repli sur CodeMirror | P-05 ; Monaco n'est pas pris en charge sur mobile ; démarrage inchangé (Monaco ≈ 1,07 Mo gzip et CodeMirror ≈ 215 Ko gzip, seulement à l'ouverture de l'onglet Code) | ✅ |
| ADR-040 | Compatibilité avec `freezePrototype` (desktop) : un plugin Vite réécrit, **dans les fichiers listés seulement** (Monaco ; `d3-color` depuis la phase 8), les affectations interdites par un prototype gelé en `Object.defineProperty` ; si une bibliothèque change, la construction échoue. Les tests Playwright des studios gèlent le prototype **et vérifient** que le gel est actif | Garder la protection de sécurité (ADR-028) plutôt que la désactiver ; correctif minimal, vérifié dans la vraie fenêtre Tauri et dans Playwright. Phase 8 : le gel n'était appliqué qu'après un rechargement, ce qui masquait le cas `d3-color` ; corrigé (`freezeLikeDesktop`) | ✅ |
| ADR-041 | Une proposition du Code Studio dont la version du Blueprint n'a pas été augmentée reçoit automatiquement la version corrective suivante (0.3.0 → 0.3.1) et sa provenance | Le contrôle de compatibilité exige une version plus récente ; on évite d'obliger un débutant à éditer la version à la main | ✅ |
| ADR-042 | Nouveaux contrôles d'Evolution : aucun secret (bloquant), JSON lisible (bloquant), cohérence Blueprint ↔ fichiers (**avertissement**) ; `Evolution.check` vérifie un brouillon sans rien enregistrer | Un secret ou un fichier illisible ne doit jamais atteindre la version stable ; un écart Blueprint ↔ code en cours d'édition est normal, il est signalé sans bloquer | ✅ |
| ADR-043 | Aucune exécution de code dans le Code Studio avant le Runtime isolé (phase 9) ; l'éditeur ne fait qu'une analyse de syntaxe (pas de vérification de types) | Règle « le code généré ne doit pas être exécuté dans l'environnement principal sans contrôle » ; l'analyse de types complète demanderait les dépendances du projet | ✅ |
| ADR-044 | Deux alertes d'audit acceptées et documentées (`pnpm-workspace.yaml`) : DOMPurify 3.4.17, dépendance de Monaco, failles GHSA-hrxw-jjj6-2g2j et GHSA-qm7q-q8h9-jg8q | Monaco embarque sa propre copie et n'importe jamais le paquet ; les deux failles exigent l'option `SAFE_FOR_TEMPLATES`, que Monaco n'utilise nulle part (vérifié dans ses sources). Exception à retirer dès qu'une version de Monaco embarque DOMPurify ≥ 3.5.0 | ✅ |
| ADR-045 | Le graphe du Visual Studio est une vue calculée du Blueprint : aucune position enregistrée, une bande par couche ; glisser un composant dans une autre bande change sa couche, et rien d'autre | Le dessin ne peut jamais contredire le Blueprint ; aucune donnée cachée à synchroniser ni à versionner | ✅ |
| ADR-046 | Le Visual Studio écrit dans le **brouillon** du Code Studio (pas de second brouillon) et propose par le même chemin (Evolution, puis intégration avec Control) | Un seul état du projet en cours de modification ; pas de conflit entre deux studios ; la version stable ne change qu'après approbation | ✅ |
| ADR-047 | Un nouveau chemin de composant peut recevoir un fichier de départ (`src/x/**` → `src/x/index.ts`), coché par défaut | Exigence « visuel → Blueprint → code cohérent » : sans fichier, le validateur signale le chemin vide ; le fichier reste visible et annulable | ✅ |
| ADR-048 | `@xyflow/react` 13.1.0 épinglé, chargé à la demande (≈ 97 Ko gzip avec le validateur) ; modules non reliés masqués par défaut | Démarrage inchangé ; un graphe lisible pour un débutant | ✅ |
| ADR-049 | Runtime : QuickJS compilé en WebAssembly (`quickjs-emscripten-core` + variante « singlefile » 0.32.0, épinglés) dans un **worker dédié par exécution**, même chemin sur le web et sur ordinateur. Le processus natif piloté par Rust (`kind: 'process'`) est **reporté** et refusé | Un processus enfant sans confinement du système (seccomp/landlock, App Sandbox, AppContainer) aurait accès au réseau et aux fichiers de l'utilisateur : moins sûr. Dans le moteur WebAssembly, réseau, fichiers et système n'existent pas ; le worker se détruit instantanément (arrêt forcé garanti) | ✅ |
| ADR-050 | CSP du desktop : `'wasm-unsafe-eval'` ajouté à `script-src` (et rien d'autre) | Nécessaire pour compiler le moteur sous Chromium/WebView2 quand le worker reçoit la CSP (vérifié : bloqué sans, fonctionne avec). Ne permet pas `eval()` (vérifié refusé dans la fenêtre). WebKitGTK n'en avait pas besoin, le mot-clé y est sans effet néfaste | ✅ |
| ADR-051 | Chaque exécution demande `system.exec` (aucune approbation « pour la session ») ; limites par défaut 5 s / 64 Mo / 256 Ko, plafonds 60 s / 256 Mo / 2 Mo ; réseau `none` seulement ; fichiers `none` ou `project-readonly` (copie) ; `project-rw` refusé | Règle « le code généré ne doit pas être exécuté sans contrôle » ; un débutant voit et accepte chaque lancement ; écrire dans le projet passe toujours par Evolution | ✅ |
| ADR-052 | Journal du Runtime sans code ni sortie (100 entrées, stockage de l'application) ; le résultat n'est rendu qu'une fois l'entrée écrite | La sortie peut contenir des données du projet ; le journal sert à savoir **ce qui** a été exécuté, pas à le recopier | ✅ |
| ADR-053 | Tests exécutés avec un module `forge:test` compatible avec la syntaxe de Vitest (`describe`, `it`, `expect`…, importable depuis `vitest`) ; TypeScript allégé par `sucrase` 3.35.1 (transformation seulement) ; les messages d'échec sont en français | Les tests écrits pour Vitest tournent sans modification (sous-ensemble courant) ; pas de compilateur TypeScript complet (plusieurs Mo) dans le worker | ✅ |
| ADR-043 (révisée) | Le Code Studio exécute désormais du code, mais **uniquement** via le Runtime isolé (onglet « Exécuter ») | ADR-043 attendait la phase 9 | ✅ |
| ADR-054 | Sync par **paquet** (fichier) transporté par l'utilisateur, sans serveur ; un serveur de relais est **reporté** | Aucun service à héberger ni compte à créer ; rien ne transite par Internet sans l'humain ; le moteur (plan, application) est indépendant du transport, un serveur pourra porter les mêmes paquets | ✅ |
| ADR-055 | Horloges de version par appareil et par élément ; conflit = horloges concurrentes, toujours tranché par l'humain ; « garder ma version » fait avancer l'horloge locale | Détecte une modification faite des deux côtés sans dépendre des heures des appareils ; le choix de l'humain se propage ensuite au lieu de réapparaître | ✅ |
| ADR-056 | Avant toute application : refus si l'appareil a changé depuis le plan ; sauvegarde de ce qui sera remplacé (3 dernières) ; annulation de la dernière synchronisation | Règle « la synchronisation ne doit jamais écraser silencieusement des modifications locales » ; un mauvais choix se répare | ✅ |
| ADR-057 | Historiques d'Evolution fusionnés (union des versions vérifiées par empreinte) ; si la version stable a divergé, conflit, et l'autre version stable est conservée sous `backup/sync-…` ; les propositions déjà intégrées sont retirées | Aucune version perdue, quelle que soit la réponse ; l'historique reste vérifiable | ✅ |
| ADR-058 | Jamais synchronisés : secrets (détection à l'envoi et à la réception), sensibilité `secret`, réglages et journal de Control, politique de l'IA, journaux d'exécution. `confidential` : seulement avec une approbation `data.migrate` | Règles « ne pas synchroniser automatiquement les secrets ou données sensibles » ; les réglages de sécurité d'un appareil ne doivent pas être changés par un fichier venu d'ailleurs | ✅ |
| ADR-059 | Paquet chiffré par mot de passe (WebCrypto : AES-256-GCM, PBKDF2-SHA-256, 600 000 itérations, 8 caractères au moins), proposé et coché par défaut | Le fichier passe par des supports non sûrs (clé USB, e-mail) ; WebCrypto est disponible sur le web et dans la fenêtre desktop (contexte sécurisé vérifié), aucune dépendance ajoutée | ✅ |
| ADR-060 | Recevoir demande `data.migrate` (approbation humaine) ; les écritures passent ensuite par les modules (`projects.adopt`, qui valide le projet et garde un instantané pour revenir en arrière) sans seconde approbation | Une seule décision claire pour l'humain ; le projet reçu est validé comme un projet de Forge et reste réversible | ✅ |
| ADR-061 | Les suppressions ne se propagent pas d'un appareil à l'autre | Supprimer à distance est l'écrasement silencieux le plus grave ; une suppression reste visible dans le plan (« supprimé ici ») | ✅ |
| ADR-062 | Android construit depuis **le même projet Tauri** que l'ordinateur (`apps/forge-desktop`, `src-tauri/gen/android` versionné) plutôt qu'un `apps/forge-mobile` séparé | Une seule interface, un seul backend Rust (Control, SQLite) : une règle de sécurité corrigée l'est partout ; Tauri 2 prévoit ce fonctionnement. Les différences de plateforme sont des `cfg(desktop)` / `cfg(mobile)` explicites | ✅ |
| ADR-063 | Sur mobile, pas de coffre-fort tant que le Keystore Android (Keychain iOS) n'est pas relié : enregistrer une clé est **refusé**, l'interface l'explique et masque les IA distantes | Règle « les clés API doivent être conservées dans un stockage sécurisé » ; aucun repli en clair | ✅ |
| ADR-064 | Mobile : l'écriture du fichier choisi dans « Enregistrer » passe par `tauri-plugin-fs` (déjà dépendance du greffon de dialogue), enregistré **sur mobile seulement** et sans aucune capacité pour la page | Android renvoie une adresse `content://`, pas un chemin ; sans cela, un téléphone ne pourrait pas créer de paquet de synchronisation. Le greffon reste inaccessible à la page | ✅ |
| ADR-065 | SDK Android 36/37, NDK r28c (version à support long), `minSdk` 24 (Android 7) ; APK de test signé avec la clé de débogage | Versions courantes et stables de Google ; une clé de publication ne doit jamais être dans le dépôt | ✅ |
| ADR-066 | Données de Hope déplacées dans l'espace `eco:hope` du cerveau commun ; les anciennes clés `frigosmart_*` sont **reprises sans être effacées** ; rien n'est enregistré avant la fin du chargement | Instruction P-02 « préserver les fonctionnalités et les historiques » ; isolation des marques ; un retour à l'ancienne version de Hope reste possible | ✅ |
| ADR-067 | Ressources de Hope embarquées : Tailwind **3.4.17** construit localement (même génération que l'ancien CDN : les classes ne changent pas), Plus Jakarta Sans (`@fontsource`), Font Awesome 6.7.2 Free, avatars DiceBear 9.4.3 dessinés sur l'appareil (chargés au premier affichage) ; le SDK Gemini n'est plus dans l'application (seul le relais l'utilise) | Faille S5 ; fonctionnement hors ligne et sur mobile ; vie privée (plus d'appel à un service d'avatars). Tailwind 4 aurait changé l'apparence de plusieurs classes. 5 icônes de la version payante de Font Awesome (absentes de l'ancien CDN gratuit) sont remplacées par des icônes gratuites proches | ✅ |
| ADR-068 | Hope et Boreal : CSP stricte posée sur la version construite seulement (le mode développement a besoin d'un script en ligne) ; polices jamais intégrées en `data:` | Même exigence que Forge desktop ; vérifiée dans un navigateur réel | ✅ |
| ADR-069 | Boreal commence par une **ludothèque** : un jeu y entre par l'archive `.forge.json` que l'utilisateur exporte de Forge ; « Jouer » attend que Forge sache exporter une version jouable | Aucune lecture des données d'une autre marque ; le lien Forge → Boreal passe par l'humain. Pas de faux bouton : il est désactivé, avec l'explication | ✅ |
| ADR-070 | Isolation des marques vérifiée par une suite dédiée (`tests/brands`, paquet de tests sans code de production) en plus des tests de chaque application | Les trois marques sur un même stockage : seul un test qui les réunit prouve qu'elles ne se voient pas | ✅ |
| ADR-071 | APK Android construit par **GitHub Actions** (`android.yml`) à chaque envoi sur `main` ou `claude/…` : ARM 64 et 32 bits, signé par `scripts/sign-android.sh` avec la clé permanente des secrets du dépôt, sinon une clé temporaire ; contenu vérifié (identifiant, processeurs, permissions) ; dépôt en « Artifact » 30 jours | Aucun outil Android à installer chez l'utilisateur ; même version des outils qu'en local (NDK r28c, build-tools 36.0.0, plateforme 37.0) ; une clé de publication ne doit jamais être dans le dépôt. Rejoué en local dans une copie propre avant l'envoi | ✅ |
| ADR-072 | Tests d'intégration entre phases dans `tests/integration`, sur un « appareil » branché **comme l'application** ; pour cela les sources de synchronisation de Forge sortent de `sync.ts` vers `sync-sources.ts` (sans navigateur) et les noms des espaces de stockage sont réunis dans `project-spaces.ts` | Les tests unitaires de chaque paquet ne voient pas les coutures (la synchronisation relit-elle ce qu'Evolution et le Code Studio écrivent ?) ; un seul endroit pour les noms d'espaces évite qu'ils divergent | ✅ |
| ADR-073 | La sensibilité d'un projet est un **minimum** pour la classification des données envoyées à l'IA (seules les consignes marquées « public » y échappent) | Défaut trouvé par les tests d'intégration : un agent qui marquait le Blueprint « interne » faisait partir les données d'un projet confidentiel vers une IA distante sans approbation. Le backend Rust reçoit désormais le bon niveau | ✅ |
| ADR-074 | Un paquet de synchronisation décrit les éléments non envoyés **sans leur nom** | Défaut trouvé par les tests d'intégration : le nom d'un projet confidentiel exclu apparaissait en clair dans le paquet | ✅ |
| ADR-075 | Clé de signature Android **permanente** (RSA 4096, PKCS12, valable 10 000 jours) rangée dans les secrets du dépôt ; numéro de version Android = numéro de construction + 1000 ; sur `main`, publication « android-latest » (lien direct) par une tâche séparée, seule à pouvoir écrire, qui n'exécute aucun code du projet et ne publie jamais un APK signé avec une clé temporaire | Forge utilisable au plus tôt sur téléphone, mises à jour par-dessus sans perte. Dépôt public : l'APK ne contient aucun secret (clés des IA dans le trousseau de l'appareil). Clé créée dans la session de Claude à la demande du propriétaire, puis effacée ; une copie de sauvegarde est chez lui | ✅ |
| ADR-076 | Forge en trois parties : **Core** (moteur, modules, sécurité, sauvegardes, versions, et moteur de Forge Lab), **Builder** (outils de création), **Lab** (circuit d'essai). Carte `forge.zones.json` : **Core par défaut**, Builder seulement pour les chemins listés (casse respectée), `protect` toujours Core (casse ignorée), chemins mal formés Core, renommage vérifié des deux côtés. Écrans dont l'humain se sert pour décider, identité des agents et transmission de la garde au noyau : protégés | Décisions D-1 et D-6 (approuvées le 17/12/2026). Une liste blanche protège aussi ce qui n'existe pas encore ; le Lab juge les changements, il ne doit pas pouvoir être modifié par ce qu'il juge | ✅ |
| ADR-077 | Contrôle « Zones (noyau protégé) » dans Evolution (`zonesCheck`) : pour le projet « Forge », toucher le Core est une erreur bloquante **même pour l'humain**, sans dérogation dans l'application | Décision D-2 : le Core n'évolue que par la voie de développement habituelle, relue sur GitHub | ✅ |
| ADR-078 | **Garde du noyau** sur GitHub en `pull_request_target` : fichier, carte et logique pris sur `main` ; lit seulement la liste des fichiers, n'exécute rien de la demande, lecture seule, refuse en cas de doute ; une demande de Forge (branche `forge/…`, auteur Forge, copie du dépôt) ne peut toucher que Builder. Complétée par deux tests du dépôt : le code exécuté du Core n'importe pas Builder ; le code Builder n'a aucun appel privilégié | La seule protection qui ne dépend pas de l'application. Avec `pull_request`, la demande jugée fournirait elle-même le fichier de la garde | ✅ |
| ADR-079 | Version de l'application : **0.0.1** (desktop, web, Tauri, Cargo) ; le numéro de version est Core. Le Blueprint du dépôt garde sa propre numérotation (document de l'écosystème, 0.8.0) | Décision D-3. Android n'est pas affecté (numéro de construction + 1000) | ✅ |
| ADR-080 | Forge Lab éprouve chaque amélioration en deux niveaux : contrôles instantanés dans Forge, **suite complète sur GitHub** (machines jetables : le code proposé ne s'exécute jamais chez l'utilisateur) ; APK « Forge Lab » séparé, jamais signé avec la clé permanente ; secrets de signature déplacés dans un environnement réservé à `main` **avant** que Forge puisse pousser une branche ; soumission à la main (`.patch` transmis à Claude Code) jusque-là | Décisions D-5 et D-6. Une construction déclenchée par l'envoi d'une branche utilise le workflow de cette branche, avec les secrets du dépôt | ⏳ 12c-12d |
| ADR-081 | Nouvelle permission **`net.download`** « Télécharger depuis Internet » (demandée à tous par défaut ; une règle de Contrôle peut la changer) ; sur ordinateur et Android, téléchargement par le **backend Rust** seulement (`forge_source.rs`) : trois formes d'adresses du dépôt public de Forge (commit, arbre d'un commit de 40 caractères, fichier à un commit précis ; encodages de `.`, `/`, `\` et NUL refusés), fenêtre de 10 minutes ouverte par une autorisation à usage unique consommée par le backend. La CSP de la page reste fermée | « Ne jamais permettre à l'IA de contourner les permissions du backend » ; ouvrir la CSP à GitHub donnerait Internet à tout le code de la page. Une permission dédiée évite de détourner `ai.cloud` ou `deps.install` | ✅ |
| ADR-082 | Import du code de Forge par **instantané vérifié** (`@eco/evolution`, `github-snapshot.ts`) : commit → arbre complet (refusé s'il est tronqué) → fichiers retenus lus **au commit précis**, chacun comparé à son empreinte Git (SHA-1 de l'objet `blob`) ; un écart annule tout. Liens, sous-modules, binaires, fichiers > 512 Ko et chemins douteux écartés avec la raison | L'API REST publique suffit (pas d'outil Git dans l'application) ; l'empreinte Git prouve que chaque fichier est celui du commit annoncé, même via un intermédiaire | ✅ |
| ADR-083 | Projet « Forge » (`forge.self`, espace `eco:forge:self`) : Evolution avec seulement les contrôles zones, secrets et syntaxe ; copie **Builder + `forge.blueprint.json` et `forge.zones.json` en lecture seule** ; carte des zones **intégrée à la construction** ; brouillon verrouillé (`lockCore`), éditeurs en lecture seule pour le Core ; ni onglet « Exécuter », ni synchronisation, ni augmentation automatique de version (`versionBump: false`) | Le code téléchargé ne doit jamais décider de ce que Forge peut toucher, ni s'exécuter chez l'utilisateur. Défaut trouvé par le test de bout en bout : le Code Studio augmentait la version du Blueprint (Core) à chaque proposition | ✅ |
| ADR-084 | Page « Améliorer Forge » (`views/SelfForge.tsx`) classée **Core** (protégée dans un dossier Builder) ; le Code Studio devient réutilisable (`Studio`) pour l'y intégrer | Elle présente à l'humain l'origine, la vérification et les limites du code : comme les autres écrans qui servent à décider, Forge ne peut pas la modifier | ✅ |

## Modèle pour une nouvelle décision

```md
### ADR-0XX · Titre
- Contexte : …
- Décision : …
- Alternatives étudiées : …
- Conséquences : …
- Statut : proposée | acceptée | remplacée par ADR-0YY
```
