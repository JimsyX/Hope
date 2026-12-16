import { test, expect, type Page } from '@playwright/test';

// Parcours complet de Forge : il garantit qu'aucune fonctionnalité n'est perdue
// lors des évolutions (réorganisation, mises à jour de dépendances…).

// Moteurs d'IA locaux que Forge cherche sur la machine (absents pendant les tests, sauf simulation).
const LOCAL_AI = /^http:\/\/127\.0\.0\.1:(11434|8080)\//;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    // Le navigateur signale toujours une connexion refusée : c'est attendu quand aucun moteur n'est lancé.
    if (m.type() !== 'error' || (m.text().startsWith('Failed to load resource') && LOCAL_AI.test(m.location().url))) return;
    errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

const click = (page: Page, label: string) => page.getByRole('button', { name: label, exact: false }).first().click();

/** Répond à la fenêtre d'approbation de Forge Control. */
async function decide(page: Page, verdict: 'Approuver' | 'Refuser', expected: RegExp) {
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(expected);
  await dialog.getByRole('button', { name: verdict }).click();
  await expect(dialog).toBeHidden();
}

/** Crée le projet « Luciole » via le questionnaire. */
async function createProject(page: Page) {
  await page.goto('/#/nouveau');
  await click(page, 'Jeu vidéo');
  await page.locator('textarea').fill('Un jeu de plateforme où une luciole éclaire la forêt');
  await click(page, 'Continuer');
  for (const a of ['Pour le vendre', 'Débutant', '3D', 'Plateforme', 'Oui']) await click(page, a);
  for (const p of ['Navigateur', 'Android', 'Windows']) await page.getByRole('button', { name: p }).click();
  await click(page, 'Continuer');
  for (const a of ['En ligne, synchronisées', 'Le grand public', 'Oui', 'Seul', 'Gratuit uniquement', 'Un mois']) await click(page, a);
  await page.getByPlaceholder('Mon projet').fill('Luciole');
  await click(page, 'Créer le projet');
  await expect(page.getByRole('heading', { name: /Luciole/ })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  // Chaque test part d'un stockage vide.
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
});

test('l’Atelier démarre avec les 17 modules actifs', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Atelier' })).toBeVisible();
  await expect(page.locator('.stat').first()).toContainText('17/17');
  expect(errors).toEqual([]);
});

