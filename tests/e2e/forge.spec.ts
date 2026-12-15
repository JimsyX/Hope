import { test, expect, type Page } from '@playwright/test';

// Parcours complet de Forge : il garantit qu'aucune fonctionnalité n'est perdue
// lors des évolutions (réorganisation, mises à jour de dépendances…).

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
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
