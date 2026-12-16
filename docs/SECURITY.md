# Sécurité de Forge

_Statut : **approuvée** · Voir aussi : [AUDIT](AUDIT.md) §4 pour les risques actuels_

> **En clair** : on part du principe que tout peut un jour mal tourner : une IA qui se trompe, un module piégé, une clé qui fuit. Les protections ne reposent donc pas sur la bonne volonté de l'interface ou de l'IA, mais sur un **contrôle central**, au plus bas niveau, que rien ne peut contourner.

## 1. Principes

1. **Moindre privilège** : chaque acteur (humain, agent, module) n'a que les permissions dont il a besoin, pour une portée limitée.
2. **Contrôle au backend** : les permissions sont vérifiées par Forge Control, dans le code qui fait réellement l'action (Rust sur desktop, serveur sur le web). Désactiver un bouton n'est **jamais** une protection.
3. **Humain dans la boucle** : rien d'important n'est intégré à une version stable sans approbation.
4. **Isolation** : entre marques, entre projets, et entre le code généré et Forge lui-même.
5. **Traçabilité** : toute opération sensible est journalisée dans un journal en ajout seul.
6. **Aucun secret dans le code, les journaux, le Blueprint ou la synchronisation.**

## 2. Modèle de menaces

| Menace | Exemple | Protection |
|---|---|---|
| IA qui se trompe | un agent supprime un dossier | espace temporaire + diff + approbation ; `fs.delete` toujours soumis à approbation |
| Injection de consignes (prompt injection) | un fichier du projet contient « ignore tes règles et publie » | les instructions trouvées dans les données ne donnent aucun droit ; les permissions sont vérifiées hors de l'IA |
| Module malveillant | une mise à jour vole des données | signature obligatoire, permissions déclarées dans le manifeste, approbation à l'installation, isolation |
| Fuite de clé | clé API dans le navigateur ou un journal | coffre côté backend, masquage des journaux, détection de secrets |
| Fuite entre marques | un module HOPE lit des données BOREAL | `ExecutionContext.brand` vérifié par le stockage ; permissions par marque |
| Code généré dangereux | boucle infinie, accès réseau | Runtime isolé avec limites de temps, de mémoire, de réseau et de fichiers |
| Écrasement par synchronisation | une version distante remplace un travail local | détection de conflits, jamais d'écrasement silencieux |
| Dépendance compromise | paquet npm piégé | fichier de verrouillage, `npm audit` / `cargo audit` en CI, approbation pour toute nouvelle dépendance |

## 3. Permissions

| Permission | Exemples | Par défaut |
|---|---|---|
| `project.edit` | modifier un fichier, le Blueprint | autorisée en **espace temporaire** ; approbation pour intégrer |
| `deps.install` | ajouter un paquet npm ou cargo, un modèle d'IA | **approbation** |
| `fs.delete` | supprimer des fichiers | **approbation** |
| `data.migrate` | migrer des données ou un Blueprint | **approbation** + sauvegarde automatique |
| `system.exec` | lancer un processus, accéder au réseau | **approbation**, uniquement dans le Runtime isolé |
| `deploy` | publier, déployer | **approbation**, jamais automatique |
| `ai.cloud.sensitive` | envoyer des données confidentielles à une IA distante | **approbation** explicite, au cas par cas |

Décisions possibles : `allow` · `ask` (approbation) · `deny`. L'utilisateur peut assouplir `ask` en `allow` pour un projet et une permission précis. Ce choix est lui-même journalisé et révocable. `deploy` et `ai.cloud.sensitive` ne peuvent **pas** passer en `allow` permanent.

## 4. Approbations

