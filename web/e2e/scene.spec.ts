import { Page, expect, test } from '@playwright/test';
import { STATE, ready, watch } from './helpers';

/**
 * Une scène écrite, de l'ouverture à la critique, avec les réponses du modèle simulées (aucun appel réel) :
 * la réplique corrigée s'affiche au stylo rouge, une panne du service garde le texte saisi, la critique s'affiche.
 */
test.use({ storageState: STATE });

const now = new Date().toISOString();

async function fakeScene(page: Page) {
  const scenarios = await (await page.request.get('/api/scenarios', {
    headers: { Authorization: `Bearer ${await page.evaluate(() => localStorage.getItem('coach.token'))}` },
  })).json();
  const scenario = scenarios[0];
  const session = {
    id: '11111111-2222-3333-4444-555555555555', scenario, targetLanguage: 'en', startedAt: now, endedAt: null,
    words: [], messages: [{ id: 'm1', role: 'Assistant', content: 'Good evening! Do you have a reservation?', corrections: [], createdAt: now }],
  };
  let failNext = true;
  await page.route('**/api/sessions/current', r => r.fulfill({ status: 204 }));
  await page.route('**/api/sessions', r => r.request().method() === 'POST' ? r.fulfill({ json: session }) : r.continue());
  await page.route(`**/api/sessions/${session.id}`, r => r.fulfill({ json: session }));
  await page.route(`**/api/sessions/${session.id}/messages`, async r => {
    if (failNext) { failNext = false; return r.fulfill({ status: 503, json: { message: 'Le service est très sollicité, réessaie dans un instant.' } }); }
    const text = r.request().postDataJSON().text as string;
    await r.fulfill({ json: {
      userMessage: { id: 'u1', role: 'User', content: text, createdAt: now, natural: 'I have a reservation for two.',
        corrections: [{ original: 'a reservation for two persons', corrected: 'a reservation for two', explanation: 'On ne dit pas « persons » ici.', kind: 'error', category: 'vocabulary' }] },
      assistantMessage: { id: 'a1', role: 'Assistant', content: 'Perfect, follow me please.', corrections: [], createdAt: now },
      newWords: [{ term: 'reservation', translation: 'réservation', example: null }],
    } });
  });
  await page.route(`**/api/sessions/${session.id}/end`, r => r.fulfill({ json: {
    sessionId: session.id, scenarioTitle: scenario.title, scenarioSlug: scenario.slug,
    stats: { learnerMessages: 1, messagesWithoutError: 0, corrections: 1, newWords: 1, durationMinutes: 2 },
    feedback: { score: 72, headline: 'Une entrée en scène assurée', strengths: ['Tu salues poliment'], recurringErrors: [], advice: 'Évite « persons ».' },
    words: [{ term: 'reservation', translation: 'réservation', example: null }],
    phrases: [{ said: 'I have a reservation for two persons.', natural: 'I have a reservation for two.' }],
  } }));
  await page.route('**/api/speech/**', r => r.fulfill({ status: 503, json: { message: 'Voix indisponible.' } }));
  return { session, scenario };
}

test('ouvrir une scène, répliquer malgré une panne, voir la correction puis la critique', async ({ page, baseURL }) => {
  const problems = watch(page, baseURL!, [503]);
  await page.goto('/scenes');
  await ready(page);
  const { scenario } = await fakeScene(page);

  await page.locator('.scene-card').first().click();
  await expect(page).toHaveURL(/\/scene\/11111111-2222-3333-4444-555555555555$/);
  await expect(page.getByText('Good evening! Do you have a reservation?')).toBeVisible();

  const input = page.getByLabel('Ta réplique');
  await input.fill('I have a reservation for two persons.');
  await input.press('Enter');
  // Panne simulée : message clair, la réplique n'est pas perdue.
  await expect(page.locator('p.error')).toHaveText('Le service est très sollicité, réessaie dans un instant.');
  await expect(input).toHaveValue('I have a reservation for two persons.');

  await input.press('Enter');
  await expect(page.getByText('Perfect, follow me please.')).toBeVisible();
  await expect(page.getByText('On ne dit pas « persons » ici.')).toBeAttached();
  await expect(input).toHaveValue('');

  await page.getByRole('button', { name: 'Plus d’options' }).click();
  await page.getByRole('menuitem').filter({ hasText: /critique|bilan|review/i }).click();
  await expect(page.getByText('Une entrée en scène assurée')).toBeVisible();
  await expect(page.getByLabel(/72/)).toBeVisible();
  expect(scenario.title.length).toBeGreaterThan(0);
  expect(problems).toEqual([]);
});
