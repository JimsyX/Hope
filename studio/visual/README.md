# @eco/visual-studio — Visual Studio

Le Visual Studio montre un projet sous forme de **graphe** et permet de le modifier à la souris.
Le graphe n'est qu'une **vue du Blueprint** : il ne contient rien d'autre, et chaque geste devient
une modification du Blueprint, vérifiée par le validateur. Ce paquet ne contient aucune interface ;
le dessin (XYFlow) vit dans `apps/forge-web/src/views/VisualStudio.tsx`.

## Le parcours

```
Blueprint du brouillon ──blueprintToGraph──► graphe ──layoutGraph──► dessin (une bande par couche)
        ▲                                                                 │ geste (glisser, relier…)
        └──────────── applyToDraft ◄── applyEdit (nouveau Blueprint ou explication) ◄┘
                          │
                          └─► analyseDraft : structure + cohérence + code, problème → élément du graphe
```

- **Même brouillon que le Code Studio** : une modification visuelle apparaît dans l'onglet Code
  (et inversement). On propose ensuite le brouillon par Evolution, comme d'habitude ; la version
  stable ne change qu'après intégration, avec Control.
- **Gestes** (`VisualEdit`) : ajouter, modifier ou retirer un composant ; le déplacer de couche ;
  ajouter, renommer ou retirer une couche ; relier deux éléments, changer ou retirer une relation.
  Chaque geste refusé l'est avec une explication (cycle de dépendances, élément inconnu, chemin
  hors du projet, relation en double…). Les extensions `x-…` du Blueprint sont conservées.
- **Fichier de départ** (`starterFile`) : un nouveau chemin de composant sans fichier reçoit, si on
  le demande, un fichier minimal (`src/physique/**` → `src/physique/index.ts`) : le code suit le plan.
- **Annuler** (`undoStep`) : seulement si le Blueprint n'a pas changé depuis (rien n'est écrasé).
- **Disposition** (`layoutGraph`) : calculée, jamais enregistrée ; le même Blueprint donne toujours
  le même dessin. Glisser un composant dans une autre bande change sa couche, et rien d'autre.
- **Vue allégée** (`focusGraph`) : par défaut, seuls les modules Forge reliés à un composant sont
  dessinés (un projet issu du questionnaire en compte une vingtaine).

## Tests

`pnpm vitest run studio/visual` : graphe, disposition, chaque geste (accepté ou refusé), fichiers de
départ, et l'aller-retour complet visuel → Blueprint → code, confirmé par le validateur puis proposé
dans Evolution. Parcours dans le navigateur : `tests/e2e/forge.spec.ts` (« Visual Studio »).
