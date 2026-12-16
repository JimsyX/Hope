# Boreal — ludothèque

Premier pas de Boreal : une **ludothèque** qui accueille les jeux créés avec Forge.

> **En clair** : dans Forge, vous créez un projet de type « Jeu vidéo » et vous téléchargez son
> archive. Dans Boreal, « Ajouter un jeu créé avec Forge » le range dans votre ludothèque. Boreal ne
> lit jamais les données de Forge ni de Hope : un jeu n'y entre que si vous lui donnez le fichier.

## Lancer

```bash
pnpm install       # à la racine du dépôt
pnpm dev:boreal    # http://localhost:3100
```

## Ce qui existe

- Ajouter un jeu depuis une archive `.forge.json` de Forge ; tout autre type de projet est refusé avec
  une explication. Même jeu, version plus récente : mise à jour, l'ancienne version est notée ; version
  plus ancienne : refusée.
- Favoris, retrait avec « Annuler ».
- Données dans l'espace `eco:boreal:library:*` (format versionné du cerveau commun).
- Identité visuelle propre (nuit polaire et aurores), aucune ressource externe, CSP stricte.

## Ce qui n'existe pas encore

- **Jouer** : il faudra que Forge sache exporter une version jouable d'un jeu ; le bouton est affiché
  désactivé, avec cette explication.
- Comptes, partage, catalogue en ligne.

## Fichiers

| Fichier | Rôle |
|---|---|
| `src/library.ts` | `BorealLibrary` : lecture des archives de Forge, ludothèque, favoris, retrait/annulation |
| `src/App.tsx`, `src/styles.css` | Interface |
| `test/library.test.ts` | Tests de la ludothèque |
