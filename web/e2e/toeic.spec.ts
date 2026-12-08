import { Page, expect, test } from '@playwright/test';
import { STATE, blockAi, expectAccessible, expectNoHorizontalOverflow, ready, watch } from './helpers';

/**
 * Module TOEIC, comme un apprenant : l'objectif, un entraînement corrigé aussitôt jusqu'au bilan, puis le test de
 * positionnement complet (écoute cadencée, Reading avec palette, remise confirmée, bilan). Sans IA ni synthèse vocale :
 * le serveur ne fournit pas d'audio et le navigateur n'a pas de voix, comme sur un appareil sans voix anglaise.
 */
test.describe('TOEIC', () => {
  test.use({ storageState: STATE });

  test.beforeEach(async ({ page }) => {
    await blockAi(page);
    await page.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { get: () => undefined }));
  });

  test("objectif, entraînement corrigé aussitôt, bilan", async ({ page, baseURL }) => {
    const problems = watch(page, baseURL!);
    await page.goto('/toeic');
    await ready(page);
    const save = page.getByRole('button', { name: 'Enregistrer mon objectif' });
    if (await save.isVisible()) { // premier passage : l'objectif, puis le test de positionnement est proposé
      await save.click();
      await expect(page).toHaveURL(/\/toeic\/diagnostic$/);
    }

    await page.goto('/toeic/entrainement?ref=part:5');
    await ready(page);
    await page.getByRole('button', { name: '5', exact: true }).click();
    await expect(page.getByRole('button', { name: '5', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Commencer', exact: true }).click();
    await expect(page).toHaveURL(/\/toeic\/seance\//);

    for (let set = 1; set <= 5; set++) {
      await expect(page.getByText(`Série ${set} sur 5`)).toBeVisible();
      await page.getByRole('radiogroup').first().getByRole('radio').first().click();
      await expect(page.locator('.tx-feedback')).toContainText(/Bonne réponse|la réponse est [A-D]/); // correction immédiate
      await page.getByRole('button', { name: set < 5 ? 'Suivant' : 'Voir mon bilan' }).click();
    }

    await expect(page).toHaveURL(/\/toeic\/resultat\//);
    await expect(page.getByRole('heading', { level: 1, name: 'Bilan' })).toBeVisible();
    await expect(page.getByText(/Estimation indicative/)).toHaveCount(0); // 5 questions : pas d'estimation de score
    await ready(page);
    await expectNoHorizontalOverflow(page);
    await expectAccessible(page);
    expect(problems).toEqual([]);
  });

  test('test de positionnement : écoute cadencée, Reading, remise et bilan', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    const problems = watch(page, baseURL!);
    await page.goto('/toeic/diagnostic');
    await ready(page);
    await page.getByRole('button', { name: 'Commencer le test de positionnement' }).click();
    await expect(page).toHaveURL(/\/toeic\/seance\//);
    await page.getByRole('button', { name: 'Commencer le Listening' }).click();

    // Sans voix : un message clair, et l'on peut passer à l'enregistrement suivant (jamais de blocage).
    const status = page.locator('.tx-listen-status');
    await expect(status).toContainText('pas de voix anglaise');
    await page.getByRole('radiogroup').first().getByRole('radio').first().click();
    while (await status.isVisible()) {
      await status.getByRole('button', { name: 'Passer' }).click();
      await expect(page.locator('.tx-listen-status, .tx-intro').first()).toBeVisible();
    }

    await expect(page.getByRole('heading', { name: 'Listening terminé' })).toBeVisible();
    await page.getByRole('button', { name: 'Commencer le Reading' }).click();
    await expect(page.locator('.tx-sentence, .tx-item').first()).toBeVisible();
    await answerAndFlag(page);
    await expectNoHorizontalOverflow(page);
    await expectAccessible(page);

    // Remise d'une copie incomplète : confirmation d'abord.
    await page.getByRole('button', { name: 'Remettre maintenant' }).click();
    const dialog = page.getByRole('dialog', { name: 'Remettre tes réponses ?' });
    await expect(dialog).toContainText('questions sans réponse');
    await dialog.getByRole('button', { name: 'Remettre' }).click();

    await expect(page).toHaveURL(/\/toeic\/resultat\//);
    await expect(page.getByRole('heading', { name: 'Ton diagnostic' })).toBeVisible();
    await expect(page.getByText(/Estimation indicative, ce n'est pas un score officiel/)).toBeVisible();
    await ready(page);
    await expectNoHorizontalOverflow(page);
    await expectAccessible(page);
    expect(problems).toEqual([]);
  });
});

/** Répond à la première question du Reading, puis la marque pour la revoir. */
async function answerAndFlag(page: Page) {
  await page.getByRole('radiogroup').first().getByRole('radio').first().click();
  await page.getByRole('button', { name: 'Marquer' }).first().click();
  await expect(page.getByRole('button', { name: 'Marquée' }).first()).toBeVisible();
}