test('questionnaire → projet → versions → retour arrière → export', async ({ page }) => {
  const errors = watchErrors(page);
  await createProject(page);

  // Chaque onglet s'affiche sans texte cassé.
  const tabs = ['Vision', 'Analyse', 'Architecture', 'Prototype', 'Versions', 'Tests', 'Données', 'Rendu', 'Publication', 'Sécurité', 'Documentation', 'Références'];
  for (const t of tabs) {
    await page.locator('.tabs a', { hasText: t }).click();
    await expect(page.locator('.content')).not.toContainText(/introuvable|undefined|NaN/);
  }

  // Blueprint v1 : valide, téléchargeable, conserve les réponses au questionnaire.
  await page.locator('.tabs a', { hasText: 'Blueprint' }).click();
  await expect(page.getByText('Valide', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Contenu du Blueprint')).toContainText('"$blueprint": "1.0.0"');
  await expect(page.getByLabel('Contenu du Blueprint')).toContainText('Un jeu de plateforme où une luciole éclaire la forêt');
  const bpFile = page.waitForEvent('download');
  await click(page, 'Télécharger forge.blueprint.json');
  expect((await bpFile).suggestedFilename()).toBe('forge.blueprint.json');

  // Nouvelle version puis retour arrière.
  await page.locator('.tabs a', { hasText: 'Versions' }).click();
  await page.getByRole('radio', { name: 'Nouvelle fonction' }).click();
  await page.getByPlaceholder('Qu’est-ce qui change ?').fill('Ajout du niveau 2');
  await click(page, 'Enregistrer la version');
  await expect(page.locator('h1 .badge')).toHaveText('v0.2.0');
  // Le retour arrière demande une approbation : refusée, rien ne change ; approuvée, il a lieu.
  await click(page, 'Revenir à la version précédente');
  await decide(page, 'Refuser', /Migrer ou restaurer/);
  await expect(page.locator('h1 .badge')).toHaveText('v0.2.0');
  await click(page, 'Revenir à la version précédente');
  await decide(page, 'Approuver', /Revenir à la version 0\.1\.0/);
  await expect(page.locator('h1 .badge')).toHaveText('v0.1.0');

  // Export de l'archive.
  await page.locator('.tabs a', { hasText: 'Rendu' }).click();
  const download = page.waitForEvent('download');
  await click(page, 'Exporter l’archive');
  expect((await download).suggestedFilename()).toBe('luciole-v0.1.0.forge.json');
  expect(errors).toEqual([]);
});

test('Evolution : préparer → vérifier → intégrer → revenir en arrière', async ({ page }) => {
  const errors = watchErrors(page);
  await createProject(page);
  await page.locator('.tabs a', { hasText: 'Blueprint' }).click();
  const content = page.getByLabel('Contenu du Blueprint');
  await expect(content).toContainText('"version": "0.1.0"');

  // 1. Préparer : la version stable ne bouge pas.
  await click(page, 'Modifier le Blueprint');
  const editor = page.getByLabel('Blueprint proposé');
  await editor.fill((await editor.inputValue()).replace('"version": "0.1.0"', '"version": "0.2.0"').replace('"name": "Luciole"', '"name": "Luciole HD"'));
  await page.getByLabel('Titre de la modification').fill('Passage en HD');
  await click(page, 'Préparer la modification');
  await expect(content).toContainText('"version": "0.1.0"');

  // 2. Vérifier : contrôles réussis, différences visibles.
  const proposal = page.locator('.card', { hasText: 'Proposition : Passage en HD' });
  await expect(proposal.getByText('Vérifiée')).toBeVisible();
  await expect(proposal.getByLabel('Différences dans forge.blueprint.json')).toContainText('+   "name": "Luciole HD"');

  // 3. Intégrer : modification ordinaire par vous → autorisée d'office et journalisée.
  await proposal.getByRole('button', { name: 'Intégrer' }).click();
  await expect(content).toContainText('"version": "0.2.0"');
  await expect(proposal).toBeHidden();

  // Une proposition qui échoue aux contrôles ne peut pas être intégrée.
  await click(page, 'Modifier le Blueprint');
  await editor.fill((await editor.inputValue()).replace('"name": "Luciole HD"', '"name": "Luciole 4K"'));
  await page.getByLabel('Titre de la modification').fill('Oubli de version');
  await click(page, 'Préparer la modification');
  const blocked = page.locator('.card', { hasText: 'Proposition : Oubli de version' });
  await expect(blocked.getByText('Bloquée')).toBeVisible();
  await expect(blocked).toContainText('doit augmenter');
  await expect(blocked.getByRole('button', { name: 'Intégrer' })).toBeDisabled();
  await blocked.getByRole('button', { name: 'Abandonner' }).click();
  await expect(blocked).toBeHidden();

  // 4. Revenir en arrière : approbation obligatoire ; un refus ne change rien.
  const history = page.getByLabel('Historique du Blueprint');
  await history.getByRole('button', { name: 'Revenir à cette version' }).click();
  await decide(page, 'Refuser', /Revenir à la version « Version initiale »/);
  await expect(page.getByRole('alert')).toContainText('Refusé');
  await expect(content).toContainText('"version": "0.2.0"');
  await history.getByRole('button', { name: 'Revenir à cette version' }).first().click();
  await decide(page, 'Approuver', /Migrer ou restaurer/);
  await expect(content).toContainText('"version": "0.1.0"');

  // L'historique est conservé, y compris après rechargement.
  await page.reload();
  await expect(history.locator('li')).toHaveCount(3);
  await expect(history).toContainText('Retour à « Version initiale »');
  expect(errors).toEqual([]);
});

test('mises à jour appliquées et conservées après rechargement', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#/mises-a-jour');
  await expect(page.getByRole('heading', { name: 'Mises à jour' })).toBeVisible();
  await click(page, 'Tout mettre à jour');
  // Une seule approbation pour l'ensemble, avec le détail de chaque élément.
  await decide(page, 'Approuver', /Références : v1\.0\.0 → v1\.1\.0/);
  await expect(page.locator('[role=status]')).toContainText('2 mise(s) à jour appliquée(s)');
  await page.reload();
  const row = page.locator('tr', { hasText: 'forge.ai.references' });
  await expect(row.locator('.badge').first()).toHaveText('v1.1.0');
  expect(errors).toEqual([]);
});

test('l’assistant répond sans erreur', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#/assistant');
  await page.getByRole('button', { name: 'Quels outils utiliser ?' }).click();
  await page.getByRole('button', { name: 'WebGPU' }).click();
  await page.getByLabel('Question').fill('Comment trouver un nom accrocheur ?');
  await click(page, 'Demander');
  await page.goto('/#/documentation');
  await page.getByPlaceholder('Rechercher…').fill('mises à jour');
  expect(errors).toEqual([]);
});

