# @eco/sync — Forge Sync

Travailler sur **plusieurs appareils** sans jamais perdre une modification, et sans jamais
transmettre un secret.

> **En clair** : sur l'ordinateur, vous créez un **paquet** (un fichier), protégé par un mot de passe.
> Vous le portez sur l'autre appareil (clé USB, dossier partagé, e-mail) et vous l'ouvrez dans
> « Synchronisation ». Forge vous montre d'abord **ce qui changerait**, sans rien toucher. Si un même
> projet a été modifié des deux côtés, c'est **vous** qui choisissez la version à garder. Tout ce qui
> est remplacé est sauvegardé avant : « Annuler la dernière synchronisation » remet tout comme avant.

## Fichiers

| Fichier | Rôle |
|---|---|
| `src/engine.ts` | `SyncEngine` : aperçu, création du paquet, lecture, plan, application, annulation, journal |
| `src/clock.ts` | Horloges de version : comparer (avant, après, égal, **concurrent** = conflit), fusionner, avancer |
| `src/history.ts` | Historiques d'Evolution : vérification (chaque version par son empreinte), fusion sans perte |
| `src/crypto.ts` | Chiffrement du paquet : AES-256-GCM, clé dérivée du mot de passe (PBKDF2-SHA-256, 600 000 itérations) |
| `../packages/contracts/src/sync.ts` | Format du paquet (Zod), validé à la réception |

## Comment l'utiliser

L'application déclare des **sources** : pour chaque sorte d'élément, comment les lister, les
vérifier, les écrire et, si besoin, les fusionner (Forge : `apps/forge-web/src/sync.ts`).

```ts
const engine = new SyncEngine({ brand: 'forge', storage, sources, gate });
const { text } = await engine.exportPackage({ password: 'phrase de passe' });   // appareil A
const pkg = await engine.readPackage(text, 'phrase de passe');                  // appareil B
const plan = await engine.plan(pkg);                     // rien n'est modifié
await engine.apply(plan, { 'draft:prj_x': 'local' });    // un choix par conflit ; approbation data.migrate
await engine.undoLast();                                 // si besoin
```

## Règles garanties (et testées)

- **Aucun écrasement silencieux** : modification des deux côtés = conflit tranché par l'humain ;
  application refusée si l'appareil a changé depuis le plan ; sauvegarde avant remplacement ; annulation.
- **Secrets jamais transmis** : exclus du paquet, et un paquet qui en contiendrait est refusé à la
  réception. Sensibilité `secret` : jamais ; `confidential` : seulement avec l'accord de Forge Control.
- **Jamais synchronisés** : réglages et journal de Forge Control, politique de l'IA, journaux d'exécution.
- **Les suppressions ne se propagent pas.**
- Chaque élément reçu est vérifié (empreinte, marque, forme) par sa source avant d'être proposé.

Voir `docs/ARCHITECTURE.md` §4.6, `docs/SECURITY.md` §8 et les décisions ADR-054 à ADR-061.

## Tests

`pnpm test -- sync/test` : horloges, plan, conflits, modification locale après le plan, fusion
d'historiques, sauvegarde et annulation, secrets, confidentiels, chiffrement, paquets abîmés.
