// Regression: fresh HTML must not reuse legacy cached menu CSS or JavaScript.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { resolve, dirname } = require('node:path');
(async () => {
  const { createApplication } = await import('../server/app.js');
  const pages=['index.html','nhs-leads/index.html','websites/index.html','decision-maker-phone-numbers/index.html','decision-maker-phone-numbers/success.html','decision-maker-phone-numbers/terms.html','decision-maker-phone-numbers/privacy.html'];
  for(const page of pages){
    const source=readFileSync(resolve(page),'utf8');
    for(const match of source.matchAll(/(?:href|src)="([^"?]+\.(?:css|js))(?:\?v=([^"\s]+))?"/g)){
      if(match[1].startsWith('http'))continue;
      const hash=createHash('sha256').update(readFileSync(resolve(dirname(page),match[1]))).digest('hex').slice(0,12);
      assert.equal(match[2],hash,`${page}: stale version for ${match[1]}`);
    }
  }
  const app=createApplication({origin:'http://localhost',databasePath:':memory:',hashKey:'',complianceReviewed:false});
  await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
  let browser;
  try {
    browser=await chromium.launch({channel:process.env.PW_CHANNEL||'msedge',headless:true});
    const page=await browser.newPage();
    await page.route('https://fonts.**/*',r=>r.abort());
    let legacyRequests=0;
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if((url.pathname==='/styles.css'||url.pathname==='/script.js')&&!/^[a-f0-9]{12}$/.test(url.searchParams.get('v')||'')){
        legacyRequests++;return route.fulfill({contentType:url.pathname.endsWith('.css')?'text/css':'text/javascript',body:'/* stale browser cache */'});
      }
      return route.fallback();
    });
    for(const url of ['/','/nhs-leads/','/websites/','/decision-maker-phone-numbers/']){
      for(const width of [1280,390]){
        await page.setViewportSize({width,height:900});
        await page.goto(`http://127.0.0.1:${app.server.address().port}${url}`);
        if(width<=800){
          const burger=page.getByRole('button',{name:'Open menu',exact:true});
          await burger.click();
          const menu=page.getByRole('dialog',{name:'Website menu'});
          assert(await menu.isVisible());
          const bounds=await menu.boundingBox();assert.equal(bounds.width,width);assert.equal(bounds.height,900);
          await menu.getByRole('button',{name:'Services',exact:true}).click();
          assert(await menu.getByRole('link',{name:'Decision Maker Phone Numbers',exact:true}).isVisible());
          assert(await menu.getByRole('link',{name:'Home',exact:true}).isVisible());
          assert(await menu.getByRole('link',{name:'Blog',exact:true}).isVisible());
          assert(await menu.locator('.mobile-menu-whatsapp').isVisible());
          await page.keyboard.press('Escape');
          assert.equal(await menu.isVisible(),false);
          await page.waitForFunction(()=>document.querySelector('.mobile-menu-toggle').getAttribute('aria-expanded')==='false');
          console.log(`Passed full-screen mobile navigation: ${url} at ${width}px`);
          continue;
        }
        const trigger=page.locator('.services-trigger');
        const submenu=page.locator('.services-submenu-trigger');
        const panel=page.locator('.services-submenu-panel');
        if(width>800)await trigger.hover();else await trigger.click();
        assert.equal(await panel.isVisible(),false);
        const icon=await submenu.locator('svg').boundingBox();assert(icon.width<=16&&icon.height<=16);
        if(width>800)await submenu.hover();else await submenu.click();
        await panel.waitFor({state:'visible'});
        assert.equal(await submenu.getAttribute('aria-expanded'),'true');
        const box=await panel.boundingBox();
        if(width>800){const parent=await submenu.boundingBox();assert(box.x>=parent.x+parent.width);}
        else assert(box.x>=0&&box.x+box.width<=width);
        await panel.getByText('NHS Leads',{exact:true}).hover();
        assert(await panel.isVisible());
        await panel.locator('a').first().focus();
        await page.keyboard.press('Escape');assert.equal(await panel.isVisible(),false,JSON.stringify({url,width,state:await submenu.getAttribute('aria-expanded'),focus:await page.evaluate(()=>document.activeElement.className)}));
        if(width>800)await page.keyboard.press('Enter');else await submenu.click();
        await panel.waitFor({state:'visible'});
        await page.mouse.click(20,700);
        assert.equal(await panel.isVisible(),false);
        console.log(`Passed cached-asset menu regression: ${url} at ${width}px`);
      }
    }
    assert.equal(legacyRequests,0);
  }finally{if(browser)await browser.close();await app.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
