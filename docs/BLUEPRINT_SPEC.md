# Spécification du format Forge Blueprint

_Version du format : **1.0.0** · Statut : **en vigueur** (phase 3) · Schéma : [`docs/schemas/blueprint-1.0.0.schema.json`](schemas/blueprint-1.0.0.schema.json) · Code : `packages/contracts/src/blueprint.ts`, `packages/blueprint`_

> **En clair** : un Blueprint, c'est la **carte d'identité et le plan** d'un projet, dans un fichier lisible par un humain et par une IA. Il dit ce que le projet veut faire, comment il est construit, avec quoi, et comment le vérifier. Forge vérifie que ce plan correspond toujours au code réel.

## 1. Objectifs

- Décrire **tout type de projet** (application, jeu, module, IA, automatisation…) sans changer le format.
- Être **validé** automatiquement (schéma Zod → JSON Schema).
- Être **versionné** : le format évolue avec des migrations, comme les données.
- Rester **cohérent avec le code** : des vérifications détectent les écarts.
- Ne contenir **aucun secret**.

## 2. Emplacement

Un fichier `forge.blueprint.json` à la racine de chaque projet, versionné dans Git avec le code. Pour les gros projets, des fichiers partiels peuvent être inclus (`blueprint/*.json`) et sont fusionnés à la lecture.

## 3. Structure

```jsonc
{
  "$blueprint": "1.0.0",                    // version du FORMAT (pas du projet)
  "identity": {
    "id": "prj_01J…",                       // stable, jamais réutilisé
    "slug": "luciole",
    "name": "Luciole",
    "brand": "boreal",                      // forge | hope | boreal
    "kind": "game",                         // ouvert : app, game, module, ai-system, engine, automation…
    "description": "Jeu de plateforme où une luciole éclaire la forêt",
    "license": "proprietary",
    "owners": ["user:…"]
  },
  "version": "0.3.0",                       // version du PROJET (semver)
  "goals": [
    { "id": "g.fun", "text": "Une minute de jeu amusante", "metric": "3 testeurs sur 3 rejouent" }
  ],
  "features": [
    { "id": "f.movement", "name": "Déplacement", "status": "done", "goals": ["g.fun"], "modules": ["m.physics"] }
  ],
  "architecture": {
    "style": "ecs",
    "layers": [
      { "id": "l.logic", "name": "Logique", "components": ["c.player", "c.level"] }
    ],
    "components": [
      { "id": "c.player", "name": "Joueur", "paths": ["src/player/**"] }
    ]
  },
  "modules": [
    { "id": "m.physics", "ref": "forge.tool.physics", "version": "^0.1.0", "config": { "gravity": 9.81 } }
  ],
  "dependencies": [
    { "name": "@dimforge/rapier3d", "kind": "npm", "version": "^0.14.0", "purpose": "physique", "license": "Apache-2.0" }
  ],
  "technologies": ["typescript", "webgpu", "rapier"],
  "relations": [
    { "from": "c.player", "to": "m.physics", "kind": "uses" }
  ],
  "platforms": ["web", "windows", "android"],
  "configurations": {
    "default": { "targetFps": 60 },
    "profiles": { "mobile": { "targetFps": 30 } },
    "secrets": [ { "ref": "secret://boreal/luciole/leaderboard-key", "purpose": "classement en ligne" } ]
  },
  "permissions": [ { "kind": "system.exec", "reason": "lancer le serveur de test" } ],
  "tests": {
    "strategy": "unit + e2e",
    "suites": [ { "id": "t.movement", "kind": "unit", "paths": ["tests/player.test.ts"], "covers": ["f.movement"] } ]
  },
  "history": { "vcs": "git", "changelog": "CHANGELOG.md" },
  "provenance": { "createdBy": "questionnaire:forge.start@1.0.0", "updatedBy": "human", "updatedAt": "2026-12-15T10:00:00Z" }
}
```

## 4. Champs

