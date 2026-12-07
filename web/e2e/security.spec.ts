import { APIResponse, expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { STATE } from './helpers';

/**
 * Contrôles de sécurité dynamiques (DAST) contre le vrai serveur Kestrel, là où les tests de l'API (TestServer)
 * ne voient pas tout : limite de taille des requêtes, fichiers statiques, en-têtes sur chaque type de réponse.
 * Aucune requête vers /api/auth (la limite de débit des connexions reste intacte pour les autres tests).
 */
test.describe('sécurité (serveur réel)', () => {
  const token = (JSON.parse(readFileSync(STATE, 'utf-8')) as { origins: { localStorage: { name: string; value: string }[] }[] })
    .origins[0].localStorage.find(e => e.name === 'coach.token')!.value;
  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

  function expectSecurityHeaders(res: APIResponse, what: string) {
    const h = res.headers();
    expect(h['content-security-policy'], `${what} : CSP`).toContain("default-src 'self'");
    expect(h['content-security-policy'], `${what} : pas d'iframe`).toContain("frame-ancestors 'none'");
    expect(h['x-content-type-options'], what).toBe('nosniff');
    expect(h['x-frame-options'], what).toBe('DENY');
    expect(h['referrer-policy'], what).toBe('strict-origin-when-cross-origin');
    expect(h['cross-origin-resource-policy'], what).toBe('same-origin');
    expect(h['server'], `${what} : le serveur ne se nomme pas`).toBeUndefined();
    expect(h['x-powered-by'], what).toBeUndefined();
    expect(h['set-cookie'], `${what} : aucun cookie (pas de surface CSRF)`).toBeUndefined();
  }

  test('en-têtes de sécurité sur chaque type de réponse', async ({ request }) => {
    const index = await request.get('/');
    const script = (await index.text()).match(/src="(main-[A-Z0-9]+\.js)"/)?.[1];
    expect(script, 'script principal référencé par index.html').toBeTruthy();
    const cases: [string, APIResponse, number][] = [
      ['page d’accueil', index, 200],
      ['page profonde (routeur Angular)', await request.get('/jeux/detective'), 200],
      ['script avec empreinte', await request.get(`/${script}`), 200],
      ['robots.txt', await request.get('/robots.txt'), 200],
      ['fichier absent', await request.get('/absent.js'), 404],
      ['API publique', await request.get('/api/legal'), 200],
      ['API sans jeton', await request.get('/api/profile'), 401],
      ['API inconnue', await request.get('/api/nexiste-pas', { headers: bearer(token) }), 404],
    ];
    for (const [what, res, status] of cases) {
      expect(res.status(), what).toBe(status);
      expectSecurityHeaders(res, what);
    }
    // Les réponses de l'API ne restent dans aucun cache (données personnelles).
    expect((await request.get('/api/profile', { headers: bearer(token) })).headers()['cache-control']).toContain('no-store');
    // Le script avec empreinte est gardé un an ; index.html est toujours revalidé (nouvelle version visible).
    expect(cases[2][1].headers()['cache-control']).toContain('immutable');
    expect(index.headers()['cache-control']).toContain('no-cache');
  });

  test('un jeton falsifié est refusé', async ({ request }) => {
    const [header, payload, signature] = token.split('.');
    const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    const forged = {
      'algorithme « none »': `${b64({ alg: 'none', typ: 'JWT' })}.${payload}.`,
      'signature modifiée': `${header}.${payload}.${signature.slice(0, -4)}AAAA`,
      'autre utilisateur, même signature': `${header}.${b64({ ...claims, sub: '00000000-0000-0000-0000-000000000001',
        'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier': '00000000-0000-0000-0000-000000000001' })}.${signature}`,
      'jeton prolongé (exp modifié)': `${header}.${b64({ ...claims, exp: claims.exp + 365 * 86400 })}.${signature}`,
    };
    for (const [what, t] of Object.entries(forged))
      expect((await request.get('/api/profile', { headers: bearer(t) })).status(), what).toBe(401);
    expect((await request.get('/api/profile', { headers: bearer(token) })).status(), 'le vrai jeton passe').toBe(200);
  });

  test('requête trop lourde : 413, sans lire au-delà de 1 Mo', async ({ request }) => {
    const res = await request.put('/api/profile', {
      headers: { ...bearer(token), 'Content-Type': 'application/json' },
      data: JSON.stringify({ displayName: 'x'.repeat(2 * 1024 * 1024) }),
    });
    expect(res.status()).toBe(413);
  });

  test('JSON invalide : 400 sans détail interne', async ({ request }) => {
    const res = await request.put('/api/profile', {
      headers: { ...bearer(token), 'Content-Type': 'application/json' }, data: '{"displayName": ',
    });
    expect(res.status()).toBe(400);
    expect(await res.text()).not.toMatch(/Exception|StackTrace|   at |\.cs:line/);
  });

  test('aucun site tiers ne peut appeler l’API depuis un navigateur (CORS fermé)', async ({ request }) => {
    const origin = 'https://site-tiers.example';
    const preflight = await request.fetch('/api/profile', {
      method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'PUT', 'Access-Control-Request-Headers': 'authorization' },
    });
    expect(preflight.headers()['access-control-allow-origin']).toBeUndefined();
    const read = await request.get('/api/profile', { headers: { ...bearer(token), Origin: origin } });
    expect(read.headers()['access-control-allow-origin']).toBeUndefined();
    expect(read.headers()['access-control-allow-credentials']).toBeUndefined();
  });

  test('aucun fichier du serveur n’est lisible (traversée de chemin, configuration)', async ({ request }) => {
    for (const path of ['/appsettings.json', '/appsettings.Production.json', '/CoachLangues.Api.dll', '/web.config', '/.env',
      '/..%2fappsettings.json', '/images/..%2f..%2fappsettings.json', '/%2e%2e/%2e%2e/appsettings.json', '/images/%2e%2e%5c%2e%2e%5cappsettings.json']) {
      const res = await request.get(path);
      const body = await res.text();
      expect(res.status(), path).not.toBe(500);
      expect(body, path).not.toMatch(/ConnectionStrings|"Jwt"|This program cannot be run in DOS mode/);
    }
  });

  test('méthodes non prévues refusées', async ({ request }) => {
    expect((await request.delete('/api/legal')).status()).toBe(405);
    expect((await request.put('/api/credits', { headers: bearer(token), data: {} })).status()).toBe(405);
    expect([404, 405]).toContain((await request.post('/robots.txt')).status());
  });
});
