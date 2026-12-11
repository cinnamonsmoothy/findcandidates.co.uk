import test from 'node:test';
import assert from 'node:assert/strict';
import { createStripe } from '../server/stripe.js';
import { createEmailWorker, enqueue, openStore } from '../server/store.js';

test('Stripe REST request sends server price, one-time mode, targeting reference and idempotency', async () => {
  const original = globalThis.fetch; const calls=[];
  globalThis.fetch = async (url, options) => { calls.push({url,options}); return new Response(JSON.stringify({id:'cs_test_fixture',url:'https://checkout.stripe.com/c/pay/fixture'}), {status:200}); };
  try {
    const stripe=createStripe('sk_test_fixture');
    await stripe.createSession({id:'order-fixture',quantity:3000,amount:52500},'https://findcandidates.co.uk');
    const {url,options}=calls[0]; const params=options.body;
    assert.equal(url,'https://api.stripe.com/v1/checkout/sessions');
    assert.equal(options.headers['Idempotency-Key'],'phone-order-order-fixture');
    assert.equal(params.get('line_items[0][price_data][unit_amount]'),'52500');
    assert.equal(params.get('line_items[0][price_data][currency]'),'gbp');
    assert.equal(params.get('line_items[0][quantity]'),'1');
    assert.equal(params.get('mode'),'payment');
    assert.equal(params.get('metadata[order_id]'),'order-fixture');
    assert.equal(params.get('consent_collection[terms_of_service]'),'required');
    assert(params.get('success_url').includes('{CHECKOUT_SESSION_ID}'));
    assert(params.get('cancel_url').includes('checkout=cancelled'));
    await stripe.retrieveSession('cs_test_fixture');
    assert.equal(calls[1].options.method,'GET');
  } finally { globalThis.fetch=original; }
});

test('email failures remain queued, retries persist, and sent messages are not sent twice', async () => {
  const db=openStore(':memory:');
  const config={resendKey:'test-only'};
  enqueue(db,{id:'test-email',recipient:'customer@agency.test',subject:'Order',body:'Your order'});
  let attempts=0;
  const worker=createEmailWorker(db,config,async()=>{ if(++attempts===1) throw new Error('temporary outage'); });
  try {
    await worker();
    let row=db.prepare('SELECT * FROM email_outbox').get();
    assert.equal(row.sent_at,null);assert.equal(row.attempts,1);assert(row.next_attempt>Date.now());
    db.prepare('UPDATE email_outbox SET next_attempt=0').run();
    await worker();await worker();
    row=db.prepare('SELECT * FROM email_outbox').get();
    assert(row.sent_at);assert.equal(attempts,2);
  } finally { db.close(); }
});

test('uncertain mail older than provider idempotency window requires review rather than duplicate send', async () => {
  const db=openStore(':memory:');let attempts=0;
  enqueue(db,{id:'old-mail',recipient:'customer@agency.test',subject:'Order',body:'Your order'},Date.now()-24*3600000);
  db.prepare('UPDATE email_outbox SET attempts=1').run();
  const worker=createEmailWorker(db,{resendKey:'test-only'},async()=>attempts++);
  try { await worker();assert.equal(attempts,0);assert.equal(db.prepare('SELECT status FROM email_outbox').get().status,'review'); }
  finally { db.close(); }
});
