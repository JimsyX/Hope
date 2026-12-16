# @eco/control — Forge Control

> **En clair** : Control est le « permis de construire » de Forge. Toute action sensible
> (installer, supprimer, restaurer, exécuter, publier, envoyer des données confidentielles
> à une IA distante) doit obtenir une autorisation. Un humain décide ; tout est noté dans
> un journal que personne ne peut modifier sans que cela se voie.

## Fonctionnement

```
action sensible ─▶ porte (Gate) ─▶ Control.check(acteur, action, portée)
                                     ├─ allow : passe (journalisé)
                                     ├─ deny  : refusée (journalisé)
                                     └─ ask   : demande d'approbation ─▶ un humain décide
                                                 ├─ refus : l'action n'a pas lieu
                                                 └─ accord : autorisation à usage unique,
                                                    vérifiée puis consommée avant d'agir
```

- **Le cœur ne connaît pas Control** : il reçoit une simple porte (`Gate`, dans `@eco/core`).
  `UpdateManager` (installer, revenir en arrière) et Forge Core (modifier, supprimer un projet)
  la franchissent avant d'agir.
- **Politique par défaut** (`DEFAULT_POLICY`, voir `docs/SECURITY.md` §3). Toute action inconnue est **refusée**.
- **Règles** : un humain peut assouplir ou durcir une décision. La publication (`deploy`) et l'envoi
  de données confidentielles à une IA distante (`ai.cloud.sensitive`) demandent **toujours** une approbation.
- **Seul un humain décide** : un agent IA, un module ou le système ne peuvent jamais approuver.
- **Autorisation** (`ApprovalGrant`) : à usage unique, limitée à une action et à une portée, et elle expire (2 min).
- **Demande** : elle expire au bout de 10 min sans réponse. L'action est alors refusée.
- **Marques isolées** : une instance par marque. Une portée d'une autre marque est refusée.
- **Journal** : ajout seul, chaque entrée contient l'empreinte SHA-256 de la précédente.
  `audit.verify()` détecte une entrée modifiée, supprimée ou réordonnée. Les secrets sont masqués.

## Utilisation

```ts
import { Control, LOCAL_USER } from '@eco/control';

const control = await Control.create({ brand: 'forge', storage });
const forge = createForge({ storage, gate: control.gate(LOCAL_USER) });

control.subscribe(() => afficher(control.pending()));      // interface
control.decide(demande.id, LOCAL_USER, 'approve');          // décision humaine
```

## Limites connues (à traiter dans les phases suivantes)

- En web pur, Control tourne dans la page : il protège contre les erreurs et contre une IA
  qui agirait seule, mais pas contre un script malveillant exécuté dans la page. Sur desktop
  (phase 5), les vérifications passent dans le backend Rust, avec une fenêtre d'approbation native.
- Les demandes en attente ne survivent pas à un rechargement de la page (elles sont alors abandonnées).
