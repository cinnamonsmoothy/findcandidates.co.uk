const { chromium } = require('playwright');
const assert = require('node:assert/strict');
(async () => {
  const { createApplication } = await import('../server/app.js');
  const app = createApplication({origin:'http://localhost',databasePath:':memory:',hashKey:'',complianceReviewed:false});
  await new Promise(resolve => app.server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({channel:process.env.PW_CHANNEL||'msedge',headless:true});
    const page = await browser.newPage();
    const errors = [];page.on('pageerror',error=>errors.push(error.message));
    await page.route('https://fonts.**/*',r=>r.abort());
    await page.addInitScript(() => {window.open=(url)=>{window.__whatsappUrl=url;};});
    const origin = `http://127.0.0.1:${app.server.address().port}`;
    for(const width of [1280,390,320]) {
      await page.setViewportSize({width,height:width===320?568:900});
      await page.goto(origin+'/');
      const launcher=page.locator('.support-launcher'),chat=page.locator('#support-chat');
      const badge=page.locator('.support-badge');
      assert.equal(await badge.isVisible(),false);
      await badge.waitFor({state:'visible',timeout:7000});
      assert.equal(await badge.textContent(),'1');
      await page.waitForFunction(()=>document.querySelector('.support-badge').textContent==='2',{},{timeout:5000});
      assert.equal(await badge.textContent(),'2');
      await page.waitForFunction(()=>document.querySelector('.support-badge').textContent==='3',{},{timeout:5000});
      assert.equal(await badge.textContent(),'3');
      await launcher.click();
      assert.equal(await badge.isVisible(),false);
      assert.equal(await launcher.getAttribute('aria-expanded'),'true');
      assert(await chat.isVisible());
      assert.deepEqual(await chat.locator('.support-bubble').allTextContents(),["Hi, it's Aurora \u{1F60A}","got any roles you're recruiting for at the moment?","we can get you 5 CVs for free to get started, it can be for any role"]);
      assert.equal(await chat.locator('#support-title').textContent(),'Findcandidates Support');
      assert.equal(await chat.locator('.support-presence').textContent(),'ONLINE');
      assert.equal(await chat.locator('.support-handoff').count(),0);
      await chat.evaluate(element=>Promise.all(element.getAnimations().map(animation=>animation.finished)));
      const box=await chat.boundingBox();
      assert(box.x>=0&&box.x+box.width<=width+1&&box.y>=0&&box.y+box.height<=(width===320?568:900)+1);
      if(width<=800){assert.equal(Math.round(box.width),width);assert.equal(Math.round(box.height),width===320?568:900);}
      else {assert.equal(Math.round(box.width),560);assert.equal(Math.round(box.height),740);}
      assert(await chat.locator('.support-send').isDisabled());
      await chat.getByRole('button',{name:"I'd like my 5 free CVs",exact:true}).click();
      const input=chat.getByRole('textbox',{name:'Your message'});
      assert.equal(await input.inputValue(),"Hi! I'd love to try your 5 free CVs.");
      await input.press('Enter');
      let url=new URL(await page.evaluate(()=>window.__whatsappUrl));
      assert.equal(url.hostname,'api.whatsapp.com');
      assert.equal(url.searchParams.get('phone'),'447345208104');
      assert.equal(url.searchParams.get('text'),"Hi! I'd love to try your 5 free CVs.");
      const custom='Hi! Hiring nurses & care staff + managers?';
      await input.fill(custom);
      await chat.getByRole('button',{name:'Send message on WhatsApp',exact:true}).click();
      url=new URL(await page.evaluate(()=>window.__whatsappUrl));
      assert.equal(url.searchParams.get('text'),custom);
      await page.keyboard.press('Escape');
      assert.equal(await chat.isVisible(),false);
      await launcher.click();assert.equal(await badge.isVisible(),false);
      await chat.getByRole('button',{name:'Close chat',exact:true}).click();
      console.log(`Passed WhatsApp widget timing, messages and layout at ${width}px`);
    }
    for(const route of ['/nhs-leads/','/websites/','/decision-maker-phone-numbers/','/decision-maker-phone-numbers/privacy.html','/decision-maker-phone-numbers/terms.html','/decision-maker-phone-numbers/success.html']) {
      await page.goto(origin+route);
      assert.equal(await page.locator('.support-launcher').count(),1,route);
      assert.equal(await page.locator('.chat-float').count(),0,route);
    }
    assert.deepEqual(errors,[]);
  } finally {if(browser)await browser.close();await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
