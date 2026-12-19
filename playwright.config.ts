import { defineConfig, devices } from '@playwright/test';

// Tests de bout en bout : vérifient les parcours réels dans un navigateur.
// Lancer : pnpm test:e2e (construit Forge, Hope et Boreal puis les sert en local).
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
    { name: 'desktop', testIgnore: /engine\.spec\.ts$/, use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 900 } } },
    // Moteur graphique (14a) : WebGPU par le rendu logiciel SwiftShader, sans carte graphique.
    {
      name: 'engine',
      testMatch: /engine\.spec\.ts$/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1360, height: 900 },
        launchOptions: { args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader'] },
      },
    },
  ],
  webServer: [
    {
      command: 'pnpm build:forge && pnpm --filter @eco/forge-app exec vite preview --port 4173 --strictPort',
      url: 'http://localhost:4173/',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'pnpm --filter @eco/hope build && pnpm --filter @eco/hope exec vite preview --port 4174 --strictPort',
      url: 'http://localhost:4174/',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'pnpm --filter @eco/boreal build && pnpm --filter @eco/boreal exec vite preview --port 4175 --strictPort',
      url: 'http://localhost:4175/',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