| Section | Obligatoire | Description |
|---|---|---|
| `$schema` | — | Chemin du JSON Schema, pour l'autocomplétion dans les éditeurs. |
| `$blueprint` | ✅ | Version semver du format. Permet de choisir le bon validateur et les migrations. |
| `identity` | ✅ | Identité stable. `brand` détermine l'espace de données et de permissions. |
| `version` | ✅ | Version du projet. |
| `goals` | ✅ (≥ 1) | Objectifs mesurables si possible. |
| `features` | — | `status` : `idea` · `planned` · `in-progress` · `done` · `deprecated`. Chaque fonctionnalité renvoie à des objectifs. |
| `architecture` | — | Couches et composants. `components[].paths` relie le plan au code. |
| `modules` | — | Modules Forge utilisés, avec plage de versions et configuration (validée par le schéma de configuration du module). |
| `dependencies` | — | Dépendances externes : `kind` ∈ `npm` · `cargo` · `model` · `service` · `asset`. `manifest` (facultatif) : fichier où la dépendance est déclarée (défaut : `package.json` ou `Cargo.toml` à la racine). |
| `technologies` | — | Identifiants du catalogue des technologies. |
| `relations` | — | Graphe : `uses` · `depends-on` · `emits` · `listens` · `implements` · `extends`. Base du Visual Studio. |
| `platforms` | — | Plateformes visées. |
| `configurations` | — | Configuration non secrète. Les secrets ne sont **que** des références `secret://…`, résolues par le `SecretStore`. |
| `permissions` | — | Permissions dont le projet aura besoin à l'exécution. |
| `tests` | — | Suites et fonctionnalités couvertes. |
| `history` | — | Où trouver l'historique (Git, changelog). |
| `provenance` | — | Qui a créé et modifié le Blueprint (humain, questionnaire, agent). |
| `x-*` | — | Extensions libres, ignorées par le validateur, pour de nouvelles catégories de projets. |

**Identifiants** : `préfixe.nom` en minuscules (`g.`, `f.`, `l.`, `c.`, `m.`, `t.`), uniques dans le fichier.

## 5. Validation

Trois niveaux, du plus rapide au plus complet :

1. **Structure** : schéma Zod de la version du format (types, champs obligatoires, formats).
2. **Cohérence interne** : identifiants uniques ; toute référence (`features[].modules`, `relations`, `tests.covers`…) pointe vers un élément existant ; pas de cycle `depends-on` ; aucune valeur ressemblant à un secret (détecteur existant).
3. **Cohérence avec le code** (sur demande et en CI) :
   - les chemins `components[].paths` et `tests.suites[].paths` existent ;
   - les versions de `dependencies` correspondent aux manifestes réels (`package.json`, `Cargo.toml`) ;
   - les modules déclarés sont installés dans des versions compatibles ;
   - signalement des fichiers source qui n'appartiennent à aucun composant.

Le résultat est une liste d'erreurs (bloquantes) et d'avertissements, avec le chemin exact dans le fichier.

## 6. Versions du format et migrations

- Changement **correctif** (1.0.x) : précisions sans effet sur les fichiers existants.
- Changement **mineur** (1.x.0) : ajouts facultatifs ; les anciens fichiers restent valides.
- Changement **majeur** (x.0.0) : migration automatique `n → n+1`, comme `VersionedStore`. Le fichier d'origine est conservé (historique Git) et la migration est soumise à approbation.

Le validateur sait lire **toutes** les versions passées. L'écriture se fait toujours dans la version courante.

## 7. Lien avec l'existant

Le plan technique du questionnaire (`packages/forge-domain/src/types.ts` → `Blueprint`) est une **source** qui génère un Blueprint 1.0 initial (`toBlueprintV1`). La conversion est **sans perte** : `fromBlueprintV1` reconstruit le plan d'origine à l'identique (vérifié pour les 11 types de projets).

| Ancien champ | Nouveau champ |
|---|---|
| `projectType` | `identity.kind` |
| `answers` | `identity.description` (réponse « pitch »), `goals`, `provenance` + `x-intake` |
| `tools` | `modules` (outils = modules Forge, `m.tool.…`) + `relations` (outil → module hôte) |
| `technologies` | `technologies` |
| `modules` | `modules` |
| `publishTargets` | `platforms` (réponse « platforms ») + `x-publish` |
| `warnings`, `tags`, `scores`, raisons de chaque recommandation | `x-intake` (tout le plan d'origine) |

## 8. Usage par l'IA

- Le Blueprint est le **contexte principal** donné aux agents : compact, structuré, sans secret.
- Les agents **proposent** des modifications sous forme de correctif JSON, validé puis soumis à Forge Control. Ils n'écrivent jamais directement le fichier.
- Le champ `provenance` trace chaque modification faite par un agent.
