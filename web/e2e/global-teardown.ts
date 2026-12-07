import { FullConfig, request } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { CREDENTIALS, politely } from './helpers';

/** Supprime le compte de test (droit à l'effacement : même chemin qu'un utilisateur). */
export default async function globalTeardown(config: FullConfig) {
  if (!existsSync(CREDENTIALS)) return;
  const { email, password } = JSON.parse(readFileSync(CREDENTIALS, 'utf8'));
  const api = await request.newContext({ baseURL: config.projects[0].use.baseURL! });
  const login = await politely(() => api.post('/api/auth/login', { data: { email, password } }));
  if (login.ok()) {
    const { token } = await login.json();
    await politely(() => api.post('/api/profile/delete', { headers: { Authorization: `Bearer ${token}` }, data: { password } }));
  }
  await api.dispose();
}