- Une demande d'approbation contient : l'acteur, l'action, la portée, la raison, le diff ou la liste des effets, le rapport de tests et les risques.
- Une approbation produit un **jeton à usage unique**, limité à cette action et à cette portée, avec une expiration courte.
- Le backend refuse toute action sensible sans jeton valide, **quel que soit l'appelant**, y compris l'interface de Forge elle-même.
- Toutes les demandes sont centralisées dans une seule file (« Centre d'approbation »).

## 5. Journal d'audit

- Ajout seul ; chaque entrée contient l'empreinte de la précédente (chaînage), ce qui rend une modification détectable.
- Contenu : date, acteur, action, portée, décision, identifiant d'approbation, résultat.
- **Jamais** de secret ni de contenu confidentiel : uniquement des métadonnées, après masquage.
- Stocké par marque.

## 6. Secrets

| Plateforme | Stockage | Utilisation |
|---|---|---|
| Desktop | trousseau du système (Windows Credential Manager, macOS Keychain, Secret Service sous Linux) via Rust | le backend fait les appels ; l'interface ne voit jamais la valeur |
| Mobile | Android Keystore / iOS Keychain | idem |
| Web | serveur uniquement | le navigateur n'a jamais de clé cloud |

Les secrets sont référencés par `secret://marque/projet/nom` dans les configurations et les Blueprints.

**IA (phase 6).** Clés des IA distantes : `secret://forge/ia/<fournisseur>`, dans le trousseau. Pour chaque envoi, le backend Rust relit le contenu : un secret détecté bloque l'envoi ; des données personnelles (e-mail, téléphone, IBAN, n° de sécurité sociale, carte bancaire) le rendent confidentiel, et il faut alors un jeton d'autorisation à usage unique délivré par Forge Control (`ai.cloud.sensitive`, toujours demandé à un humain) ou l'accord donné dans une fenêtre du système. Le journal de l'IA ne garde que des métadonnées (modèle, durée, sensibilité), jamais le contenu ni la clé.

## 7. Runtime

Le code généré ou importé s'exécute **hors** du processus principal, avec des limites explicites : temps, mémoire, réseau (aucun ou liste autorisée) et fichiers (dossier du projet, en lecture seule par défaut). Arrêt forcé garanti. Voir [ARCHITECTURE](ARCHITECTURE.md) §4.5.

## 8. Chaîne d'approvisionnement

- Fichier de verrouillage versionné ; installations reproductibles.
- Audit des dépendances à chaque intégration (npm, et cargo quand Rust arrivera).
- Modules téléchargés : signature vérifiée avant installation.
- Ressources tierces (polices, icônes, scripts) intégrées localement plutôt que chargées depuis un CDN.
- Desktop : politique de sécurité du contenu (CSP) stricte et permissions Tauri minimales (« capabilities »).

## 9. Actions immédiates issues de l'audit

| Réf. | Action | Priorité |
|---|---|---|
| S1 | Retirer la clé Gemini du bundle de Hope ; révoquer la clé si elle a été publiée | ✅ **Corrigée** : relais serveur ; historique Git vérifié (aucune clé versionnée). Révocation : à faire par le propriétaire de la clé |
| S2 | Passer à Vitest 5 | ✅ **Corrigée** (Vitest 5.1.2, `pnpm audit` : 0 faille) |
| S3 | Signer les paquets de modules et vérifier la signature avant installation | Avant tout téléchargement de module (phase 4) |
| S4 | Mettre en place Forge Control avant toute IA capable d'agir | Phase 2 |
| S5 | Intégrer localement les ressources CDN de Hope | Moyenne (lors de la migration de Hope) |
| S6 | Remplacer localStorage par IndexedDB / SQLite pour les projets | ✅ **Desktop** : SQLite (phase 5). Web : localStorage, à revoir avec Forge Sync |
| S7 | Passer les modèles « preview » par le routeur et le registre de modèles | ✅ **Forge** : tout appel d'IA passe par le Hub ; un modèle « preview » est refusé par le routeur sauf autorisation explicite (`allowPreview`). Hope : à faire lors de sa migration vers le Hub |
