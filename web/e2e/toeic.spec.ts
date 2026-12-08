import { Page, expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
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
    await page.addInitScript(() => Object.defineProperty(window, 'speechSynthesis', { get: () => undefined }));  });

  test("objectif dans le Profil, entraînement corrigé aussitôt, bilan", async ({ page, baseURL }) => {
    const problems = watch(page, baseURL!);
    await page.goto('/toeic');
    await ready(page);
    await page.locator('.tx-spaces').getByRole('link', { name: /^Profil/ }).click();
    await expect(page).toHaveURL(/\/toeic\/profil$/);
    await ready(page);
    await expect(page.getByRole('heading', { name: 'Objectif et réglages' })).toBeVisible();
    const save = page.getByRole('button', { name: 'Enregistrer mon objectif' });
    if (await save.isVisible()) { // premier passage : l'objectif d'abord, puis le test de positionnement est proposé
      await page.getByText('Je connais déjà mon niveau').click();
      await expect(page.getByRole('radio', { name: /Je ne sais pas/ })).toHaveAttribute('aria-checked', 'true');
      await save.click();
      await expect(page).toHaveURL(/\/toeic\/diagnostic$/);
    }

    await page.goto('/toeic/pratiquer?ref=part:5');
    await ready(page);
    const setup = page.getByRole('region', { name: 'Réglages' });
    await setup.getByRole('button', { name: '5', exact: true }).click();
    await expect(setup.getByRole('button', { name: '5', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await setup.getByRole('button', { name: 'Difficile' }).click();
    await expect(setup.locator('.tx-setup-summary')).toContainText('Part 5 · Phrases à compléter');
    await expect(setup.locator('.tx-setup-summary')).toContainText('5 questions · Difficile');
    await setup.getByRole('button', { name: "Commencer l'entraînement" }).click();
    await expect(page).toHaveURL(/\/toeic\/seance\//);
    await expect(page.locator('.tx-session-bar')).toContainText('Part 5 · Phrases à compléter'); // ce sur quoi on travaille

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
    await page.getByRole('link', { name: 'Retour à Pratiquer' }).click();
    await expect(page).toHaveURL(/\/toeic\/pratiquer$/);
    expect(problems).toEqual([]);
  });

  test("quatre espaces, chacun avec un simple retour ; les anciennes adresses y mènent", async ({ page, baseURL }) => {
    const problems = watch(page, baseURL!);
    await page.goto('/toeic');
    await ready(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Préparation TOEIC' })).toBeVisible();
    const spaces = page.locator('.tx-spaces');
    await expect(spaces.getByRole('link')).toHaveCount(4);
    for (const [name, url] of [['Profil', /\/toeic\/profil$/], ['Apprendre', /\/toeic\/apprendre$/], ['Pratiquer', /\/toeic\/pratiquer$/],
      ['Se tester', /\/toeic\/se-tester$/]] as const) {
      await spaces.getByRole('link', { name: new RegExp(`^${name}`) }).click();
      await expect(page).toHaveURL(url);
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
      await expect(page.locator('main nav')).toHaveCount(0); // pas de barre d'onglets TOEIC
      await page.getByRole('link', { name: 'Accueil TOEIC' }).click();
      await expect(page).toHaveURL(/\/toeic$/);
      await ready(page);
    }
    for (const [from, to] of [['/toeic/revision', /\/toeic\/pratiquer\?ref=review$/], ['/toeic/entrainement?ref=part:3', /\/toeic\/pratiquer\?ref=part:3$/],
      ['/toeic/niveau', /\/toeic\/profil$/], ['/toeic/statistiques', /\/toeic\/profil$/], ['/toeic/parcours', /\/toeic\/apprendre$/],
      ['/toeic/examens', /\/toeic\/se-tester$/]] as const) {
      await page.goto(from);
      await expect(page).toHaveURL(to);
    }
    await ready(page);
    expect(problems).toEqual([]);
  });

  test("Apprendre : une partie, puis une leçon pas à pas jusqu'à l'application", async ({ page, baseURL }) => {
    const problems = watch(page, baseURL!);
    await page.goto('/toeic/apprendre');
    await ready(page);
    await page.getByRole('link', { name: /Phrases à compléter/ }).first().click();
    await expect(page).toHaveURL(/\/toeic\/apprendre\/5$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Phrases à compléter' })).toBeVisible();
    await expect(page.getByText('Comment se passe la Part 5')).toBeVisible(); // comprendre la partie avant ses leçons
    await expectNoHorizontalOverflow(page);
    await expectAccessible(page);

    await page.goto('/toeic/lecon/l-p5-forms');
    await ready(page);
    const panel = page.locator('#tx-step-panel');
    for (const next of ['Méthode', 'Stratégies', 'Exemple guidé', 'Application']) {
      await page.getByRole('button', { name: `Suivant : ${next}` }).click();
      await expect(panel).toContainText(/Étape [2-5] sur 5/);
    }
    await expect(panel.getByRole('heading', { name: 'Mettre en pratique' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Commencer les exercices' })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Vérifier mes acquis' })).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await expectAccessible(page);
    expect(problems).toEqual([]);
  });

  test('Grammaire : du sommaire à une fiche, questions corrigées aussitôt, et depuis une leçon', async ({ page, baseURL }) => {
    const problems = watch(page, baseURL!);
    await page.goto('/toeic/apprendre');
    await ready(page);
    await page.getByRole('link', { name: 'Voir toutes les fiches' }).click();
    await expect(page).toHaveURL(/\/toeic\/grammaire$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Grammaire' })).toBeVisible();
    // La recherche tolère les terminaisons : « passif » trouve « La voix passive ».
    await page.getByLabel('Chercher une notion').fill('passif');
    await expect(page.getByRole('link', { name: /La voix passive/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /Le past perfect/ })).toHaveCount(0);

    await page.goto('/toeic/grammaire/present-perfect');
    await ready(page);
    await expect(page.getByRole('heading', { level: 2, name: 'Erreurs fréquentes' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Au TOEIC' })).toBeVisible();
    const first = page.locator('.tx-gr-checks > li').first();
    await first.getByRole('button', { name: /has increased/ }).click();
    await expect(first).toContainText('Bonne réponse.');
    await expect(first.getByRole('button').first()).toBeDisabled();
    await expect(page.getByRole('link', { name: /entraîner sur cette notion/ })).toHaveAttribute('href', /ref=skill:verb/);
    await page.getByRole('link', { name: /Fiche suivante/ }).click();
    await expect(page).toHaveURL(/\/toeic\/grammaire\/past-perfect$/);
    await expectNoHorizontalOverflow(page);
    await expectAccessible(page);

    // Une leçon renvoie aux fiches qui détaillent ses règles.
    await page.goto('/toeic/lecon/l-p5-verbs');
    await ready(page);
    await page.getByRole('link', { name: /Le present perfect/ }).click();
    await expect(page).toHaveURL(/\/toeic\/grammaire\/present-perfect$/);
    expect(problems).toEqual([]);
  });

  test('Se tester : un test ciblé sur une partie, chronométré, sans consigne de section', async ({ page, baseURL }) => {
    await submitOpenSessions(page);
    const problems = watch(page, baseURL!);
    await page.goto('/toeic/se-tester');
    await ready(page);
    await page.locator('.tx-choices').getByRole('link', { name: /Test ciblé/ }).click();
    await expect(page).toHaveURL(/\/toeic\/se-tester\?type=targeted$/);
    await page.getByRole('button', { name: /^Part 6/ }).click();
    await expect(page.getByRole('button', { name: /^Part 6/ })).toHaveAttribute('aria-pressed', 'true');
    await expectNoHorizontalOverflow(page);
    await expectAccessible(page);
    await page.getByRole('button', { name: 'Commencer le test' }).click();
    await expect(page).toHaveURL(/\/toeic\/seance\//);
    await expect(page.locator('.tx-session-bar')).toContainText('Test ciblé · Part 6');
    const printed = page.locator('.tx-directions-print');
    await expect(printed).toHaveCount(1);
    await expect(printed).toContainText('Part six.');
    await expect(page.getByRole('timer')).toBeVisible();
    await submitOpenSessions(page);
    expect(problems).toEqual([]);
  });

  test('test de positionnement : écoute cadencée, Reading, remise et bilan', async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await submitOpenSessions(page);
    const problems = watch(page, baseURL!);
    await page.goto('/toeic/diagnostic');
    await ready(page);
    await page.getByRole('button', { name: 'Commencer le test de positionnement' }).click();
    await expect(page).toHaveURL(/\/toeic\/seance\//);
    await page.getByRole('button', { name: 'Commencer le Listening' }).click();

    // Comme le jour J : le Listening est annoncé, puis chaque partie. Sans voix, la consigne reste affichée jusqu'au clic.
    const directions = page.locator('.tx-directions');
    await expect(directions.getByRole('heading', { name: 'Épreuve de Listening' })).toBeVisible();
    await expect(directions).toContainText('Listening section.');
    await directions.getByRole('button', { name: 'Commencer' }).click();
    await expect(directions.getByRole('heading', { name: 'Part 1 · Photographies' })).toBeVisible();
    await directions.getByRole('button', { name: 'Commencer' }).click();

    // Sans voix : un message clair, et l'on peut passer à l'enregistrement suivant (jamais de blocage).
    const status = page.locator('.tx-listen-status');
    await expect(status).toContainText('pas de voix anglaise');
    await page.getByRole('radiogroup').first().getByRole('radio').first().click();
    // « Passer » jusqu'à la fin de l'écoute, et « Commencer » à chaque annonce de partie. Le message est redessiné à
    // chaque enregistrement et disparaît après le dernier : un clic peut tomber au mauvais moment, on réessaie alors au
    // lieu d'attendre un bouton parti.
    const listeningDone = page.getByRole('heading', { name: 'Listening terminé' });
    await expect(async () => {
      if (!(await listeningDone.isVisible())) {
        if (await directions.isVisible()) await directions.getByRole('button', { name: 'Commencer' }).click({ timeout: 2_000 });
        else await status.getByRole('button', { name: 'Passer' }).click({ timeout: 2_000 });
      }
      await expect(listeningDone).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 90_000 });
    await page.getByRole('button', { name: 'Commencer le Reading' }).click();
    await expect(page.locator('.tx-sentence, .tx-item').first()).toBeVisible();
    // Au Reading, la consigne de la section et celle de la partie sont imprimées en tête, comme dans le livret.
    await expect(page.locator('.tx-directions-print').first()).toContainText('Reading section.');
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

/**
 * Les trois formats d'écran partagent un compte : un test de positionnement resté ouvert (format précédent en échec)
 * serait repris au lieu d'un nouveau. On remet d'abord toute séance ouverte (celle que le tableau de bord propose de
 * reprendre), pour que chaque format parte de zéro.
 */
async function submitOpenSessions(page: Page) {
  const state = JSON.parse(readFileSync(STATE, 'utf8')) as { origins: { localStorage: { name: string; value: string }[] }[] };
  const token = state.origins[0].localStorage.find(e => e.name === 'coach.token')!.value;
  const headers = { Authorization: `Bearer ${token}` };
  for (let i = 0; i < 5; i++) {
    const overview = await page.request.get('/api/exams/toeic', { headers });
    expect(overview.ok()).toBe(true);
    const { resume } = (await overview.json()) as { resume: { id: string } | null };
    if (!resume) return;
    expect((await page.request.post(`/api/exams/toeic/attempts/${resume.id}/submit`, { headers })).ok()).toBe(true);
  }
  throw new Error('séances ouvertes toujours proposées après 5 remises');
}

/** Répond à la première question du Reading, puis la marque pour la revoir. */
async function answerAndFlag(page: Page) {
  await page.getByRole('radiogroup').first().getByRole('radio').first().click();
  await page.getByRole('button', { name: 'Marquer' }).first().click();
  await expect(page.getByRole('button', { name: 'Marquée' }).first()).toBeVisible();
}
