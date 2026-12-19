import { test, expect, type Page } from '@playwright/test';
import { decodePng } from './png.ts';

// Laboratoire moteur (phase 14a) : le moteur Rust + wgpu, compilé en WebAssembly, dessine vraiment.
// Ce fichier tourne dans le projet Playwright « engine » : Chromium y a WebGPU grâce au rendu
// logiciel SwiftShader (voir playwright.config.ts). WebGL2 y est aussi disponible.
//
// Limite connue de Chromium sans écran : dès qu'un canvas WebGPU est configuré, la carte graphique
// est « détruite » (aucun compositeur pour l'afficher). Le moteur continue de tourner sans rien
// dessiner. On vérifie donc les pixels de WebGPU par le diagnostic hors écran (« Vérifier
// WebGPU »), ceux de WebGL2 à l'écran et en photo, et le rendu natif par les tests cargo.

/** Le fond de la scène, en sRGB (engine-render : BACKGROUND_SRGB). */
const BACKGROUND = [15, 18, 28];

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

const close = (a: number[], b: number[], tolerance: number) => a.every((v, i) => Math.abs(v - b[i]!) <= tolerance);
const frames = async (page: Page) => Number(await page.locator('canvas.engine-canvas').getAttribute('data-engine-frames'));

/** Comme Tauri sur ordinateur (freezePrototype) : le module WebAssembly doit fonctionner. */
async function open(page: Page, init?: () => void) {
  await page.addInitScript(() => Object.freeze(Object.prototype));
  if (init) await page.addInitScript(init);
  await page.goto('/#/moteur');
  await expect(page.getByRole('heading', { name: 'Laboratoire moteur' })).toBeVisible();
}

/** Vérifie qu'une image montre le fond dans un coin et le cube au centre. */
function expectScene(pixel: (x: number, y: number) => number[], width: number, height: number) {
  const corner = pixel(3, 3);
  const center = pixel(Math.floor(width / 2), Math.floor(height / 2));
  expect(close(corner, BACKGROUND, 6), `coin : ${corner}`).toBe(true);
  expect(close(center, BACKGROUND, 30), `centre : ${center}`).toBe(false);
}

/**
 * Le moteur a dessiné plusieurs images, et sa photo (rendu hors écran relu par le moteur) montre
 * la scène. `onScreen` vérifie aussi la capture d'écran du canvas : Chromium sans écran ne montre
 * pas les canvas WebGPU dans ses captures, mais montre bien les canvas WebGL2.
 */
async function expectCube(page: Page, onScreen: boolean) {
  await expect.poll(() => frames(page), { timeout: 20_000 }).toBeGreaterThan(5);
  await page.getByRole('button', { name: /Photo/ }).click();
  const photo = page.getByLabel('Photo de la scène');
  await expect(photo).toBeVisible();
  const shot = await photo.evaluate((c: HTMLCanvasElement) => ({ width: c.width, height: c.height, data: Array.from(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data) }));
  expectScene((x, y) => shot.data.slice((y * shot.width + x) * 4, (y * shot.width + x) * 4 + 3), shot.width, shot.height);
  if (onScreen) {
    const image = decodePng(await page.locator('canvas.engine-canvas').screenshot());
    expectScene(image.pixel, image.width, image.height);
  }
}

test('le moteur démarre en WebGPU, se met en pause, reprend et s’arrête', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  const device = page.getByRole('heading', { name: 'Cet appareil' }).locator('..').locator('..');
  await expect(device).toContainText(/WebGPU\s*disponible/);
  await page.getByRole('button', { name: 'Démarrer le moteur' }).click();
  await expect(page.locator('canvas.engine-canvas')).toHaveAttribute('data-engine-api', 'webgpu', { timeout: 20_000 });
  await expect(page.getByTestId('engine-api')).toHaveText('WebGPU');
  // Rendu logiciel : la qualité légère est choisie d'office.
  await expect(page.getByLabel('État du moteur')).toContainText(/Légère/);
  await expect.poll(() => frames(page), { timeout: 20_000 }).toBeGreaterThan(5);

  await page.getByRole('button', { name: 'Pause' }).click();
  await page.waitForTimeout(700);
  const paused = await frames(page);
  await page.waitForTimeout(1200);
  expect(await frames(page)).toBe(paused);
  await page.getByRole('button', { name: 'Reprendre' }).click();
  await expect.poll(() => frames(page), { timeout: 10_000 }).toBeGreaterThan(paused);

  await page.getByRole('button', { name: 'Arrêter' }).click();
  await expect(page.getByText('Moteur arrêté')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Démarrer le moteur' })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('Vérifier WebGPU : la scène d’essai est dessinée juste, hors écran', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await page.getByRole('button', { name: 'Vérifier WebGPU' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'WebGPU dessine correctement' })).toBeVisible({ timeout: 20_000 });
  const image = page.getByLabel('Image de vérification WebGPU');
  await expect(image).toBeVisible();
  const shot = await image.evaluate((c: HTMLCanvasElement) => ({ width: c.width, height: c.height, data: Array.from(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data) }));
  expectScene((x, y) => shot.data.slice((y * shot.width + x) * 4, (y * shot.width + x) * 4 + 3), shot.width, shot.height);
  expect(errors).toEqual([]);
});

test('WebGL2 forcé : le mode de secours dessine la même scène', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page);
  await page.getByLabel(/Forcer WebGL2/).check();
  await page.getByRole('button', { name: 'Démarrer le moteur' }).click();
  await expect(page.locator('canvas.engine-canvas')).toHaveAttribute('data-engine-api', 'webgl2', { timeout: 20_000 });
  await expect(page.getByTestId('engine-api')).toHaveText('WebGL2 (secours)');
  await expectCube(page, true);
  expect(errors).toEqual([]);
});

test('sans WebGPU (Linux, anciens téléphones), le moteur passe tout seul à WebGL2', async ({ page }) => {
  const errors = watchErrors(page);
  await open(page, () => Object.defineProperty(Navigator.prototype, 'gpu', { get: () => undefined, configurable: true }));
  await expect(page.getByText(/Le moteur utilisera WebGL2/)).toBeVisible();
  await page.getByRole('button', { name: 'Démarrer le moteur' }).click();
  await expect(page.locator('canvas.engine-canvas')).toHaveAttribute('data-engine-api', 'webgl2', { timeout: 20_000 });
  await expectCube(page, true);
  expect(errors).toEqual([]);
});

test('le Laboratoire moteur se trouve dans la navigation et la palette d’actions', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Que veux-tu forger/ })).toBeVisible();
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Palette d’actions' });
  await expect(palette).toBeVisible();
  await page.keyboard.type('webgpu');
  await expect(palette.getByRole('option').first()).toContainText('Laboratoire moteur');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Laboratoire moteur' })).toBeVisible();
  await expect(page).toHaveURL(/#\/moteur$/);
});
