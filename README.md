# Écosystème Forge · Hope · Boreal

Trois applications, **un seul cerveau** :

| Application | Rôle | État |
|---|---|---|
| **Forge** (`apps/forge`) | Outils de création sans code : musique, vidéo, 3D, jeux, moteurs graphiques, applications, sites, publication | En construction : socle complet, 17 modules |
| **Hope** (`apps/hope`) | Bien-être et maison (inventaire, recettes, ménage gamifié) | Application existante, à brancher sur le cerveau |
| **Boreal** (`apps/boreal`) | Divertissement et jeux | À venir |

Le cerveau, `@eco/core` (`packages/core`), contient tout ce qui sert aux trois : modules versionnés, mises à jour avec retour arrière, événements, stockage, questionnaires, règles et IA de dernier recours.

## Démarrer

Prérequis : Node.js 20 ou plus.

```bash
npm install
npm run dev:forge     # Forge sur http://localhost:3001
npm test              # tests du cerveau et de Forge
npm run typecheck
npm run build:forge   # version de production (apps/forge/dist)
```

Hope : `npm run dev:hope` (la clé `GEMINI_API_KEY` se place désormais dans `apps/hope/.env.local`).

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
