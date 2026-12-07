import { expect, test } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { blockAi, ready, watch } from './helpers';

/**
 * Parcours d'un compte, de bout en bout, dans l'interface : inscription, profil, déconnexion, connexion (erreur puis
 * succès), changement de mot de passe, déconnexion de tous les appareils, mot de passe oublié, suppression du compte.
 * Ordinateur seulement : la limite de 10 requêtes de connexion par minute et par IP de l'API s'applique aussi ici.
 */
test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: 'serial' });

const email = `e2e-ui-${Date.now()}@example.test`;
const password = `Ui-${randomBytes(9).toString('base64url')}`;
const newPassword = `Ui2-${randomBytes(9).toString('base64url')}`;
// Un prénom piégé : il doit s'afficher tel quel, jamais s'exécuter (XSS).
const trapName = '<img src=x onerror="window.__xss=1">';

let deleted = false;

// Si le parcours s'arrête avant la suppression, le compte de test est effacé quand même (base locale propre).
test.afterAll(async ({ request }) => {
  if (deleted) return;
  for (const pwd of [newPassword, password]) {
    const res = await request.post('/api/auth/login', { data: { email, password: pwd } });
    if (!res.ok()) continue;
    const { token } = await res.json();
    await request.post('/api/profile/delete', { headers: { Authorization: `Bearer ${token}` }, data: { password: pwd } });
    return;
  }
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('replique.lang', 'fr'));
  await blockAi(page);
});

async function login(page: import('@playwright/test').Page, pwd: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(pwd);
  await page.getByRole('button', { name: 'Entrer en scène' }).click();
}

test('inscription puis fiche de casting, le prénom piégé reste du texte', async ({ page, baseURL }) => {
  const problems = watch(page, baseURL!);
  await page.goto('/login?mode=register');
  await page.getByLabel('Prénom').fill(trapName);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await expect(page.getByText('Au moins 8 caractères')).toBeVisible();
  // Afficher / masquer le mot de passe.
  const field = page.getByLabel('Mot de passe', { exact: true });
  await page.getByRole('button', { name: 'Afficher le mot de passe' }).click();
  await expect(field).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Masquer le mot de passe' }).click();
  await expect(field).toHaveAttribute('type', 'password');

  const submit = page.getByRole('button', { name: 'Créer mon compte' });
  await expect(submit).toBeDisabled(); // conditions pas encore acceptées
  await page.locator('input[name=acceptTerms]').check();
  await submit.click();

  await expect(page).toHaveURL(/\/onboarding$/);
  await ready(page);
  await page.getByRole('button', { name: 'Aller en scène' }).click();
  await expect(page).toHaveURL(/\/aujourdhui$/);
  await ready(page);

  await page.getByRole('button', { name: 'Menu du compte' }).click();
  await expect(page.getByRole('menu')).toContainText(trapName);
  expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();
  await page.getByRole('menuitem', { name: 'Se déconnecter' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(problems).toEqual([]);
});

test('déconnexion, mauvais mot de passe, connexion, nouveau mot de passe, déconnexion de partout', async ({ page, baseURL }) => {
  const problems = watch(page, baseURL!, [401]);
  // Session ouverte par l'inscription (test précédent) : on repart d'une page neuve, donc on se reconnecte.
  await login(page, 'pas-le-bon-mot-de-passe');
  await expect(page.getByRole('alert')).toHaveText('Email ou mot de passe incorrect.');
  await expect(page).toHaveURL(/\/login$/);

  await page.getByLabel('Mot de passe', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrer en scène' }).click();
  await expect(page).toHaveURL(/\/aujourdhui$/);
  await page.goto('/profil');
  await ready(page);

  await page.getByLabel('Mot de passe actuel').fill(password);
  await page.getByLabel('Nouveau mot de passe', { exact: true }).fill(newPassword);
  await page.getByRole('button', { name: 'Changer mon mot de passe' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Mot de passe changé' })).toBeVisible();

  // Confirmation avant d'agir, annulable.
  await page.getByRole('button', { name: 'Me déconnecter de tous les appareils' }).click();
  await page.getByRole('button', { name: 'Annuler' }).click();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Me déconnecter de tous les appareils' }).click();
  await page.getByRole('button', { name: 'Oui, partout' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(problems).toEqual([]);
});

test('mot de passe oublié : même réponse, l’adresse saisie est reprise', async ({ page, baseURL }) => {
  const problems = watch(page, baseURL!);
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('link', { name: 'Mot de passe oublié ?' }).click();
  await expect(page).toHaveURL(/\/mot-de-passe-oublie/);
  await expect(page.getByLabel('Email')).toHaveValue(email);
  await page.getByRole('button', { name: 'Envoyer le lien' }).click();
  await expect(page.getByRole('status')).toContainText(email);
  await page.getByRole('link', { name: 'Retour à la connexion' }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(problems).toEqual([]);
});

test('nouveau mot de passe : lien absent ou invalide expliqué, jeton retiré de la barre d’adresse', async ({ page, baseURL }) => {
  const problems = watch(page, baseURL!, [400]);
  await page.goto('/nouveau-mot-de-passe');
  await expect(page.getByRole('alert')).toContainText('Ce lien est incomplet');

  await page.goto('/nouveau-mot-de-passe#token=00000000000000000000000000000000.1.abc.def');
  await expect(page).toHaveURL(/\/nouveau-mot-de-passe$/); // le jeton a quitté l'adresse
  await page.getByLabel('Nouveau mot de passe', { exact: true }).fill(newPassword);
  await page.getByLabel('Retape-le').fill(newPassword + 'x');
  await page.getByRole('button', { name: 'Enregistrer mon nouveau mot de passe' }).click();
  await expect(page.getByRole('alert')).toHaveText('Les deux mots de passe sont différents.');

  await page.getByLabel('Retape-le').fill(newPassword);
  await page.getByRole('button', { name: 'Enregistrer mon nouveau mot de passe' }).click();
  await expect(page.getByRole('alert').first()).toContainText('Lien invalide, expiré ou déjà utilisé');
  await expect(page.getByRole('link', { name: 'Demander un nouveau lien' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('supprimer son compte : confirmation exigée, puis plus de connexion possible', async ({ page, baseURL }) => {
  const problems = watch(page, baseURL!, [401]);
  await login(page, newPassword);
  await expect(page).toHaveURL(/\/aujourdhui$/);
  await page.goto('/profil');
  await ready(page);
  const remove = page.getByRole('button', { name: 'Supprimer définitivement' });
  await page.getByLabel('Mot de passe, pour confirmer').fill(newPassword);
  await expect(remove).toBeDisabled();
  await page.getByText('Je comprends que tout sera supprimé.').click();
  await remove.click();
  await expect(page).toHaveURL(/\/login$/);

  deleted = true;

  await login(page, newPassword);
  await expect(page.getByRole('alert')).toHaveText('Email ou mot de passe incorrect.');
  expect(problems).toEqual([]);
});
