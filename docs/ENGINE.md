# Le moteur graphique de Forge

_Statut : **phase 14a terminée** (fondations) · Zone : **Builder** (sauf les fichiers de construction, en Core) · Décisions : ADR-111 à ADR-116_

> **En clair** : un moteur graphique est le programme qui dessine une scène (des objets, une caméra, de la lumière) plusieurs dizaines de fois par seconde. Forge construit le sien, en **Rust**, pour qu'il soit rapide, sûr et identique sur le web, l'ordinateur et Android. Le jeu ou l'application que tu crées avec Forge, et que Boreal lira, tournera sur ce moteur.

## 1. Ce qui existe après 14a

- Une **scène d'essai** : un cube coloré qui tourne, éclairé, avec un fond sombre.
- La page **« Laboratoire moteur »** de Forge (dans le menu, ou Ctrl K puis « webgpu » ; adresse `#/moteur`) :
  - démarrer, mettre en pause, reprendre, arrêter le moteur ;
  - **📷 Photo** : le moteur redessine la scène à part et la montre ;
  - « Forcer WebGL2 » : essayer le mode de secours ;
  - « Vérifier WebGPU » : un dessin à part, analysé pixel par pixel ;
  - ce que le moteur a choisi : technologie (WebGPU ou WebGL2), carte graphique, qualité, lissage des bords (MSAA), taille, images par seconde.
- Les mêmes fichiers servent au web, à l'ordinateur (Windows, Linux) et à Android : le moteur est compilé une fois en **WebAssembly** et chargé par la fenêtre de l'application.

## 2. Architecture (option B validée)

```
engine/                              Espace de travail Rust (Cargo) — Builder
├─ Cargo.toml, Cargo.lock            Versions des bibliothèques — Core
└─ crates/
   ├─ engine-core/                   Sans carte graphique : mathématiques (glam), horloge,
   │                                 capacités de l'appareil et profils de qualité, scène d'essai
   ├─ engine-render/                 Dessin avec wgpu : maillages, nuanceur WGSL, rendu
   │                                 hors écran, MSAA ; testé sur une vraie carte (logicielle)
   └─ engine-web/                    Pont vers la page (wasm-bindgen) : démarrage sur un
                                     <canvas>, boucle d'images, photo, vérification WebGPU
packages/engine/                     @eco/engine — Builder
├─ scripts/build.mjs                 Construction du WebAssembly — Core
├─ src/index.ts                      Façade TypeScript : startEngine, followPage, erreurs en français
└─ pkg/                              Résultat de la construction (non versionné)
apps/forge-web/src/engine.ts         Chargement à la demande du moteur
apps/forge-web/src/views/EngineLab.tsx   Page « Laboratoire moteur »
```

- **Une seule direction** : la page parle à `@eco/engine`, qui parle au WebAssembly. Le moteur ne connaît ni React, ni Forge Core, ni le stockage.
- **Chargé à la demande** : le WebAssembly (≈ 2,4 Mo, ≈ 845 Ko compressé) n'est téléchargé qu'à l'ouverture du Laboratoire.
- **Un seul nuanceur** écrit en WGSL ; wgpu le traduit pour WebGPU, WebGL2, Vulkan, Metal ou DirectX. Un test vérifie qu'il se traduit bien en GLSL ES 3.0 (WebGL2).
- **Plus tard** (après 14f) : le même code Rust pourra être compilé **nativement** (sans WebAssembly) pour les exports Windows/Linux (14k).

## 3. Les six décisions approuvées

1. **Rust + wgpu**, compilé en WebAssembly ; l'éditeur reste en React (ADR-111).
2. **ECS** : `bevy_ecs` utilisé seul, derrière notre propre façade, à partir de 14b (ADR-112).
3. **WebGPU d'abord, WebGL2 en secours** ; les fonctions avancées (calcul, ombres complexes) seront réservées à WebGPU (ADR-113).
4. **Zones** : `engine/` est Builder ; la frontière de sécurité reste Core (ADR-114).
5. **Aucun code d'utilisateur dans le moteur** avant la phase de logique (14h) ; ensuite seulement dans la bulle isolée du Runtime (ADR-114).
6. **Une seule sous-phase à la fois**, en commençant par 14a.

## 4. Principe « Android à égalité »

Tu veux créer et publier autant que possible depuis **toutes** les versions, Android compris (ADR-115). Cinq règles :

1. **Aucune fonction réservée à l'ordinateur sans raison mesurée.** Si une fonction manque sur Android, la raison est écrite.
2. **Le profil « Légère » existe dès le départ** (`rt-low`) : il est choisi automatiquement sur téléphone, carte logicielle ou appareil sans calcul GPU.
3. **Le tactile est un mode de commande à part entière** : l'éditeur de scène (14e) se pilote au doigt comme à la souris.
4. **Rien n'exige un serveur** : construire, signer et publier fonctionne sur l'appareil ; GitHub n'est qu'une option.
5. **Les tests couvrent le mode de secours** (WebGL2, carte logicielle), pas seulement le meilleur cas.

## 5. Publier un APK depuis toutes les versions (prévu en 14g)

- **Lecteurs modèles** : des APK « lecteurs » déjà construits par la CI, qui ne contiennent que le moteur. Forge y ajoute le projet (scène, images, sons), puis **signe** le résultat avec du code Rust. Le Rust de Tauri tourne aussi sur Android : la publication marche donc **depuis le téléphone**, sans Android Studio.
- **Option nuage** : construction par GitHub Actions pour ceux qui le souhaitent.
- **Clé de publication par utilisateur**, gardée dans le coffre-fort sécurisé, jamais affichée, jamais synchronisée. Elle sera demandée en 14g : **aucune clé n'est créée avant ton accord**.
- **Nouvelle permission humaine uniquement** : « Publier une application » (passe par Forge Lab).
- Format **AAB** (Google Play) : plus tard (14k).

