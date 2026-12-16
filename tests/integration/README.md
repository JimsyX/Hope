# Tests d'intégration entre phases

Les tests de chaque paquet vérifient ses règles une par une. Ceux-ci vérifient les **coutures** :
les modules de plusieurs phases branchés ensemble, exactement comme dans l'application.

`device.ts` construit un « appareil » Forge complet : un seul stockage, les mêmes espaces que
l'application (`apps/forge-web/src/project-spaces.ts`), Forge Control comme unique porte
d'autorisation, les vraies sources de synchronisation (`apps/forge-web/src/sync-sources.ts`), et un
humain simulé qui voit chaque demande d'approbation et y répond (oui, non, ou plus tard).

| Fichier | Ce qui est vérifié |
|---|---|
| `project-lifecycle.test.ts` | questionnaire → Blueprint → Visual Studio → Code Studio → tests dans le Runtime → proposition → intégration → retour en arrière ; propositions invalides ou contenant un secret arrêtées |
| `sync-devices.test.ts` | projet, historique et brouillon passés d'un appareil à l'autre (paquet chiffré) ; conflits tranchés par l'humain et annulation ; confidentiel et secrets ; paquet trafiqué |
| `agents-and-ai.test.ts` | l'Architecte propose, l'humain intègre ; un agent ne peut ni intégrer ni s'approuver ; un projet confidentiel reste local sauf accord ; un secret ne part jamais ; politique élargie seulement avec accord |
| `updates-and-runtime.test.ts` | mises à jour de modules soumises à accord et conservées après redémarrage ; exécution refusée, boucle infinie arrêtée, réseau absent |

```bash
pnpm test tests/integration
```
