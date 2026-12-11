const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const { createApplication } = await import('../server/app.js');
  const app=createApplication({origin:'http://localhost',databasePath:':memory:',hashKey:'',complianceReviewed:false});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({channel:process.env.PW_CHANNEL||'msedge',headless:true});
    const page=await browser.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.route('https://fonts.**/*',r=>r.abort());
    await page.context().route('https://api.whatsapp.com/**',r=>r.fulfill({contentType:'text/html',body:'<title>Test-only WhatsApp boundary</title>'}));
    const origin=`http://127.0.0.1:${app.server.address().port}`;
    for(const width of [1280,390,320]) {
      const height=width===320?568:900;
      await page.setViewportSize({width,height});
      await page.goto(origin+'/decision-maker-phone-numbers/');
      const trigger=page.locator('[data-chat-brief]'),dialog=page.locator('#brief-dialog'),form=page.locator('#brief-form');
      await trigger.click();await dialog.waitFor({state:'visible'});
      assert.equal(await trigger.getAttribute('aria-expanded'),'true');
      const box=await dialog.boundingBox();
      assert(box.x>=0&&box.x+box.width<=width+1&&box.y>=0&&box.y+box.height<=height+1);
      if(width<=600){assert.equal(Math.round(box.width),width);assert.equal(Math.round(box.height),height);}
      else assert((await dialog.getAttribute('class')).includes('chat-widget-mode'));
      await form.locator('[name=industry]').fill('CNC machining');
      await form.locator('[name=decisionMakers]').fill('Owners and managing directors');
      await form.locator('[name=location]').fill('Manchester');
      await form.locator('[name=quantity]').selectOption('3,000 phone numbers - GBP 525');
      const popupPromise=page.waitForEvent('popup');
      await form.getByRole('button',{name:'Continue on WhatsApp'}).click();
      const popup=await popupPromise;await popup.waitForLoadState('domcontentloaded');
      const url=new URL(popup.url()),text=url.searchParams.get('text');
      assert.equal(url.hostname,'api.whatsapp.com');assert.equal(url.searchParams.get('phone'),'447345208104');
      for(const value of ['decision-maker phone numbers','3,000 phone numbers - GBP 525','CNC machining','Owners and managing directors','Manchester'])assert(text.includes(value));
      assert(!text.includes('CVs'));await popup.close();
      await dialog.waitFor({state:'hidden'});assert.equal(await trigger.getAttribute('aria-expanded'),'false');
      await trigger.click();await dialog.getByRole('button',{name:'Close phone number enquiry'}).click();await dialog.waitFor({state:'hidden'});
      await trigger.click();await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
      if(width>600){await trigger.click();await page.mouse.click(10,200);await dialog.waitFor({state:'hidden'});}
      assert.equal(await page.locator('body').evaluate(el=>el.classList.contains('brief-open')),false);
      console.log(`Passed phone enquiry widget: ${width}px, open/close, formatted WhatsApp and keyboard`);
    }
    await page.setViewportSize({width:1280,height:900});await page.goto(origin+'/');
    await page.locator('[data-chat-brief]').click();
    await page.locator('#brief-form [name=role]').fill('Practice Nurse');
    await page.locator('#brief-form [name=location]').fill('Leeds');
    const popupPromise=page.waitForEvent('popup');await page.locator('#brief-form').getByRole('button',{name:'Continue on WhatsApp'}).click();
    const popup=await popupPromise;await popup.waitForLoadState('domcontentloaded');
    const text=new URL(popup.url()).searchParams.get('text');assert(text.includes('first 5 CVs free'));assert(text.includes('Role: Practice Nurse'));assert(!text.includes('decision-maker phone numbers'));
    await popup.close();assert.deepEqual(errors,[]);console.log('Passed existing CV sourcing widget regression.');
  }finally{if(browser)await browser.close();await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
