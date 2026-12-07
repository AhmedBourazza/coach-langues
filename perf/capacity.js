// Capacité d'une instance, palier par palier : débit imposé (constant-arrival-rate), latence mesurée à chaque palier.
// Contrairement à load.js (utilisateurs qui attendent la réponse avant de continuer), le débit ne baisse pas quand le
// serveur ralentit : on voit nettement le palier où il ne suit plus.
//
//   docker run --rm -i -e BASE=http://host.docker.internal:5060 -v ${PWD}/perf:/perf:ro grafana/k6 run /perf/capacity.js
//
// PAGES : paliers de pages « Aujourd'hui » par seconde (6 lectures d'API chacune), ex. "1,2,4,6".
// LOGINS : paliers de connexions par mot de passe par seconde, ex. "0.2,0.5,1" (vide : pas de palier de connexion).
import http from 'k6/http';
import { check } from 'k6';

const BASE = __ENV.BASE || 'http://host.docker.internal:5060';
const USERS = Number(__ENV.USERS || 20);
const STEP = Number(__ENV.STEP_SECONDS || 40);
const PAGES = (__ENV.PAGES ?? '1,2,4,6').split(',').filter(Boolean).map(Number);
const LOGINS = (__ENV.LOGINS ?? '0.2,0.5,1').split(',').filter(Boolean).map(Number);
const json = { headers: { 'Content-Type': 'application/json', 'Accept-Language': 'fr' } };

const scenarios = {};
const thresholds = {};
let start = 0;
const gap = 10; // pause entre paliers : la file du palier précédent se vide
for (const rate of PAGES) {
  const name = `pages_${String(rate).replace('.', '_')}_par_s`;
  scenarios[name] = {
    executor: 'constant-arrival-rate', exec: 'page', rate: Math.round(rate * 10), timeUnit: '10s', duration: `${STEP}s`,
    startTime: `${start}s`, preAllocatedVUs: 20, maxVUs: 300, gracefulStop: '30s',
  };
  // Seuils indicatifs : ils servent surtout à afficher p95/p99 et le taux d'échec de chaque palier dans le résumé.
  thresholds[`http_req_duration{scenario:${name}}`] = ['p(95)<300', 'p(99)<800'];
  thresholds[`http_req_failed{scenario:${name}}`] = ['rate<0.01'];
  start += STEP + gap;
}
for (const rate of LOGINS) {
  const name = `connexions_${String(rate).replace('.', '_')}_par_s`;
  scenarios[name] = {
    executor: 'constant-arrival-rate', exec: 'login', rate: Math.round(rate * 10), timeUnit: '10s', duration: `${STEP}s`,
    startTime: `${start}s`, preAllocatedVUs: 10, maxVUs: 200, gracefulStop: '30s',
  };
  thresholds[`http_req_duration{scenario:${name}}`] = ['p(95)<1500'];
  thresholds[`http_req_failed{scenario:${name}}`] = ['rate<0.01'];
  start += STEP + gap;
}

export const options = { setupTimeout: '10m', scenarios, thresholds, summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'] };

export function setup() {
  const users = [];
  for (let i = 0; i < USERS; i++) {
    const email = `perf-cap-${Date.now()}-${i}@example.test`;
    const password = `Perf-${Math.random().toString(36).slice(2)}-${i}`;
    const res = http.post(`${BASE}/api/auth/register`, JSON.stringify({ email, password, displayName: `Perf ${i}`, acceptTerms: true }), json);
    if (res.status !== 200) throw new Error(`inscription ${i} : ${res.status} ${res.body}`);
    const token = res.json('token');
    http.put(`${BASE}/api/profile`, JSON.stringify({ displayName: `Perf ${i}`, nativeLanguage: 'fr', targetLanguage: 'en', level: 'A2', goal: null }),
      { headers: { ...json.headers, Authorization: `Bearer ${token}` } });
    users.push({ email, password, token });
  }
  return { users };
}

export function page(data) {
  const u = data.users[Math.floor(Math.random() * data.users.length)];
  const params = { headers: { Authorization: `Bearer ${u.token}`, 'Accept-Language': 'fr' } };
  const responses = http.batch(['profile', 'credits', 'speaking', 'scenarios', 'sessions/current', 'vocabulary']
    .map(p => ['GET', `${BASE}/api/${p}`, null, params]));
  for (const r of responses) check(r, { 'lecture 2xx': x => x.status >= 200 && x.status < 300 });
}

export function login(data) {
  const u = data.users[Math.floor(Math.random() * data.users.length)];
  const r = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email: u.email, password: u.password }), json);
  check(r, { 'connexion 200': x => x.status === 200 });
}
