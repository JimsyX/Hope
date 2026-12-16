# Hope — maison et bien-être

Inventaire du frigo et des placards, liste de courses, recettes anti-gaspi, ménage gamifié
(avatar, pièces, thèmes) et discussion avec Hope.

> **En clair** : Hope range ses données dans **son propre espace** du cerveau commun (`eco:hope:…`).
> Forge et Boreal n'y ont pas accès. Tout ce dont Hope a besoin pour s'afficher (styles, polices,
> icônes, avatars) est livré avec l'application : rien n'est chargé depuis Internet, elle marche hors ligne.
> Seule l'IA (recettes, discussion) passe par un relais qui garde la clé côté serveur.

## Lancer

```bash
pnpm install          # à la racine du dépôt
pnpm dev:hope         # http://localhost:3000
```

Pour l'IA : mettre `GEMINI_API_KEY` dans `brands/hope/apps/hope-home/.env.local` (ignoré par Git).
Sans clé, Hope fonctionne ; seules les fonctions d'IA l'indiquent.

## Organisation

| Dossier / fichier | Rôle |
|---|---|
| `App.tsx`, `components/` | Interface (React, Tailwind 3 construit localement) |
| `data/hopeStore.ts` | Données de Hope dans l'espace de la marque HOPE (`@eco/core`), reprise des anciennes données |
| `services/avatar.ts` | Avatars dessinés sur l'appareil (DiceBear embarqué), chargés au premier affichage |
| `services/aiRelay.ts`, `services/geminiService.ts` | Appels à l'IA via le relais (jamais la clé dans le navigateur) |
| `server/` | Relais IA (mode développement et `vite preview`), réservé à la machine locale |
| `test/` | Tests : relais, données et isolation |

## Données

- Inventaire, courses, progression et tâches sont rangés sous `eco:hope:home:*`, au format versionné
  du cerveau commun (migrations possibles sans perte).
- Les données des anciennes versions (`frigosmart_*`) sont **reprises** au premier lancement et
  **laissées en place** : revenir à une ancienne version de Hope ne perd rien. Si elles sont
  illisibles, elles ne sont pas reprises et restent intactes.
- Rien n'est enregistré avant la fin du chargement : l'état vide du démarrage ne peut pas écraser
  les données.

## Sécurité

- La clé `GEMINI_API_KEY` n'est **jamais** dans le code envoyé au navigateur (relais serveur).
- Version construite : politique de sécurité du contenu stricte (aucun script en ligne, aucune
  ressource externe ; images `data:` seulement pour les avatars).
- Le build statique (`pnpm build`) ne contient pas de relais : pour publier Hope en ligne, il faudra
  un relais serveur.
