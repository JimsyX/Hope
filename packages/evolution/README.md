# @eco/evolution

Forge Evolution : faire évoluer un projet, un module ou un outil **sans rien casser**.

> **En clair** : une modification n'arrive jamais directement dans la version stable.
> Elle est préparée à part, vérifiée (on voit exactement ce qui change et si c'est compatible),
> puis intégrée seulement si vous l'autorisez. Une sauvegarde est faite avant chaque changement,
> et on peut toujours revenir en arrière : cela crée une nouvelle version, rien n'est effacé.

```ts
import { Evolution, MemoryRepository, blueprintChecks } from '@eco/evolution';
import { GitRepository } from '@eco/evolution/git'; // Node / desktop

const evo = new Evolution({ repo, gate: control.gate(actor), target: projectId, checks: blueprintChecks() });
await evo.init({ 'forge.blueprint.json': texte }, 'humain:local');

const change = await evo.prepare({ title: 'Double saut', author: 'humain:local', changes: { 'forge.blueprint.json': nouveau } });
const report = await evo.verify(change);   // { ok, checks, diff, kinds }
await evo.integrate(change);               // approbation(s) → sauvegarde → version stable
await evo.rollback('humain:local');        // approbation « data.migrate » → nouvelle version
```

| Étape | Garantie |
|---|---|
| `prepare` | Branche `staging/…` ; la version stable (`main`) n'est pas touchée |
| `verify` | Diff ligne à ligne, contrôles, permissions nécessaires ; un changement vide échoue |
| `integrate` | Re-vérifie ; refuse si `main` a changé depuis (`ConflictError`) ; une autorisation par type d'action (`project.edit`, `fs.delete`, `deps.install`, `data.migrate`) ; sauvegarde `backup/…` |
| `rollback` | Autorisation `data.migrate` ; sauvegarde ; nouveau commit « Retour à … » |

- Dépôts : `MemoryRepository` (au-dessus d'un `StorageAdapter` ; commits adressés par SHA-256 et vérifiés à la lecture) et `GitRepository` (dépôt Git nu, commandes de plomberie, références mises à jour de façon conditionnelle).
- Contrôles fournis : `blueprintValidCheck`, `compatibilityCheck`, `installedModulesCheck`, ou `blueprintChecks()` pour les trois.
- Tests : `test/evolution.test.ts` joue le scénario complet sur les deux dépôts, avec Forge Control.
