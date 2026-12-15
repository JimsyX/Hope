# @eco/blueprint

Validation des Blueprints (format : [`docs/BLUEPRINT_SPEC.md`](../../docs/BLUEPRINT_SPEC.md)).

> **En clair** : un Blueprint est le plan d'un projet. Ce paquet vérifie qu'il est bien formé,
> qu'il ne se contredit pas, et qu'il correspond toujours au code réel.

| Niveau | Fonction | Vérifie |
|---|---|---|
| 1 · Structure | `validateStructure`, `validateBlueprint` | Types, champs obligatoires, formats, champs inconnus (sauf `x-…`) |
| 2 · Cohérence | `validateConsistency`, `validateBlueprint` | Identifiants uniques, références existantes et du bon type, pas de cycle, aucun secret en clair, secrets de la bonne marque |
| 3 · Code | `checkCode(bp, sonde)` | Chemins des composants et des tests, versions des dépendances (`package.json`, `Cargo.toml`), modules installés, fichiers sans composant |

- Sondes : `nodeProbe(racine)` (`@eco/blueprint/node`, outils et CI), `memoryProbe(fichiers)` (tests, web) ; une sonde Tauri viendra avec le desktop.
- `migrateFormat` : fait évoluer un fichier vers la version courante du format, étape par étape, sans modifier l'original.
- JSON Schema publiés dans `docs/schemas` (régénérer : `pnpm schemas` ; un test vérifie qu'ils sont à jour).
- Le dépôt a son propre [`forge.blueprint.json`](../../forge.blueprint.json), vérifié contre le code par les tests.
