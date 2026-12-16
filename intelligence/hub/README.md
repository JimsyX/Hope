# @eco/ai-hub — Intelligence Hub

L'aiguilleur de l'IA de Forge. Pour chaque demande :

1. **Classe** la sensibilité (`classify`) : un secret (clé, mot de passe) → `secret`, jamais envoyé ;
   des données personnelles (e-mail, téléphone, IBAN, sécurité sociale, carte) → `confidential`.
   Le niveau retenu est le plus élevé entre le détecté, le déclaré et celui du projet.
2. **Applique la politique** (`PolicyStore`) : mode (`local-only`, `auto`, `cloud-only`), niveaux permis
   vers l'extérieur, modèles « aperçu », coût. Par marque, avec des réglages par projet. Élargir l'accès
   aux IA distantes demande votre accord (Forge Control).
3. **Choisit le modèle** (`route`, fonction pure) : filtres stricts, puis le plus adapté, local d'abord.
4. **Demande l'autorisation** `ai.cloud.sensitive` si des données confidentielles devraient sortir.
5. **Exécute**, se replie seulement sur des modèles permis, **journalise sans contenu**.

```ts
const policy = await PolicyStore.open(storage, gate);
const hub = new Hub({ brand: 'forge', providers: [ollama()], policy, gate });
const r = await hub.run({ agent: 'assistant', parts: [{ text: 'Bonjour' }] });
forge.ai().setProvider(hubProvider(hub)); // dernier niveau : règles → connaissances → calcul → IA
```

Spécification : [docs/AI_ARCHITECTURE.md](../../docs/AI_ARCHITECTURE.md). Tests : `test/hub.test.ts`.
