import { FullConfig, request } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { AUTH_DIR, CREDENTIALS, STATE, politely } from './helpers';

/** Crée un compte de test (profil rempli) et garde sa session pour les tests qui demandent d'être connecté. */
export default async function globalSetup(config: FullConfig) {
  const baseURL = config.projects[0].use.baseURL!;
  const api = await request.newContext({ baseURL, extraHTTPHeaders: { 'Accept-Language': 'fr' } });
  const email = `e2e-${Date.now()}-${randomBytes(3).toString('hex')}@example.test`;
  const password = `E2e-${randomBytes(9).toString('base64url')}`;
  const res = await politely(() => api.post('/api/auth/register', { data: { email, password, displayName: 'Testeur E2E', acceptTerms: true } }));
  if (!res.ok()) throw new Error(`Inscription du compte de test refusée : ${res.status()} ${await res.text()}`);
  const { token } = await res.json();
  const profile = await api.put('/api/profile', {
    headers: { Authorization: `Bearer ${token}` },
    data: { displayName: 'Testeur E2E', nativeLanguage: 'fr', targetLanguage: 'en', level: 'A2', goal: null },
  });
  if (!profile.ok()) throw new Error(`Profil du compte de test refusé : ${profile.status()}`);

  mkdirSync(AUTH_DIR, { recursive: true });
  writeFileSync(CREDENTIALS, JSON.stringify({ email, password }));
  writeFileSync(STATE, JSON.stringify({
    cookies: [],
    origins: [{ origin: new URL(baseURL).origin, localStorage: [{ name: 'coach.token', value: token }, { name: 'replique.lang', value: 'fr' }] }],
  }));
  await api.dispose();
}
