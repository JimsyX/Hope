# @eco/contracts

Contrats partagés de l'écosystème, validés à l'exécution avec [Zod](https://zod.dev).

> **En clair** : un contrat décrit la forme exacte d'une donnée (un manifeste de module,
> une permission…). Tout ce qui vient de l'extérieur est vérifié avant d'être utilisé,
> et chaque problème est signalé avec son emplacement précis.

Le cœur (`@eco/core`) reste **sans dépendance** : Zod n'est utilisé qu'ici.

## Contenu

| Élément | Rôle |
|---|---|
| `ModuleManifestV1Schema` | Forme actuelle des manifestes (identique au type du cœur, vérifié par les tests) |
| `ModuleManifestV2Schema` | v1 + permissions, configuration, contrat de services, documentation, tests, compatibilité, signature |
| `upgradeManifest(v1)` | Migration v1 → v2 avec des valeurs prudentes : aucune permission, plateforme web uniquement |
| `parseManifest(input)` | Lit un v1 ou un v2, renvoie toujours un v2 valide ou la liste des problèmes |
| `manifestJsonSchema()` | JSON Schema du manifeste v2, pour les outils externes |
| `PermissionKindSchema` | Les 7 types de permissions de Forge Control (`docs/SECURITY.md`) |
| `PlatformSchema`, `BrandIdSchema` | Plateformes et marques |

## Exemple

```ts
import { parseManifest } from '@eco/contracts';

const r = parseManifest(donneesRecues);
if (!r.ok) r.error.forEach((p) => console.warn(`${p.path} : ${p.message}`));
```
