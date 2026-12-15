# Architecture

## 1. Le cerveau : `@eco/core`

Paquet sans aucune dépendance externe, partagé par Forge, Hope et Boreal.

| Brique | Fichier | Rôle |
|---|---|---|
| Noyau | `kernel.ts` | `createKernel({ app, modules })` relie tout ; `start()` restaure les mises à jour installées et active les modules |
| Modules | `registry.ts` | Modules versionnés avec dépendances semver, **chargés à la demande**, remplaçables à chaud ; stockage isolé par module ; `migrate()` à chaque changement de version ; `onDispose()` pour le nettoyage |
| Mises à jour | `updates.ts` | Suit **tout ce qui a une version** (module, outil, projet…) : vérification, canaux stable/bêta/dev, épinglage, application, historique avec instantanés, **retour arrière** |
| Versions | `semver.ts` | Versionnement sémantique : comparaison, plages (`^`, `~`, `>=`, `\|\|`), incréments |
| Événements | `events.ts` | Bus typé ; une erreur d'écouteur n'affecte pas les autres |
| Stockage | `storage.ts` | Adaptateurs (mémoire, localStorage), espaces de noms, `VersionedStore` avec migrations et écritures regroupées |
| Questionnaires | `questionnaire.ts`, `conditions.ts` | Questions adaptatives décrites en données ; les réponses produisent étiquettes et scores |
| Règles | `rules.ts` | Conditions → conclusions, avec justification lisible |
| Résolution | `resolver.ts`, `ai.ts` | Chaîne **règles → connaissances → calcul → IA** ; l'IA n'est appelée qu'en dernier recours, si elle est autorisée, et ses réponses sont mises en cache |
| Connaissances | `catalog.ts` | Catalogue indexé par étiquettes, recherche par mots avec taux de couverture |
| Tâches | `queue.ts` | File à priorités, concurrence limitée, progression, annulation |

### Cycle de vie d'une mise à jour de module

1. Une `UpdateSource` annonce une `Release` (version, canal, notes, code du module chargé à la demande).
2. `updates.apply(id)` : le registre arrête les modules dépendants, remplace le module, appelle `migrate(ancienneVersion)`, puis redémarre le tout.
3. La version installée est persistée ; au démarrage suivant, le noyau la restaure.
4. `updates.rollback(id)` revient à la version précédente (version livrée ou version publiée).

Un remplacement qui casserait un module dépendant (plage semver non satisfaite) est refusé.

## 2. Forge : `@eco/forge`

```
questionnaire (données) ──► règles (données) ──► plan technique (Blueprint)
                                                    │
     ┌──────────────────────────────────────────────┼─────────────────────────┐
  Forge AI (Vision, Analyse, Architecture,       Builder, Data, Render,    Update, Documentation
  Documentations, Versions, Tests,               Network, Security
  Prototypes, Références)
```

| Module | Identifiant | Ce qu'il fait aujourd'hui |
|---|---|---|
| Forge Core | `forge.core` | Projets (création, modification, versions, retour arrière), catalogues, questionnaire, plan technique, installateurs d'outils et de projets |
| Forge AI | `forge.ai` | Dossier complet du projet ; `ask()` par règles → connaissances → IA (désactivée par défaut) |
| · Vision | `forge.ai.vision` | Pitch, public, objectifs, piliers, critères de réussite |
| · Analyse | `forge.ai.analyse` | Complexité, effort, faisabilité, risques et parades, manques |
| · Architecture | `forge.ai.architecture` | Style d'architecture et couches selon le type de projet, schéma Mermaid |
| · Documentations | `forge.ai.documentation` | README du projet en Markdown |
| · Versions | `forge.ai.versions` | Feuille de route, choix du numéro de version, journal |
| · Tests | `forge.ai.tests` | Plan de tests adapté |
| · Prototypes | `forge.ai.prototypes` | Prototype : objectif, périmètre, étapes en jours |
| · Références | `forge.ai.references` | Documentation officielle et guides reconnus |
| Forge Builder | `forge.builder` | Plan de construction ; squelette portable (`forge.json`, schémas, dossiers, README) |
| Forge Data | `forge.data` | Collections et champs sans code, validation, JSON Schema |
| Forge Update | `forge.update` | Mises à jour des modules, outils et projets |
| Forge Network | `forge.network` | Plan de publication, connectivité, connecteurs de publication, archive |
| Forge Render | `forge.render` | Profils d'export, file de rendu |
| Forge Security | `forge.security` | Audit : secrets, données personnelles, licences, services tiers |
| Forge Documentation | `forge.documentation` | Documentation de Forge, générée depuis les modules installés |

Les **outils** (Studio audio, Atelier 3D, Laboratoire moteur…) sont déclarés dans `catalog/tools.ts` avec leur version et leur maturité (`disponible`, `prototype`, `prévu`). Les studios marqués `prévu` sont conçus et planifiés, pas encore construits : ce sont les prochains chantiers.

### Ajouter quelque chose sans toucher au moteur

- **Une question** : `questionnaire.ts` (données).
- **Une recommandation** : une règle dans `rules.ts`.
- **Une technologie ou un outil** : `catalog/`.
- **Une nouvelle version d'un module ou d'un outil** : une entrée dans `releases/index.ts` (plus tard : une source de mises à jour en ligne).

## 3. Efficacité

- Seuls les manifestes sont en mémoire au démarrage ; chaque module est un fichier séparé (1 à 14 Ko), chargé à son activation.
- Le cerveau n'a aucune dépendance ; Forge n'utilise ni framework CSS ni police externe.
- Écritures de stockage regroupées, index inversé pour les catalogues, cache LRU pour les réponses.

## 4. Brancher Hope et Boreal

```ts
import { createKernel } from '@eco/core';
const kernel = createKernel({ app: 'hope', modules: [/* modules de Hope */] });
await kernel.start();
```

Hope pourra notamment reprendre : `VersionedStore` (ses données ont déjà besoin de migrations), le moteur de questionnaires (bilans de bien-être) et la chaîne de résolution (règles avant l'appel à Gemini).
