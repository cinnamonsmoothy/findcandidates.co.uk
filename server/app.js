import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHmac, randomUUID } from 'node:crypto';
import { openStore, transaction, enqueue, createEmailWorker, applyRetention } from './store.js';
import { createStripe, verifySignature } from './stripe.js';

export const PACKAGES = Object.freeze({ 1000: 19500, 3000: 52500, 5000: 82500, 10000: 145000 });
export const SECTORS = ['Healthcare', 'Children’s residential care', 'Adult social care', 'Construction', 'Engineering', 'Education', 'Technology', 'Hospitality', 'Logistics', 'Finance and accounting', 'Manufacturing', 'Sales and marketing', 'Other / Custom niche'];
const root = fileURLToPath(new URL('../', import.meta.url));
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const freeDomains = new Set(['gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.co.uk', 'outlook.com', 'outlook.co.uk', 'live.com', 'yahoo.com', 'yahoo.co.uk', 'aol.com', 'icloud.com', 'mailinator.com', 'example.com', 'example.org', 'example.net']);
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new HttpError(status, message); };
export function configFromEnv(env = process.env) {
  const origin = env.PUBLIC_ORIGIN || 'http://localhost:3000';
  const parsed = new URL(origin);
  if (parsed.origin !== origin || !['http:', 'https:'].includes(parsed.protocol)) throw new Error('PUBLIC_ORIGIN must be an origin without a trailing slash');
  if (env.NODE_ENV === 'production' && parsed.protocol !== 'https:') throw new Error('PUBLIC_ORIGIN must use HTTPS in production');
  return { origin, databasePath: env.DATABASE_PATH || './data/findcandidates.sqlite', hashKey: env.DATA_HASH_KEY || '', stripeKey: env.STRIPE_SECRET_KEY || '', webhookSecret: env.STRIPE_WEBHOOK_SECRET || '', resendKey: env.RESEND_API_KEY || '', emailFrom: env.EMAIL_FROM || '', teamEmail: env.TEAM_EMAIL || '', complianceReviewed: env.COMPLIANCE_REVIEWED === 'true', trustProxy: env.TRUST_PROXY === 'true' };
}
function availability(config) {
  const common = config.complianceReviewed && config.hashKey.length >= 32 && config.resendKey && config.emailFrom && EMAIL.test(config.teamEmail);
  return { samplesEnabled: Boolean(common), checkoutEnabled: Boolean(common && config.stripeKey && config.webhookSecret) };
}
function clean(value, name, min = 2, max = 160) {
  if (typeof value !== 'string') fail(400, `Please enter ${name}.`);
  const result = value.normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (result.length < min || result.length > max || /[<>\x00-\x1f\x7f]/.test(result)) fail(400, `Please check ${name}.`);
  return result;
}
function targeting(body) {
  if (!SECTORS.includes(body.sector)) fail(400, 'Please select a recruitment industry.');
  return { sector: body.sector, customNiche: body.sector === 'Other / Custom niche' ? clean(body.customNiche, 'your custom niche') : '', decisionMakers: clean(body.decisionMakers, 'your target decision-makers', 3, 500), location: clean(body.location, 'your target location') };
}
async function readBody(req, limit = 16384) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) fail(413, 'Request too large.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
function orderMessage(order) {
  const details = JSON.parse(order.targeting);
  return `Order: ${order.id}\nDirect phone numbers: ${order.quantity.toLocaleString('en-GB')}\nOne-time price: GBP ${(order.amount / 100).toFixed(2)}\nIndustry: ${details.customNiche || details.sector}\nDecision-makers: ${details.decisionMakers}\nLocation: ${details.location}\nDelivery target: 48 hours. Larger or highly specific lists may take longer.\nIf the requested volume is unavailable, we will offer revised targeting or refund the undeliverable numbers. No targeting substitutions without your agreement.`;
}
export function createApplication(config = configFromEnv(), services = {}) {
  const db = services.db || openStore(config.databasePath);
  const stripe = services.stripe || createStripe(config.stripeKey);
  const hash = value => createHmac('sha256', config.hashKey || 'unconfigured').update(value).digest('hex');
  const worker = createEmailWorker(db, config, services.sendEmail);
  let workerTimer;
  let retentionTimer;
  function rateLimit(req, action, limit) {
    const ip = config.trustProxy ? String(req.headers['x-forwarded-for'] || req.socket.remoteAddress).split(',')[0].trim() : req.socket.remoteAddress;
    const key = hash(`${action}:${ip}`);
    const now = Date.now();
    transaction(db, () => {
      db.prepare('DELETE FROM rate_limits WHERE expires_at<?').run(now);
      db.prepare('INSERT INTO rate_limits (key,count,expires_at) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1').run(key, now + 3600000);
      if (db.prepare('SELECT count FROM rate_limits WHERE key=?').get(key).count > limit) fail(429, 'Too many requests. Please try again in an hour.');
    });
  }
  async function paymentEvent(event) {
    if (!['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) return;
    if (db.prepare('SELECT id FROM stripe_events WHERE id=?').get(event.id)) return;
    const object = event.data?.object;
    if (!object?.id) fail(400, 'Invalid payment event.');
    // Fetch authoritative payment state; a redirect or an unsigned client claim cannot mark an order paid.
    const session = await stripe.retrieveSession(object.id);
    if (session.payment_status !== 'paid') return;
    const id = session.metadata?.order_id;
    const order = db.prepare('SELECT * FROM orders WHERE id=?').get(id || '');
    if (!order) return; // Other services may share this Stripe account.
    if (session.mode !== 'payment' || session.currency !== 'gbp' || session.amount_total !== order.amount || (order.session_id && order.session_id !== session.id) || session.client_reference_id !== order.id) fail(400, 'Payment does not match the order.');
    const email = session.customer_details?.email;
    if (typeof email !== 'string' || !EMAIL.test(email) || email.length > 254) fail(400, 'Missing customer email.');
    transaction(db, () => {
      if (db.prepare('SELECT id FROM stripe_events WHERE id=?').get(event.id)) return;
      const current = db.prepare('SELECT payment_status FROM orders WHERE id=?').get(id);
      db.prepare('INSERT INTO stripe_events (id,created_at) VALUES (?,?)').run(event.id, Date.now());
      if (current.payment_status === 'paid') return;
      db.prepare("UPDATE orders SET payment_status='paid', email=?, paid_at=?, session_id=? WHERE id=?").run(email, Date.now(), session.id, id);
      enqueue(db, { id: `order-${id}-customer`, recipient: email, subject: 'Your Findcandidates phone number order', body: `Thank you. Your payment is confirmed.\n\n${orderMessage(order)}\n\nWe will email your spreadsheet to this address. Reply to this email if you need help.` });
      enqueue(db, { id: `order-${id}-team`, recipient: config.teamEmail, subject: `Paid phone number order: ${order.quantity.toLocaleString('en-GB')}`, body: `${orderMessage(order)}\nCustomer: ${email}\n\nSource this order once only. Check the order's fulfilment status in the order manager before beginning work.` });
    });
  }
  async function handleApi(req, res, url) {
    if (req.method === 'GET' && url.pathname === '/api/config') return json(res, 200, availability(config));
    if (req.method === 'POST' && url.pathname === '/api/stripe/webhook') {
      const raw = await readBody(req, 262144);
      let event;
      try { event = verifySignature(raw, req.headers['stripe-signature'], config.webhookSecret); }
      catch { return json(res, 400, { error: 'Invalid webhook signature.' }); }
      await paymentEvent(event);
      return json(res, 200, { received: true });
    }
    if (req.method === 'GET' && url.pathname === '/api/order-status') {
      rateLimit(req, 'status', 240);
      const id = url.searchParams.get('session_id');
      if (!/^cs_(test_|live_)?[A-Za-z0-9_]{10,220}$/.test(id || '')) fail(400, 'Invalid checkout reference.');
      const order = db.prepare('SELECT id,payment_status,quantity,amount FROM orders WHERE session_id=?').get(id);
      if (!order) fail(404, 'Order not found.');
      return json(res, 200, { status: order.payment_status, ...(order.payment_status === 'paid' ? { orderId: order.id, quantity: order.quantity, amount: order.amount, currency: 'GBP' } : {}) });
    }
    if (req.method !== 'POST' || !['/api/samples', '/api/checkout'].includes(url.pathname)) fail(404, 'Not found.');
    if (req.headers.origin !== config.origin) fail(403, 'Please submit this form from our website.');
    if (!req.headers['content-type']?.startsWith('application/json')) fail(415, 'JSON required.');
    let body;
    try { body = JSON.parse((await readBody(req)).toString('utf8')); }
    catch (error) { if (error instanceof HttpError) throw error; fail(400, 'Invalid request.'); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) fail(400, 'Invalid request.');
    if (url.pathname === '/api/samples') {
      rateLimit(req, 'samples', 5);
      if (!availability(config).samplesEnabled) fail(503, 'Sample requests are not available yet. Please check back soon.');
      if (body.website) fail(400, 'Unable to accept this request.');
      const details = { fullName: clean(body.fullName, 'your full name', 2, 120), agency: clean(body.agency, 'your agency name'), email: clean(body.email, 'your work email', 5, 254).toLowerCase(), ...targeting(body), privacyVersion: '2026-12-11' };
      if (!EMAIL.test(details.email)) fail(400, 'Please enter a valid work email address.');
      const domain = details.email.split('@')[1];
      if (freeDomains.has(domain)) fail(400, 'Please use your recruitment agency’s work email address.');
      const agencyKey = hash(details.agency.toLowerCase().replace(/\b(limited|ltd|plc)\b/g, '').replace(/[^\p{L}\p{N}]/gu, ''));
      const domainKey = hash(domain);
      const id = randomUUID();
      transaction(db, () => {
        if (db.prepare('SELECT id FROM samples WHERE agency_key=? OR domain_key=?').get(agencyKey, domainKey)) fail(409, 'A free sample has already been requested for this agency. Please check with your team.');
        db.prepare('INSERT INTO samples (id,agency_key,domain_key,details,created_at) VALUES (?,?,?,?,?)').run(id, agencyKey, domainKey, JSON.stringify(details), Date.now());
        enqueue(db, { id: `sample-${id}-customer`, recipient: details.email, subject: 'Your five free Findcandidates phone numbers', body: `Hi ${details.fullName},\n\nWe have received your request for 5 direct decision-maker phone numbers. We will be in touch with your sample call list.\n\nAgency: ${details.agency}\nIndustry: ${details.customNiche || details.sector}\nDecision-makers: ${details.decisionMakers}\nLocation: ${details.location}\n\nNo payment details. No obligation. Your sample will be sourced by our team.` });
        enqueue(db, { id: `sample-${id}-team`, recipient: config.teamEmail, subject: 'New free phone-number sample request', body: `Sample request: ${id}\n${JSON.stringify(details, null, 2)}\n\nCheck agency identity and sourcing permissions, then source five actual numbers. Do not send fabricated records.` });
      });
      return json(res, 201, { received: true });
    }
    rateLimit(req, 'checkout', 20);
    if (!availability(config).checkoutEnabled) fail(503, 'Online checkout is not available yet. Please check back soon.');
    const quantity = String(body.package);
    if (!Object.hasOwn(PACKAGES, quantity)) fail(400, 'Please choose a valid package.');
    if (body.terms !== 'on') fail(400, 'Please accept the fulfilment terms.');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.requestId || '')) fail(400, 'Invalid order reference. Please refresh this page.');
    const details = JSON.stringify({ ...targeting(body), termsVersion: '2026-12-11' });
    let order = db.prepare('SELECT * FROM orders WHERE request_key=?').get(body.requestId);
    if (order && (order.quantity !== Number(quantity) || order.targeting !== details)) fail(409, 'Your selection has changed. Please refresh and try again.');
    if (order?.payment_status === 'paid') fail(409, 'This order has already been paid. Please check your confirmation email.');
    if (!order) {
      const id = randomUUID();
      db.prepare('INSERT INTO orders (id,request_key,quantity,amount,targeting,created_at) VALUES (?,?,?,?,?,?)').run(id, body.requestId, Number(quantity), PACKAGES[quantity], details, Date.now());
      order = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
    }
    if (order.session_id) {
      const existing = await stripe.retrieveSession(order.session_id);
      if (existing.status !== 'open') fail(409, 'This checkout has ended. Change your selection or refresh to create a new checkout.');
      return json(res, 200, { url: order.checkout_url });
    }
    const session = await stripe.createSession(order, config.origin);
    const checkoutUrl = new URL(session.url);
    if (checkoutUrl.protocol !== 'https:' || checkoutUrl.hostname !== 'checkout.stripe.com') throw new Error('Invalid Stripe URL');
    db.prepare('UPDATE orders SET session_id=?,checkout_url=? WHERE id=?').run(session.id, session.url, order.id);
    return json(res, 200, { url: session.url });
  }
  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https://www.googletagmanager.com https://www.google-analytics.com; connect-src 'self' https://www.google-analytics.com https://region1.google-analytics.com https://analytics.google.com https://stats.g.doubleclick.net; frame-src https://www.googletagmanager.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    try {
      const url = new URL(req.url, config.origin);
      if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
      if (!['GET', 'HEAD'].includes(req.method)) fail(405, 'Method not allowed.');
      if (/^\/apollo-leads(?:\/(?:index\.html)?)?$/.test(url.pathname)) {
        res.writeHead(301, { Location: `/decision-maker-phone-numbers/${url.search}`, 'Cache-Control': 'public, max-age=3600' }); return res.end();
      }
      let pathname;
      try { pathname = decodeURIComponent(url.pathname); } catch { fail(400, 'Invalid URL.'); }
      const filename = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
      const allowed = /^\/(index\.html|styles\.css|script\.js|sitemap\.xml|robots\.txt|assets\/[a-zA-Z0-9._-]+|(?:nhs-leads|websites)\/index\.html|decision-maker-phone-numbers\/(?:index\.html|order\.js|success\.html|success\.js|phone-numbers\.css|privacy\.html|terms\.html))$/.test(filename);
      if (!allowed) fail(404, 'Not found.');
      const file = resolve(root, `.${filename}`);
      const stats = await stat(file).catch(() => null);
      if (!stats?.isFile()) fail(404, 'Not found.');
      const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8' };
      res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': filename.endsWith('.html') ? 'no-cache' : 'public, max-age=3600' });
      res.end(req.method === 'HEAD' ? undefined : await readFile(file));
    } catch (error) {
      if (!error.status) console.error('Request failed:', error.name); // Do not log contact information or secrets.
      if (error.status === 429) res.setHeader('Retry-After', '3600');
      if (!res.headersSent) json(res, error.status || 503, { error: error.status ? error.message : 'This service is temporarily unavailable. Please try again.' });
      else res.end();
    }
  });
  server.requestTimeout = 20000;
  server.headersTimeout = 10000;
  return { server, db, worker, paymentEvent, startWorker: () => { applyRetention(db); retentionTimer = setInterval(() => applyRetention(db), 86400000); retentionTimer.unref(); workerTimer = setInterval(() => void worker().catch(() => console.error('Email queue unavailable')), 1000); workerTimer.unref(); }, close: async () => { clearInterval(workerTimer); clearInterval(retentionTimer); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); db.close(); } };
}