test('affichage mobile', async ({ page }) => {
  const errors = watchErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Atelier' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Contrôle : un refus n’installe rien, et tout est journalisé', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('/#/mises-a-jour');
  await click(page, 'Tout mettre à jour');
  await decide(page, 'Refuser', /Installer ou mettre à jour/);
  await expect(page.locator('[role=status]')).toContainText('Refusé');
  await page.reload();
  const row = page.locator('tr', { hasText: 'forge.ai.references' });
  await expect(row.locator('.badge').first()).toHaveText('v1.0.0');

  await page.goto('/#/controle');
  await expect(page.getByRole('heading', { name: 'Contrôle' })).toBeVisible();
  await expect(page.getByText('Intégrité vérifiée')).toBeVisible();
  const journal = page.locator('table.audit');
  await expect(journal).toContainText('Demande d’approbation');
  await expect(journal).toContainText('Refusé');

  // Une règle peut assouplir une action ordinaire, mais jamais la publication.
  await expect(page.getByLabel('Décision pour « Publier ou déployer »').locator('option[value=allow]')).toBeDisabled();
  await page.getByLabel('Décision pour « Installer ou mettre à jour »').selectOption('allow');
  await expect(journal).toContainText('Règle modifiée');
  await page.goto('/#/mises-a-jour');
  await click(page, 'Tout mettre à jour');
  await expect(page.locator('[role=status]')).toContainText('2 mise(s) à jour appliquée(s)');
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  expect(errors).toEqual([]);
});

/** Ollama simulé sur la machine locale (aucun vrai modèle pendant les tests). */
async function fakeOllama(page: Page, answer: (body: { format?: string; messages: { content: string }[] }) => string) {
  const seen: { messages: { content: string }[] }[] = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET, POST' };
  await page.route('http://127.0.0.1:8080/**', (route) => route.abort('connectionrefused'));
  await page.route('http://127.0.0.1:11434/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const path = new URL(req.url()).pathname;
    const json = (body: unknown) => route.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (path === '/api/version') return json({ version: '0.40.0' });
    if (path === '/api/tags') return json({ models: [{ name: 'qwen2.5:7b', details: { parameter_size: '7.6B' } }] });
    if (path === '/api/chat') {
      const body = req.postDataJSON() as { format?: string; messages: { content: string }[] };
      seen.push(body);
      return json({ message: { role: 'assistant', content: answer(body) }, done: true, prompt_eval_count: 20, eval_count: 10 });
    }
    return route.fulfill({ status: 404, headers: cors, body: '{}' });
  });
  return seen;
}

