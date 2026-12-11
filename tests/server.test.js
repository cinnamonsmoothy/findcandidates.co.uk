import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHmac } from 'node:crypto';
import { createApplication, PACKAGES, configFromEnv } from '../server/app.js';
import { openStore, applyRetention } from '../server/store.js';
import { verifySignature } from '../server/stripe.js';

async function fixture(options = {}) {
  const sessions = new Map(); let creates = 0; const sent = [];
  const config = { origin: '', databasePath: ':memory:', hashKey: 'a'.repeat(64), stripeKey: 'sk_test_fixture', webhookSecret: 'whsec_fixture', resendKey: 're_fixture', emailFrom: 'Findcandidates <orders@fc.test>', teamEmail: 'team@fc.test', complianceReviewed: true, trustProxy: false, ...options };
  const stripe = {
    async createSession(order) {
      creates++;
      const session = { id: `cs_test_${order.id.replaceAll('-', '')}`, url: `https://checkout.stripe.com/c/pay/${order.id}`, status: 'open', mode: 'payment', payment_status: 'unpaid', currency: 'gbp', amount_total: order.amount, client_reference_id: order.id, metadata: { order_id: order.id }, customer_details: { email: 'buyer@agency.test' } };
      sessions.set(session.id, session); return session;
    },
    async retrieveSession(id) { assert(sessions.has(id)); return sessions.get(id); }
  };
  const app = createApplication(config, { stripe, sendEmail: async message => sent.push(message) });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  config.origin = `http://127.0.0.1:${app.server.address().port}`;
  const post = (url, body, headers = {}) => fetch(config.origin + url, { method: 'POST', headers: { origin: config.origin, 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const webhook = async (id, type = 'checkout.session.completed') => {
    const raw = JSON.stringify({ id, type, data: { object: { id: [...sessions.keys()].at(-1) } } });
    const t = Math.floor(Date.now() / 1000);
    const sig = createHmac('sha256', config.webhookSecret).update(`${t}.${raw}`).digest('hex');
    return fetch(config.origin + '/api/stripe/webhook', { method: 'POST', headers: { 'stripe-signature': `t=${t},v1=${sig}` }, body: raw });
  };
  return { ...app, config, sessions, sent, post, webhook, creates: () => creates };
}
const target = { sector: 'Healthcare', decisionMakers: 'Owners and managing directors', location: 'United Kingdom' };
const order = (quantity = '1000') => ({ ...target, package: quantity, terms: 'on', requestId: randomUUID() });
const sample = () => ({ ...target, fullName: 'Alex Reed', agency: 'Clearwater Recruitment Ltd', email: 'alex@clearwater.test', website: '' });

test('unconfigured deployments disable both funnels and protect private files', async t => {
  const f = await fixture({ complianceReviewed: false }); t.after(f.close);
  assert.deepEqual(await (await fetch(f.config.origin + '/api/config')).json(), { samplesEnabled: false, checkoutEnabled: false });
  assert.equal((await f.post('/api/checkout', order())).status, 503);
  assert.equal((await f.post('/api/samples', sample())).status, 503);
  for (const file of ['/server/app.js', '/.env', '/data/findcandidates.sqlite', '/package.json', '/.git/config']) assert.equal((await fetch(f.config.origin + file)).status, 404);
  const redirect = await fetch(f.config.origin + '/apollo-leads/?x=1', { redirect: 'manual' });
  assert.equal(redirect.status, 301); assert.equal(redirect.headers.get('location'), '/decision-maker-phone-numbers/?x=1');
});

test('all package amounts are authoritative, selection is validated and retries reuse checkout', async t => {
  const f = await fixture(); t.after(f.close);
  for (const [quantity, amount] of Object.entries(PACKAGES)) {
    const body = { ...order(quantity), amount: 1, price: 1 };
    assert.equal((await f.post('/api/checkout', body)).status, 200);
    const saved = f.db.prepare('SELECT * FROM orders WHERE request_key=?').get(body.requestId);
    assert.equal(saved.amount, amount);
    assert.equal(JSON.parse(saved.targeting).decisionMakers, target.decisionMakers);
    assert.equal((await f.post('/api/checkout', body)).status, 200);
  }
  assert.equal(f.creates(), 4);
  assert.equal((await f.post('/api/checkout', order('2000'))).status, 400);
  assert.equal((await f.post('/api/checkout', { ...order(), terms: '' })).status, 400);
  assert.equal((await f.post('/api/checkout', order(), { origin: 'https://evil.test' })).status, 403);
  const body = order(); await f.post('/api/checkout', body);
  assert.equal((await f.post('/api/checkout', { ...body, location: 'France' })).status, 409);
});

test('signed paid webhooks fulfil once, persist payment and enqueue exactly two confirmations', async t => {
  const f = await fixture(); t.after(f.close);
  await f.post('/api/checkout', order());
  const session = [...f.sessions.values()][0];
  const endpoint = `${f.config.origin}/api/order-status?session_id=${session.id}`;
  assert.equal((await (await fetch(endpoint)).json()).status, 'pending');
  assert.equal((await f.webhook('evt_unpaid')).status, 200);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM email_outbox').get().n, 0);
  session.payment_status = 'paid'; session.status = 'complete';
  assert.equal((await f.webhook('evt_paid')).status, 200);
  assert.equal((await f.webhook('evt_paid')).status, 200);
  assert.equal((await f.webhook('evt_other', 'checkout.session.async_payment_succeeded')).status, 200);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM email_outbox').get().n, 2);
  assert.equal(f.db.prepare('SELECT fulfilment_status FROM orders').get().fulfilment_status, 'unfulfilled');
  const status = await (await fetch(endpoint)).json();
  assert.equal(status.status, 'paid'); assert.equal(status.amount, 19500);
  assert.equal(status.email, undefined); assert.equal(status.targeting, undefined);
  await f.worker(); await f.worker(); await f.worker();
  assert.equal(f.sent.length, 2);
  assert.equal((await f.post('/api/stripe/webhook', {})).status, 400);
});

test('webhooks reject mismatched amounts without changing payment or queuing fulfilment', async t => {
  const f = await fixture(); t.after(f.close);
  await f.post('/api/checkout', order());
  const session = [...f.sessions.values()][0]; session.payment_status = 'paid'; session.amount_total = 1;
  assert.equal((await f.webhook('evt_tampered')).status, 400);
  assert.equal(f.db.prepare('SELECT payment_status FROM orders').get().payment_status, 'pending');
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM email_outbox').get().n, 0);
});

test('sample requests store targeting, enqueue emails and reject duplicate agency/domain requests', async t => {
  const f = await fixture(); t.after(f.close);
  assert.equal((await f.post('/api/samples', sample())).status, 201);
  const stored = f.db.prepare('SELECT * FROM samples').get();
  assert.equal(JSON.parse(stored.details).location, 'United Kingdom');
  assert.equal((await f.post('/api/samples', { ...sample(), email: 'other@clearwater.test', agency: 'Another agency' })).status, 409);
  assert.equal((await f.post('/api/samples', { ...sample(), email: 'alex@different.test', agency: 'CLEARWATER RECRUITMENT LIMITED' })).status, 409);
  assert.equal(f.db.prepare('SELECT count(*) AS n FROM samples').get().n, 1);
  await f.worker(); await f.worker(); assert.equal(f.sent.length, 2);
});

test('sample validation, custom niche, spam field and durable rate limiting', async t => {
  const f = await fixture(); t.after(f.close);
  assert.equal((await f.post('/api/samples', { ...sample(), website: 'spam' })).status, 400);
  assert.equal((await f.post('/api/samples', { ...sample(), email: 'alex@gmail.com' })).status, 400);
  assert.equal((await f.post('/api/samples', { ...sample(), fullName: '<script>alert(1)</script>' })).status, 400);
  assert.equal((await f.post('/api/samples', { ...sample(), sector: 'Other / Custom niche', customNiche: '' })).status, 400);
  assert.equal((await f.post('/api/samples', { ...sample(), sector: 'Other / Custom niche', customNiche: 'Independent nurseries' })).status, 201);
  assert.equal((await f.post('/api/samples', { ...sample(), agency: 'Yet another', email: 'test@newagency.test' })).status, 429);
});

test('invalid and stale signatures are rejected, including malformed v1 digests', () => {
  const raw = Buffer.from('{"id":"evt_test"}'); const secret = 'whsec_test'; const timestamp = Math.floor(Date.now()/1000);
  const sig = createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest('hex');
  assert.equal(verifySignature(raw, `t=${timestamp},v1=00,v1=${sig}`, secret).id, 'evt_test');
  assert.throws(() => verifySignature(raw, `t=${timestamp},v1=${'0'.repeat(64)}`, secret));
  assert.throws(() => verifySignature(raw, `t=${timestamp},v1=${sig}`, secret, Date.now()+600000));
  assert.throws(() => configFromEnv({ PUBLIC_ORIGIN: 'http://findcandidates.co.uk', NODE_ENV: 'production' }));
});

test('retention erases old sample PII while retaining eligibility keys', () => {
  const db = openStore(':memory:'); const now=Date.now();
  db.prepare('INSERT INTO samples(id,agency_key,domain_key,details,created_at) VALUES (?,?,?,?,?)').run('old','agency-hash','domain-hash','{"email":"old@agency.test"}',now-91*86400000);
  applyRetention(db, now);
  const row=db.prepare('SELECT * FROM samples').get(); assert.equal(row.details,'{}'); assert.equal(row.domain_key,'domain-hash');
  db.close();
});
