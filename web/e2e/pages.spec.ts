import { expect, test } from '@playwright/test';
import { STATE, blockAi, expectAccessible, expectNoHorizontalOverflow, ready, watch } from './helpers';

/**
 * Chaque page, sur ordinateur, tablette et téléphone : elle se charge sans erreur JavaScript ni violation de la CSP,
 * sans requête en échec, sans débordement horizontal, avec un titre, et sans violation WCAG grave (axe-core).
 * Sur ordinateur, aussi en thème sombre (contrastes).
 */
const PUBLIC = ['/', '/login', '/login?mode=register', '/mot-de-passe-oublie', '/nouveau-mot-de-passe',
  '/confidentialite', '/conditions', '/mentions-legales', '/une-adresse-qui-n-existe-pas'];
const PRIVATE = ['/aujourdhui', '/scenes', '/jeux', '/jeux/messagerie', '/jeux/qui-suis-je', '/jeux/devine', '/jeux/interprete',
  '/jeux/detective', '/jeux/repete', '/jeux/histoire', '/vocabulaire', '/profil',
  '/toeic', '/toeic/profil', '/toeic/apprendre', '/toeic/apprendre/3', '/toeic/examen', '/toeic/lecon/l-p1', '/toeic/lecon/l-p7-single',
  '/toeic/grammaire', '/toeic/grammaire/present-perfect', '/toeic/grammaire/irregular-verbs',
  '/toeic/pratiquer', '/toeic/pratiquer?ref=part:7', '/toeic/se-tester', '/toeic/se-tester?type=targeted', '/toeic/se-tester?type=mock',
  '/toeic/diagnostic'];

for (const theme of ['light', 'dark'] as const) {
  test.describe(`thème ${theme}`, () => {
    test.beforeEach(({}, info) => test.skip(theme === 'dark' && info.project.name !== 'desktop', 'thème sombre : ordinateur seulement'));

    test.describe('pages publiques', () => {
      test.use({ storageState: { cookies: [], origins: [] } });
      for (const path of PUBLIC) {
        test(`${path}`, async ({ page, baseURL }) => {
          const problems = watch(page, baseURL!);
          await page.addInitScript(t => localStorage.setItem('replique.theme', t), theme);
          await page.goto(path);
          await ready(page);
          await expectNoHorizontalOverflow(page);
          await expectAccessible(page);
          expect(problems).toEqual([]);
        });
      }
    });

    test.describe('pages connectées', () => {
      test.use({ storageState: STATE });
      for (const path of PRIVATE) {
        test(`${path}`, async ({ page, baseURL }) => {
          const problems = watch(page, baseURL!);
          await blockAi(page);
          await page.addInitScript(t => localStorage.setItem('replique.theme', t), theme);
          await page.goto(path);
          await ready(page);
          await expect(page).toHaveURL(new RegExp(path.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '$')); // pas de renvoi vers la connexion
          await expectNoHorizontalOverflow(page);
          await expectAccessible(page);
          expect(problems).toEqual([]);
        });
      }
    });
  });
}

test.describe('navigation', () => {
  test.use({ storageState: STATE });

  test('les liens de la barre et du pied de page mènent à des pages existantes', async ({ page, baseURL }) => {
    const problems = watch(page, baseURL!);
    await blockAi(page);
    await page.goto('/aujourdhui');
    await ready(page);
    const hrefs = await page.locator('header a[href], footer a[href]').evaluateAll(as => [...new Set(as.map(a => a.getAttribute('href')!))]);
    expect(hrefs.length).toBeGreaterThan(4);
    for (const href of hrefs.filter(h => h.startsWith('/'))) {
      await page.goto(href);
      await ready(page);
      await expect(page.getByRole('heading', { name: /n’est pas au programme|isn’t in the script/ }), `${href} mène à la page 404`).toHaveCount(0);
    }
    expect(problems).toEqual([]);
  });

  test('une page réservée renvoie vers la connexion sans session', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, baseURL });
    const page = await context.newPage();
    for (const path of ['/aujourdhui', '/profil', '/scene/00000000-0000-0000-0000-000000000000']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login$/);
    }
    await context.close();
  });

  test('une adresse inconnue affiche la page 404 avec des issues', async ({ page }) => {
    await blockAi(page);
    await page.goto('/jeux/nexiste-pas');
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/pas au programme/);
    await page.getByRole('link', { name: 'Scènes' }).last().click();
    await expect(page).toHaveURL(/\/scenes$/);
  });

  test('un fichier absent reçoit un 404, pas la page HTML (robots.txt servi tel quel)', async ({ request }) => {
    const robots = await request.get('/robots.txt');
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain('User-agent: *');
    // Ancien morceau de JavaScript après un déploiement : 404, pas index.html (qui casserait le chargement).
    expect((await request.get('/chunk-ANCIEN00.js')).status()).toBe(404);
    expect((await request.get('/images/absente.webp')).status()).toBe(404);
    // Une adresse de page, elle, reste servie par le routeur Angular.
    const deep = await request.get('/jeux/detective');
    expect(deep.status()).toBe(200);
    expect(deep.headers()['content-type']).toContain('text/html');
  });

  test('les vignettes chargent une version réduite de la photo', async ({ page }) => {
    await blockAi(page);
    await page.goto('/scenes');
    await ready(page);
    const card = page.locator('.scene-card img').first();
    await card.scrollIntoViewIfNeeded();
    await expect.poll(() => card.evaluate((img: HTMLImageElement) => img.currentSrc)).toMatch(/-(320|640)\.webp$/);
  });
});
