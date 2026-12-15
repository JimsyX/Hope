<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/drive/14R_c8_dn-4gZG-dsgd72-Qm471D8uiwg

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `pnpm install` (à la racine du dépôt)
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `pnpm dev:hope` (à la racine) ou `pnpm dev` (dans `brands/hope/apps/hope-home`)

## Sécurité de la clé API

La clé `GEMINI_API_KEY` n'est **plus** intégrée au code envoyé au navigateur.
Les appels à l'IA passent par un relais côté serveur (`server/gemini-relay.ts`),
actif avec `pnpm dev` et `pnpm preview`, et réservé à la machine locale.

- Mettre la clé dans `.env.local` (ignoré par Git), jamais dans le code.
- Le build statique (`pnpm build`) ne contient pas de relais : pour publier
  Hope en ligne, il faudra un relais serveur (prévu dans la feuille de route).
