# HOPE — bien-être, outils personnels et technologies d'IA

Espace de la marque HOPE. Ses données, permissions, configurations et son identité visuelle restent
isolées des autres marques (voir `docs/ARCHITECTURE.md`, §5).

| Dossier | Contenu |
|---|---|
| `apps/hope-home/` | Application maison et bien-être (inventaire, recettes, ménage gamifié) |

- **Données** : espace `eco:hope:…` du cerveau commun (`@eco/core`). Forge et Boreal n'y ont pas accès
  (tests : `tests/brands`, `tests/e2e/brands.spec.ts`).
- **Permissions** : Forge Control est instancié par marque ; une autorisation donnée dans HOPE ne vaut
  rien ailleurs.
- **Secrets** : `secret://hope/…` ; le backend refuse une référence d'une autre marque.
- **Identité visuelle** : vert et blanc, police Plus Jakarta Sans (embarquée), Font Awesome (embarqué).
