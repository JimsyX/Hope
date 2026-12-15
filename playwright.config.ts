import { defineConfig, devices } from '@playwright/test';

// Tests de bout en bout : vérifient les parcours réels dans un navigateur.
// Lancer : pnpm test:e2e (construit Forge puis le sert en local).
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173/',
    trace: 'off',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 900 } } },
  ],
  webServer: {
    command: 'pnpm build:forge && pnpm --filter @eco/forge-app exec vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173/',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
