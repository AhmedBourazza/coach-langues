import AxeBuilder from '@axe-core/playwright';
import { APIResponse, Page, expect } from '@playwright/test';
import { join } from 'node:path';

export const AUTH_DIR = join(__dirname, '.auth');
export const STATE = join(AUTH_DIR, 'user.json');
export const CREDENTIALS = join(AUTH_DIR, 'credentials.json');

/** Bruit extérieur toléré dans la console : le bouton Google, dont l'origine localhost n'est pas déclarée chez Google. */
const EXTERNAL_NOISE = [/GSI_LOGGER/i, /accounts\.google\.com/i];

/**
 * Surveille une page : erreurs JavaScript, erreurs de console (dont les violations de la CSP, que le navigateur
 * écrit dans la console) et requêtes vers notre serveur qui échouent (statut 4xx ou 5xx non attendu par le test).
 */
export function watch(page: Page, baseURL: string, allowedStatuses: number[] = []) {
  const problems: string[] = [];
  page.on('pageerror', e => problems.push(`erreur JS : ${e.message}`));
  page.on('console', m => {
    if (m.type() !== 'error') return;
    const text = m.text();
    if (EXTERNAL_NOISE.some(r => r.test(text))) return;
    // Les échecs réseau sont vérifiés ci-dessous, requête par requête (le message de console ne dit pas laquelle).
    if (/^Failed to load resource/.test(text)) return;
    problems.push(`console : ${text}`);
  });
  page.on('requestfailed', r => {
    if (r.url().startsWith(baseURL) && r.failure()?.errorText !== 'net::ERR_ABORTED')
      problems.push(`requête échouée : ${r.method()} ${new URL(r.url()).pathname} (${r.failure()?.errorText})`);
  });
  page.on('response', r => {
    if (!r.url().startsWith(baseURL)) return; // seulement notre serveur
    if (r.status() >= 400 && !allowedStatuses.includes(r.status()))
      problems.push(`HTTP ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`);
  });
  return problems;
}

/**
 * Coupe tout ce qui ferait travailler un modèle d'IA (scènes, jeux, voix, dictée, questions TOEIC générées) : les tests
 * de pages ne consomment ni quota ni crédit. Les lectures (GET) passent, sauf l'audio TOEIC : « pas de voix du
 * serveur » (204), comme quand la synthèse est indisponible ; la page se rabat alors sur la voix du navigateur.
 */
export async function blockAi(page: Page) {
  await page.route(/\/api\/(sessions(\/[^/]+\/(messages|end|call))?|games\/.+|speech\/.+|exams\/toeic\/generate)$/, route =>
    route.request().method() === 'GET'
      ? route.continue()
      : route.fulfill({ status: 503, json: { message: 'IA coupée pendant les tests de bout en bout.' } }));
  await page.route(/\/api\/exams\/toeic\/audio\/[^/]+\/\d+$/, route => route.fulfill({ status: 204 }));
}

/** Attend la fin des chargements (route paresseuse, données) puis le titre principal. */
export async function ready(page: Page) {
  await page.waitForLoadState('networkidle');
  await expect(page.locator('h1').first()).toBeVisible();
}

/** Aucune barre de défilement horizontale (contenu qui déborde de l'écran). */
export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    const extra = doc.scrollWidth - doc.clientWidth;
    if (extra <= 1) return null;
    // Les éléments qui dépassent, pour corriger vite : les plus profonds d'abord, hors éléments fixés à l'écran
    // (barre d'onglets mobile), qui s'élargissent avec la page sans en être la cause.
    const inFixed = (e: Element | null): boolean =>
      !!e && (getComputedStyle(e).position === 'fixed' || inFixed(e.parentElement));
    const overflows = (e: Element) => e.getBoundingClientRect().right > doc.clientWidth + 1;
    const culprits = [...document.querySelectorAll('body *')]
      .filter(e => overflows(e) && !inFixed(e) && ![...e.children].some(overflows))
      .slice(0, 5)
      .map(e => `${e.tagName.toLowerCase()}.${[...e.classList].join('.')} « ${(e.textContent ?? '').trim().slice(0, 40)} »`);
    return `${extra}px de trop : ${culprits.join(', ')}`;
  });
  expect(overflow, 'débordement horizontal').toBeNull();
}

/** Contrôle automatique WCAG 2.2 A/AA (axe-core) : aucune violation grave ou critique. */
export async function expectAccessible(page: Page) {
  // Les contrastes se mesurent sur l'état affiché, pas pendant une apparition en fondu (axe lirait une couleur
  // à moitié transparente) : on attend la fin des animations finies ; les boucles infinies sont ignorées.
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter(a => a.effect?.getTiming().iterations !== Infinity)
    .map(a => a.finished.catch(() => undefined))));
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .exclude('iframe') // bouton Google (contenu tiers)
    .analyze();
  const serious = result.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
  const report = serious.map(v => `${v.id} (${v.impact}) : ${v.help}\n    ${v.nodes.slice(0, 4).map(n => n.target.join(' ') + ' — ' + (n.failureSummary ?? '').split('\n')[1]?.trim()).join('\n    ')}`);
  expect(report, 'violations WCAG graves ou critiques').toEqual([]);
}

/**
 * Requête vers /api/auth/* qui respecte la limite de débit de l'API (10 par minute et par IP, partagée par tous les
 * tests) : sur un 429, attend le délai indiqué par Retry-After puis réessaie, comme un client poli.
 */
export async function politely(send: () => Promise<APIResponse>): Promise<APIResponse> {
  for (let attempt = 0; ; attempt++) {
    const res = await send();
    if (res.status() !== 429 || attempt >= 3) return res;
    const wait = Number(res.headers()['retry-after'] ?? 60);
    await new Promise(r => setTimeout(r, (wait + 1) * 1000));
  }
}
