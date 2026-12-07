import { defineConfig } from '@playwright/test';

/**
 * Tests de bout en bout, sur une API locale qui sert le site compilé (mêmes en-têtes de sécurité qu'en production) :
 *   npx ng build
 *   cd ../api; dotnet run --launch-profile http -- --webroot=../web/dist/web/browser --Brevo:ApiKey=
 *   cd ../web; npm run e2e
 * Aucun appel aux modèles d'IA : les actions qui en feraient sont interceptées (réponses simulées ou refus).
 * Le navigateur est le Chrome installé sur la machine (pas de téléchargement de navigateur).
 */
const baseURL = process.env['E2E_BASE_URL'] ?? 'http://localhost:5049';

export default defineConfig({
  testDir: '.',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1, // la limite de connexions par IP de l'API (10/min) s'applique aussi aux tests
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: '../e2e-report' }]],
  globalSetup: './global-setup.ts',
  globalTeardown: './global-teardown.ts',
  outputDir: '../test-results',
  use: {
    baseURL,
    channel: 'chrome',
    locale: 'fr-FR',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'tablette', use: { viewport: { width: 768, height: 1024 }, hasTouch: true }, testIgnore: /(auth|security)\.spec/ },
    { name: 'mobile', use: { viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, testIgnore: /(auth|security)\.spec/ },
  ],
});
