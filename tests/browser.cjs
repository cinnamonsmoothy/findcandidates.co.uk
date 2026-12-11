// Optional browser checks: requires Playwright and Microsoft Edge (or PW_CHANNEL).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdir } = require('node:fs/promises');
const { createHmac } = require('node:crypto');
(async () => {
  const { createApplication } = await import('../server/app.js');
  const sessions = new Map();
  const config = { origin: '', databasePath: ':memory:', hashKey: 'x'.repeat(64), stripeKey: 'test-only', webhookSecret: 'test-only', resendKey: 'test-only', emailFrom: 'team@fc.test', teamEmail: 'team@fc.test', complianceReviewed: true };
  const app = createApplication(config, { stripe: {
    createSession: async order => { const session = { id: 'cs_test_' + order.id.replaceAll('-', ''), url: 'https://checkout.stripe.com/c/pay/test-session', mode: 'payment', status: 'open', payment_status: 'unpaid', currency: 'gbp', amount_total: order.amount, metadata: { order_id: order.id }, client_reference_id: order.id, customer_details: { email: 'buyer@agency.test' } }; sessions.set(session.id, session); return session; },
    retrieveSession: async id => sessions.get(id)
  }, sendEmail: async () => {} });
  let browser;
  try {
    await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
    config.origin = `http://127.0.0.1:${app.server.address().port}`;
    browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge', headless: true });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    const errors=[];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://fonts.**/*', route => route.abort());
    await page.context().route('https://api.whatsapp.com/**', route => route.fulfill({ contentType: 'text/html', body: '<title>Test-only WhatsApp boundary</title>' }));
    await page.route('https://checkout.stripe.com/**', route => route.fulfill({ contentType: 'text/html', body: '<title>Test-only hosted-checkout boundary</title>' }));
    await page.goto(config.origin + '/decision-maker-phone-numbers/');
    await page.waitForFunction(() => !document.querySelector('#phone-order-form button[type=submit]').disabled);
    assert.equal(await page.locator('h1').count(), 1);
    assert.deepEqual(await page.locator('h1>span').allTextContents(), ['1000','Decision Maker','Phone Numbers','(for recruiters)']);
    for(const cta of await page.locator('[data-sample-cta]').all()) {
      assert.equal(await cta.textContent(), 'Get 5 phone numbers free');
      const popupPromise = page.waitForEvent('popup');
      await cta.click();
      const popup = await popupPromise;
      await popup.waitForLoadState('domcontentloaded');
      const destination = new URL(popup.url());
      assert.equal(destination.hostname, 'api.whatsapp.com');
      assert.equal(destination.searchParams.get('phone'), '447345208104');
      assert(destination.searchParams.get('text').includes('5 decision-maker phone numbers free'));
      await popup.close();
    }
    const form = page.locator('#phone-order-form');
    for(const [quantity,total] of [['1000','£195'],['3000','£525'],['5000','£825'],['10000','£1,450']]) {
      await form.locator(`label:has(input[value="${quantity}"])`).click();
      const summary=await page.locator('#order-summary').innerText();
      for(const text of [total]) assert(summary.includes(text), summary);
    }
    assert.equal(await form.locator('input:not([type=radio])').count(),2);
    await form.locator('[name=sector]').fill('CNC machining');
    await form.locator('[name=decisionMakers]').fill('Owners and directors');
    const basketPopup = page.waitForEvent('popup');
    await form.getByRole('button', { name: 'Add to Basket' }).click();
    const basket = await basketPopup;
    await basket.waitForLoadState('domcontentloaded');
    const basketUrl = new URL(basket.url());
    const basketText = basketUrl.searchParams.get('text');
    assert.equal(basketUrl.hostname,'api.whatsapp.com');
    for(const text of ['*My basket*','10,000 direct phone numbers','\u00a31,450','CNC machining','Owners and directors']) assert(basketText.includes(text));
    await basket.close();
    await page.reload();
    assert.equal(await page.locator('#order-sector').inputValue(),'CNC machining');
    assert.equal(await page.locator('#phone-sample-form').count(),0);
    assert.equal(await page.locator('#free-sample [data-sample-cta]').count(),1);
    await form.locator('label:has(input[value="1000"])').click();
    assert.equal(await page.locator('#roi-close').inputValue(),'0.5');
    assert.equal(await page.locator('#roi-revenue').innerText(),'\u00a330,000');
    assert.equal(await page.locator('#roi-placements').innerText(),'5');
    assert.equal(await page.locator('#roi-cost, #roi-net, #roi-return').count(),0);
    for(const [label,id,raised,initial] of [['calls planned','roi-calls','1100','1000'],['call-to-placement rate','roi-close','0.6','0.5'],['average candidate salary','roi-salary','41000','40000'],['recruitment fee','roi-fee','16','15']]) {
      const up=page.getByRole('button',{name:'Increase '+label,exact:true});
      const down=page.getByRole('button',{name:'Decrease '+label,exact:true});
      await up.click(); assert.equal(await page.locator('#'+id).inputValue(),raised);
      await down.click(); assert.equal(await page.locator('#'+id).inputValue(),initial);
      const {u,d}=await up.evaluate(el=>({u:el.getBoundingClientRect().toJSON(),d:el.nextElementSibling.getBoundingClientRect().toJSON()}));
      assert(u.width>=44&&u.height>=30&&Math.abs(u.x-d.x)<1&&d.y>=u.y+u.height-1,JSON.stringify({label,u,d}));
    }
    await page.locator('#roi-calls').fill('2000');
    assert.equal(await page.locator('#roi-revenue').innerText(),'\u00a360,000');
    await page.locator('#roi-close').fill('0');
    assert.equal(await page.locator('#roi-revenue').innerText(),'\u00a30');
    assert(await page.getByRole('button',{name:'Decrease call-to-placement rate',exact:true}).isDisabled());
    await page.locator('#roi-close').fill('0.5');
    await page.locator('#roi-salary').fill('50000');
    await page.locator('#roi-fee').fill('20');
    assert.equal(await page.locator('#roi-revenue').innerText(),'\u00a3100,000');
    await form.locator('label:has(input[value="5000"])').click();
    assert.equal(await page.locator('#roi-revenue').innerText(),'\u00a3100,000');
    await page.locator('#roi-close').fill('101');
    assert.equal(await page.locator('#roi-revenue').innerText(),'\u2014');
    assert.equal(await page.locator('.niche-simple li').count(),12);
    assert((await page.locator('.niche-simple').innerText()).includes('CNC machining'));
    assert((await page.locator('.niche-simple').innerText()).includes('Children'));
    await mkdir('test-results',{recursive:true});
    for(const width of [1440,768,390,320]) {
      await page.setViewportSize({width,height:width>800?1000:844});
      await page.goto(config.origin+'/decision-maker-phone-numbers/');
      await page.waitForFunction(()=>!document.querySelector('#phone-order-form button').disabled);
      await page.addStyleTag({content:'.reveal{opacity:1!important;transform:none!important;transition:none!important}'});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`Overflow at ${width}`);
      const box=await page.locator('h1').boundingBox(); assert(box.x>=0&&box.x+box.width<=width);
      if(width===1440||width===390) { await page.screenshot({path:`test-results/phone-numbers-${width}.png`,fullPage:true,animations:'disabled'}); await page.screenshot({path:`test-results/hero-${width}.png`,animations:'disabled'}); await page.locator('#order').screenshot({path:`test-results/order-${width}.png`,animations:'disabled'}); }
      await page.locator('.services-trigger').click();
      if(width>800) await page.locator('.services-submenu-trigger').hover();
      else await page.locator('.services-submenu-trigger').click();
      await page.locator('.services-submenu-panel').waitFor({state:'visible'});
      await page.getByRole('link',{name:'Decision Maker Phone Numbers Direct numbers for your recruitment niche'}).waitFor({state:'visible'});
    }
    for(const url of ['/','/nhs-leads/','/websites/']) {
      await page.goto(config.origin+url);
      assert.equal(await page.locator('a[href*="decision-maker-phone-numbers"]').count(),1);
    }
    assert.deepEqual(errors,[]);
    console.log('Passed: all WhatsApp sample CTAs, four package calculations, targeting, formatted WhatsApp basket, draft restoration, calculator stepper controls, calculations and validation, simple niche list, WhatsApp sample funnel, navigation and responsive widths 320/390/768/1440.');
  } finally { if(browser) await browser.close(); await app.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
