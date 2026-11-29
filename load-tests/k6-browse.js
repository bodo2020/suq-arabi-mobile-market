// Read-only browse load test for the customer app backend (anon key only, no writes, no login).
// Run:  SUPABASE_URL=https://<ref>.supabase.co SUPABASE_ANON_KEY=<publishable key> k6 run -e PROFILE=smoke load-tests/k6-browse.js
// PROFILE: smoke (1 VU, 20 s) | light (up to 20 VUs) | medium (up to 60 VUs) | heavy (up to 150 VUs)
import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Trend, Rate } from 'k6/metrics';

const URL = __ENV.SUPABASE_URL;
const KEY = __ENV.SUPABASE_ANON_KEY;
const BRANCH = __ENV.BRANCH_ID || null;
const profile = __ENV.PROFILE || 'smoke';

const stages = {
  smoke: [{ duration: '20s', target: 1 }],
  light: [{ duration: '30s', target: 10 }, { duration: '60s', target: 20 }, { duration: '30s', target: 0 }],
  medium: [{ duration: '45s', target: 30 }, { duration: '90s', target: 60 }, { duration: '45s', target: 0 }],
  heavy: [{ duration: '60s', target: 75 }, { duration: '120s', target: 150 }, { duration: '60s', target: 0 }],
}[profile];

export const options = {
  stages,
  thresholds: {
    http_req_failed: ['rate<0.02'],
    http_req_duration: ['p(95)<1500'],
    home_ms: ['p(95)<1500'],
    products_ms: ['p(95)<1500'],
  },
};

const home = new Trend('home_ms', true);
const cats = new Trend('categories_ms', true);
const best = new Trend('best_sellers_ms', true);
const products = new Trend('products_ms', true);
const ok = new Rate('checks_ok');

const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const rpc = (name, body) => http.post(`${URL}/rest/v1/rpc/${name}`, JSON.stringify(body), { headers, tags: { name } });
const get = (path, name) => http.get(`${URL}/rest/v1/${path}`, { headers, tags: { name } });

export default function () {
  group('home', () => {
    const r = rpc('get_public_home_page', { p_branch_id: BRANCH, p_experiment_seed: `k6-${__VU}` });
    home.add(r.timings.duration);
    ok.add(check(r, { 'home 200': x => x.status === 200 }));
  });
  sleep(1 + Math.random());
  group('categories', () => {
    const r = get('main_categories?select=id,name,image_url&order=position&limit=60', 'main_categories');
    cats.add(r.timings.duration);
    ok.add(check(r, { 'categories 200': x => x.status === 200 }));
  });
  group('best sellers', () => {
    const r = rpc('get_home_best_sellers_v1', { p_branch_id: BRANCH, p_min: 24 });
    best.add(r.timings.duration);
    ok.add(check(r, { 'best 200': x => x.status === 200 }));
  });
  sleep(1 + Math.random());
  group('product list', () => {
    const offset = Math.floor(Math.random() * 40) * 24;
    const r = get(`products?select=id,name,price,image_urls&archived_at=is.null&order=name&limit=24&offset=${offset}`, 'products');
    products.add(r.timings.duration);
    ok.add(check(r, { 'products 200': x => x.status === 200 }));
  });
  sleep(2 + Math.random() * 2);
}