## 6. Feuille de route du moteur

| Sous-phase | Contenu | Critère de sortie |
|---|---|---|
| **14a · Fondations** ✅ | Espace Rust, wgpu, WebAssembly, scène d'essai, Laboratoire moteur, profils de qualité, CI | Le cube s'affiche sur le web, l'ordinateur et Android ; rendu vérifié au pixel (carte logicielle) |
| 14b · ECS et boucle de jeu | `bevy_ecs` derrière une façade, entités/composants, pas de temps fixe | 10 000 entités mises à jour dans le budget d'une image sur téléphone |
| 14c · Rendu 3D/2D | Caméras, matériaux, lumières, sprites, texte | Scène 3D et scène 2D de référence comparées au pixel |
| 14d · Ressources en Rust | Images, modèles glTF, sons ; cache ; budgets | Chargement sans blocage, limites de taille respectées |
| 14e · Éditeur de scène | Placer, déplacer, sélectionner (souris **et** tactile), annuler | Une scène créée au doigt sur Android est identique à celle de l'ordinateur |
| 14f · Lecteur universel et format v2 | Format de projet v2, lecteur unique utilisé par Boreal | Un jeu créé dans Forge se lance dans Boreal |
| 14g · Publication APK | Lecteurs modèles, injection, signature en Rust, permission « Publier » | Un APK publié depuis Android s'installe et se lance |
| 14h · Logique de jeu | Règles visuelles, puis scripts dans la bulle isolée | Aucun script ne sort de la bulle (tests d'évasion) |
| 14i · Physique et audio | Collisions, corps rigides, sons spatialisés | Scènes de référence stables |
| 14j · Graphes de nuanceurs et effets | Matériaux visuels, effets d'écran | Repli WebGL2 documenté pour chaque effet |
| 14k · Exports Windows/Linux et AAB | Moteur natif, AAB pour Google Play | Exécutables et AAB construits par la CI |

## 7. Plateformes

| Version | Technologie choisie par défaut | Remarque |
|---|---|---|
| Web (Chrome, Edge) | WebGPU | WebGL2 si WebGPU manque |
| Web (Firefox, Safari) | WebGPU selon la version, sinon WebGL2 | — |
| Windows (WebView2) | WebGPU | — |
| Linux (WebKitGTK) | **WebGL2** | WebKitGTK n'a pas WebGPU par défaut |
| Android 12+ (WebView récente) | WebGPU sur Qualcomm/ARM, sinon WebGL2 | Profil « Légère » automatique |
| Android plus ancien | WebGL2 | Profil « Légère » |

La CSP de l'application n'a pas changé : elle autorisait déjà le WebAssembly (`'wasm-unsafe-eval'`).

## 8. Comment c'est testé

- **Rust sans carte** (`engine-core`) : capacités, qualité, horloge, caméra (le cube reste toujours visible).
- **Rust avec une vraie carte** (`engine-render/tests/offscreen.rs`) : la scène est dessinée à 96 × 64, puis relue pixel par pixel : cube sur fond, sRGB manuel identique à une cible sRGB, MSAA, cube qui bouge. Dans la CI, la carte est **lavapipe** (Vulkan logiciel) et le test échoue si aucune carte n'est trouvée (`ENGINE_REQUIRE_GPU=1`).
- **Nuanceur** : validé par naga et traduit en GLSL ES 3.0.
- **Façade TypeScript** (Vitest) : boucle, pause, arrêt, plantage, photo, WebGL2 forcé, messages d'erreur.
- **Navigateur** (Playwright, projet `engine`, carte logicielle SwiftShader) : démarrer, pause, reprendre, arrêter ; WebGL2 forcé (capture d'écran et photo analysées) ; repli WebGL2 quand `navigator.gpu` manque ; vérification WebGPU ; accès par la palette.
- **Limite connue** : dans Chromium **sans écran**, configurer un canvas WebGPU détruit la carte virtuelle. Le test WebGPU dessine donc **hors écran** (« Vérifier WebGPU »). Sur un vrai appareil, le canvas WebGPU fonctionne normalement ; c'est à vérifier sur ton téléphone et ton ordinateur.

## 9. Budgets et construction

- WebAssembly : **4 Mio au maximum** (vérifié par `build.mjs`) ; actuellement ≈ 2,4 Mo.
- `pnpm engine:build` construit le moteur ; `pnpm test:engine` lance les tests Rust.
- Le dossier `packages/engine/pkg/` n'est **pas versionné** : la CI le construit avec l'action `.github/actions/engine` (même version de `wasm-bindgen` que `Cargo.lock`, vérifiée).
- Outils nécessaires en local : Rust (cible `wasm32-unknown-unknown`) et `wasm-bindgen-cli` à la version de `Cargo.lock`. Sans eux, Forge fonctionne ; seul le Laboratoire affiche « Le moteur n'est pas construit ».

## 10. Sécurité

- Le moteur **n'exécute aucun code d'utilisateur** (14a–14g) ; il ne lit ni fichiers, ni réseau, ni secrets.
- Les fichiers qui décident **quoi** est construit (`Cargo.toml`, `Cargo.lock`, `build.mjs`, l'action de CI) sont en **Core** : Forge ne peut pas les modifier lui-même.
- Une erreur de la carte graphique est comptée et affichée ; une carte perdue arrête proprement le moteur, sans planter l'application.
