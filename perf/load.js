// Test de charge de l'API (k6) : lectures authentifiées d'un utilisateur ordinaire, connexion (mot de passe haché,
// coûteux en calcul) et fichiers du site. Les actions qui appellent un modèle d'IA ne sont pas mesurées ici : leur
// débit est borné par les quotas des fournisseurs et par les crédits, pas par le serveur.
//
// Lancement (instance locale dédiée, voir perf/README.md) :
//   docker run --rm -i -e BASE=http://host.docker.internal:5060 -v ${PWD}/perf:/perf:ro grafana/k6 run /perf/load.js   (depuis la racine du dépôt)
import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE = __ENV.BASE || 'http://host.docker.internal:5060';
const USERS = Number(__ENV.USERS || 300);
const PEAK = Number(__ENV.PEAK || 300);
const json = { headers: { 'Content-Type': 'application/json', 'Accept-Language': 'fr' } };

const loginTime = new Trend('login_duration', true);
const readErrors = new Rate('read_errors');

export const options = {
  setupTimeout: '5m',
  scenarios: {
    // Utilisateurs connectés qui naviguent : une page = quelques lectures, puis une pause de lecture.
    browse: {
      executor: 'ramping-vus', exec: 'browse', startVUs: 0,
      stages: [{ duration: '30s', target: PEAK / 3 }, { duration: '60s', target: PEAK }, { duration: '60s', target: PEAK }, { duration: '20s', target: 0 }],
    },
    // Connexions par mot de passe (PBKDF2) en continu, en même temps.
    logins: {
      executor: 'constant-arrival-rate', exec: 'login', rate: Number(__ENV.LOGIN_RATE || 5), timeUnit: '1s',
      duration: '150s', preAllocatedVUs: 20, maxVUs: 100, startTime: '10s',
    },
    // Visiteurs qui chargent le site (fichiers statiques).
    site: {
      executor: 'constant-arrival-rate', exec: 'site', rate: 10, timeUnit: '1s', duration: '150s', preAllocatedVUs: 10, maxVUs: 50,
    },
  },
  thresholds: {
    'http_req_failed{kind:read}': ['rate<0.01'],
    'http_req_duration{kind:read}': ['p(95)<300', 'p(99)<800'],
    'http_req_duration{kind:site}': ['p(95)<300'],
    login_duration: ['p(95)<1500'],
    read_errors: ['rate<0.01'],
  },
};

/** Crée les comptes de test (inscription + profil) avant la charge. */
export function setup() {
  const users = [];
  for (let i = 0; i < USERS; i++) {
    const email = `perf-${Date.now()}-${i}@example.test`;
    const password = `Perf-${Math.random().toString(36).slice(2)}-${i}`;
    const res = http.post(`${BASE}/api/auth/register`, JSON.stringify({ email, password, displayName: `Perf ${i}`, acceptTerms: true }), json);
    if (res.status !== 200) throw new Error(`inscription ${i} : ${res.status} ${res.body}`);
    const token = res.json('token');
    const auth = { headers: { ...json.headers, Authorization: `Bearer ${token}` } };
    http.put(`${BASE}/api/profile`, JSON.stringify({ displayName: `Perf ${i}`, nativeLanguage: 'fr', targetLanguage: 'en', level: 'A2', goal: null }), auth);
    users.push({ email, password, token });
  }
  return { users };
}

export function browse(data) {
  const u = data.users[(__VU - 1) % data.users.length];
  const params = { headers: { Authorization: `Bearer ${u.token}`, 'Accept-Language': 'fr' }, tags: { kind: 'read' } };
  group('page Aujourd’hui', () => {
    const responses = http.batch([
      ['GET', `${BASE}/api/profile`, null, params],
      ['GET', `${BASE}/api/credits`, null, params],
      ['GET', `${BASE}/api/speaking`, null, params],
      ['GET', `${BASE}/api/scenarios`, null, params],
      ['GET', `${BASE}/api/sessions/current`, null, params],
      ['GET', `${BASE}/api/vocabulary`, null, params],
    ]);
    for (const r of responses) readErrors.add(!check(r, { 'lecture 2xx': x => x.status >= 200 && x.status < 300 }));
  });
  sleep(1 + Math.random() * 2);
  group('page Jeux', () => {
    const r = http.get(`${BASE}/api/games`, params);
    readErrors.add(!check(r, { 'jeux 200': x => x.status === 200 }));
  });
  sleep(1 + Math.random() * 2);
}

export function login(data) {
  const u = data.users[Math.floor(Math.random() * data.users.length)];
  const r = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email: u.email, password: u.password }), { ...json, tags: { kind: 'login' } });
  loginTime.add(r.timings.duration);
  check(r, { 'connexion 200': x => x.status === 200 });
}

export function site() {
  const r = http.get(`${BASE}/`, { tags: { kind: 'site' } });
  check(r, { 'accueil 200': x => x.status === 200 });
}
