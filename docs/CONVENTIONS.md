# Conventions

> **En clair** : des règles communes pour que tout le code et tous les documents se ressemblent. Un nouveau module doit pouvoir être compris sans demander à son auteur.

## Langues

- **Documentation et interface** : français.
- **Code** (noms de variables, fonctions, types, fichiers) : anglais.
- **Commentaires** : français, courts. Ils expliquent le *pourquoi*, pas le *quoi*.

## TypeScript

- Mode strict, `noUncheckedIndexedAccess`, `verbatimModuleSyntax` (imports de types avec `import type`).
- Pas de `any` sans commentaire justificatif ; préférer `unknown` puis validation.
- Erreurs attendues : type `Result` (`ok` / `err`) du cœur. Exceptions réservées aux erreurs de programmation.
- Données venant de l'extérieur (fichiers, réseau, IA, stockage) : toujours validées par un schéma (`packages/contracts`).
- Le cœur (`core/`) ne dépend d'aucune bibliothèque, d'aucune interface et d'aucun fournisseur d'IA.

## Rust (à partir de la phase 5)

- `cargo fmt` et `cargo clippy -- -D warnings`.
- Pas de `unwrap()` dans le code de production : erreurs typées.
- Toute commande Tauri exposée à l'interface vérifie ses permissions via Control.

## Nommage

| Élément | Convention | Exemple |
|---|---|---|
| Fichiers TS | `kebab-case.ts` | `update-manager.ts` |
| Composants React | `PascalCase.tsx` | `ProjectView.tsx` |
| Identifiants de modules | `marque.domaine.nom` | `forge.ai.references` |
| Événements | `domaine:action` | `module:activated` |
| Permissions | `domaine.action` | `fs.delete` |
| Paquets | `@scope/nom` | `@eco/core` (scope à confirmer, décision P-02) |

## Modules

Chaque module contient :

- un **manifeste** séparé du code (chargé sans charger le module) ;
- une définition exportée par défaut (chargement différé) ;
- un **README** : rôle, API, permissions demandées, configuration ;
- des **tests** ;
- un **CHANGELOG** dès la première version publiée.

Pas de dépendance circulaire (détectée par le registre). Un module communique avec les autres par ses services déclarés ou par le bus d'événements, jamais en important leur code interne.

## Versions

- Versionnage sémantique (semver) pour les paquets, modules, projets et formats.
  - **MAJEUR** : changement incompatible, avec une migration.
  - **MINEUR** : ajout compatible.
  - **CORRECTIF** : correction.
- Toute donnée persistée porte une version de schéma et a une migration.

## Git

- Branches : `main` stable ; travail sur des branches dédiées ; intégration par revue.
- Messages de commit : `type(portée): description` en français. Types : `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `chore`, `security`.
- Un commit = un changement cohérent qui passe les tests.
- Jamais de secret dans un commit (`.env` est ignoré ; une vérification automatique est prévue en CI).

## Tests

- Toute nouvelle fonctionnalité arrive avec ses tests.
- Unitaires : Vitest, à côté du paquet (`test/`).
- Bout en bout : Playwright dans `tests/e2e`.
- Compatibilité entre versions : `tests/compat`.
- Une tâche n'est **terminée** que si typecheck, tests et build passent.

## Documentation

- Décision importante = une entrée dans [DECISIONS](DECISIONS.md).
- Changement d'architecture = mise à jour de [ARCHITECTURE](ARCHITECTURE.md) dans le même commit.
- Les documents destinés à l'utilisateur ont une section « En clair ».

## Performance

On mesure avant d'optimiser. Budgets de départ, ajustables après mesure :

| Mesure | Budget initial | Aujourd'hui |
|---|---|---|
| Bundle de démarrage (gzip) | ≤ 120 Ko | ≈ 83 Ko |
| Chunk d'un module (gzip) | ≤ 30 Ko | 1–14 Ko |
| Démarrage jusqu'à interface utilisable (desktop) | ≤ 1,5 s | à mesurer |