test('Agents : l’Analyste lit, l’Architecte propose, vous décidez', async ({ page }) => {
  const errors = watchErrors(page);
  // Aucun moteur d'IA sur la machine.
  await page.route(LOCAL_AI, (route) => route.abort('connectionrefused'));
  await createProject(page);
  await page.locator('.tabs a', { hasText: 'Agents' }).click();
  await expect(page.getByText('ils n’intègrent jamais')).toBeVisible();
  await click(page, 'Analyser le projet');
  const report = page.getByLabel('Rapport de l’Analyste');
  await expect(report).toContainText('objectif(s)');
  // Sans moteur d'IA : le rapport reste complet, avec une explication.
  await click(page, 'Analyser avec un résumé de l’IA');
  await expect(report).toContainText('Pas de résumé');

  await page.getByRole('button', { name: 'Préparer' }).first().click();
  await expect(page.locator('.notice[role=status]')).toContainText('Proposition préparée');
  await page.getByRole('link', { name: 'ouvrez l’onglet Blueprint' }).click();
  await expect(page.getByText('Proposée par un agent')).toBeVisible();
  // Rien n'est intégré tant que vous ne l'avez pas décidé.
  await expect(page.getByText(/version stable/).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('Intelligence Hub : un modèle local répond, et l’Architecte propose à partir d’un objectif', async ({ page }) => {
  const errors = watchErrors(page);
  const seen = await fakeOllama(page, (body) =>
    body.format === 'json'
      ? JSON.stringify({ title: 'Lucioles cachées', explanation: 'Donner envie d’explorer.', features: [{ name: 'Lucioles à collectionner', description: 'Des lucioles cachées dans chaque niveau' }] })
      : 'Une luciole veille, la forêt s’éclaire doucement.',
  );
  await page.goto('/#/assistant');
  await expect(page.getByRole('table', { name: 'Modèles disponibles' })).toContainText('qwen2.5:7b');
  await page.getByLabel('Autoriser l’IA en dernier recours').check();
  await page.getByLabel('Question').fill('Écris un court poème sur une luciole');
  await click(page, 'Demander');
  await expect(page.getByText('Une luciole veille')).toBeVisible();
  await expect(page.locator('.route')).toContainText('💻 Local');
  await expect(page.locator('.route')).toContainText('qwen2.5:7b');
  await expect(page.getByRole('table', { name: 'Journal de l’IA' })).toContainText('Réponse');
  // Le journal ne garde jamais le contenu.
  await expect(page.getByRole('table', { name: 'Journal de l’IA' })).not.toContainText('poème');

  // Mode « local uniquement » : quitter ce mode demanderait votre accord.
  await page.getByLabel('Mode de l’IA').selectOption('local-only');
  await page.getByLabel('Mode de l’IA').selectOption('auto');
  await decide(page, 'Refuser', /IA distante/);
  await expect(page.getByLabel('Mode de l’IA')).toHaveValue('local-only');

  await createProject(page);
  await page.locator('.tabs a', { hasText: 'Agents' }).click();
  await page.getByLabel('Objectif pour l’Architecte').fill('Donner envie d’explorer chaque niveau');
  await click(page, 'Demander à l’Architecte');
  await expect(page.locator('.notice[role=status]')).toContainText('Lucioles cachées');
  expect(seen.at(-1)!.messages.map((m) => m.content).join('\n')).toContain('Donner envie d’explorer');
  await page.getByRole('link', { name: 'ouvrez l’onglet Blueprint' }).click();
  await expect(page.getByText('Proposition : Architecte : Lucioles cachées')).toBeVisible();
  expect(errors).toEqual([]);
});

/** Ouvre l'onglet Code d'un projet et attend l'éditeur. */
async function openCode(page: Page, engine: 'monaco' | 'codemirror' = 'monaco') {
  await page.locator('.tabs a', { hasText: 'Code' }).first().click();
  await expect(page.locator(engine === 'monaco' ? '.monaco-editor' : '.cm-editor')).toBeVisible({ timeout: 20_000 });
}

/** Saisit du texte dans l'éditeur (sans fermeture automatique des guillemets). */
async function typeInEditor(page: Page, text: string, replace = false) {
  await page.locator('.studio-editor').click();
  if (replace) await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(text);
}

test('Code Studio : ouvrir, modifier, comparer, vérifier, proposer, intégrer', async ({ page }) => {
  test.setTimeout(120_000);
  // Comme dans l'application pour ordinateur (Tauri « freezePrototype ») : Monaco doit fonctionner.
  await page.addInitScript(() => Object.freeze(Object.prototype));
  const errors = watchErrors(page);
  await createProject(page);
  await openCode(page);
  await expect(page.locator('.studio-bar')).toContainText('forge.blueprint.json');

  // Créer un fichier et l'écrire.
  await page.getByLabel('Nouveau fichier').fill('src/jeu.ts');
  await page.getByRole('button', { name: 'Créer' }).click();
  await expect(page.locator('.studio-bar')).toContainText('src/jeu.ts');
  await typeInEditor(page, 'export const vitesse = ;\n');
  // L'éditeur signale l'erreur de syntaxe (analyse dans un « worker » local).
  await page.getByRole('link', { name: 'Vérifier' }).click();
  await expect(page.getByLabel('Erreurs de syntaxe')).toContainText('src/jeu.ts:1', { timeout: 20_000 });
  await typeInEditor(page, 'export const vitesse = 2;\n', true);
  await expect(page.getByLabel('Erreurs de syntaxe')).toHaveCount(0, { timeout: 20_000 });

  // Le brouillon survit à un rechargement.
  await page.reload();
  await expect(page.locator('.monaco-editor')).toBeVisible({ timeout: 20_000 });
  await page.locator('.file-list button', { hasText: 'jeu.ts' }).click();
  await expect(page.locator('.monaco-editor .view-lines')).toContainText('vitesse = 2');

  // Comparer.
  await expect(page.getByRole('link', { name: 'Modifications (1)' })).toBeVisible();
  await expect(page.getByLabel('Différences dans src/jeu.ts')).toContainText('+ export const vitesse = 2;');

  // Rechercher.
  await page.getByRole('link', { name: 'Rechercher' }).click();
  await page.getByLabel('Rechercher dans le code').fill('vitesse');
  await expect(page.getByLabel('Résultats de recherche')).toContainText('src/jeu.ts:1');

  // Vérifier : un secret dans un fichier bloque la proposition.
  await page.getByLabel('Nouveau fichier').fill('src/api.ts');
  await page.getByRole('button', { name: 'Créer' }).click();
  await typeInEditor(page, `const cle = "sk-proj-${'A'.repeat(30)}";\n`);
  await page.getByRole('link', { name: 'Vérifier' }).click();
  await click(page, 'Vérifier le brouillon');
  await expect(page.getByLabel('Contrôles du brouillon')).toContainText('À corriger');
  await expect(page.getByLabel('Contrôles du brouillon')).toContainText('ressemble à un secret');
  await click(page, 'Supprimer');
  await click(page, 'Vérifier le brouillon');
  await expect(page.getByLabel('Contrôles du brouillon')).toContainText('Prêt à proposer');

  // Proposer, puis intégrer depuis l'onglet Blueprint.
  await page.getByLabel('Titre de la proposition').fill('Vitesse du jeu');
  await page.getByRole('button', { name: 'Proposer' }).click();
  await expect(page.locator('.notice[role=status]')).toContainText('Proposition préparée : Vitesse du jeu');
  await expect(page.getByRole('link', { name: 'Modifications (0)' })).toBeVisible();
  await page.getByRole('link', { name: 'Ouvrez l’onglet Blueprint' }).click();
  const card = page.locator('.card', { hasText: 'Proposition : Vitesse du jeu' });
  await expect(card).toContainText('src/jeu.ts');
  await card.getByRole('button', { name: 'Intégrer' }).click();
  await expect(page.getByText('Proposition : Vitesse du jeu')).toHaveCount(0);
  await expect(page.getByLabel('Historique du Blueprint')).toContainText('Vitesse du jeu');

  // La version stable contient maintenant le fichier.
  await openCode(page);
  await page.locator('.file-list button', { hasText: 'jeu.ts' }).click();
  await expect(page.locator('.monaco-editor .view-lines')).toContainText('vitesse = 2');
  await expect(page.locator('.file-list .file-status')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Code Studio sur écran tactile : CodeMirror', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  const errors = watchErrors(page);
  await createProject(page);
  await openCode(page, 'codemirror');
  await expect(page.getByLabel('Éditeur', { exact: true })).toHaveValue('codemirror');
  await page.getByLabel('Nouveau fichier').fill('notes.md');
  await page.getByRole('button', { name: 'Créer' }).click();
  await page.locator('.cm-content').click();
  await page.keyboard.insertText('# Idées\n');
  await expect(page.getByRole('link', { name: 'Modifications (1)' })).toBeVisible();
  await expect(page.getByLabel('Différences dans notes.md')).toContainText('+ # Idées');
  expect(errors).toEqual([]);
  await context.close();
});
