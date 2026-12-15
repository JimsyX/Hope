# Écosystème Forge · Hope · Boreal

Trois applications, **un seul cerveau** :

| Application | Rôle | État |
|---|---|---|
| **Forge** (`apps/forge`) | Outils de création sans code : musique, vidéo, 3D, jeux, moteurs graphiques, applications, sites, publication | En construction : socle complet, 17 modules |
| **Hope** (`apps/hope`) | Bien-être et maison (inventaire, recettes, ménage gamifié) | Application existante, à brancher sur le cerveau |
| **Boreal** (`apps/boreal`) | Divertissement et jeux | À venir |

Le cerveau, `@eco/core` (`packages/core`), contient tout ce qui sert aux trois : modules versionnés, mises à jour avec retour arrière, événements, stockage, questionnaires, règles et IA de dernier recours.

## Démarrer

Prérequis : Node.js 22.12 ou plus et pnpm 10 (`corepack enable` l'active automatiquement).

```bash
pnpm install
pnpm dev:forge     # Forge sur http://localhost:3001
pnpm test          # tests du cerveau, de Forge et de Hope
pnpm typecheck
pnpm build:forge   # version de production (apps/forge/dist)
```

Hope : `pnpm dev:hope`. La clé `GEMINI_API_KEY` se place dans `apps/hope/.env.local` ; elle reste côté serveur (relais) et n'est jamais envoyée au navigateur.

## Organisation

```
packages/
  core/     @eco/core  — le cerveau commun (aucune dépendance)
  forge/    @eco/forge — modules et logique de Forge (sans interface)
apps/
  forge/    interface de Forge (React + Vite)
  hope/     application Hope
  boreal/   à venir
docs/
  ARCHITECTURE.md
```

Pour comprendre le fonctionnement interne : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
