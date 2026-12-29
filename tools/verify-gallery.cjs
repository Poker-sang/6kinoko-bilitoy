const {chromium}=require('playwright-core'),path=require('node:path');
const {pathToFileURL}=require('node:url'),assert=require('node:assert/strict'),fs=require('node:fs');
const out=path.resolve(__dirname,'../test-results/cn-view');
fs.mkdirSync(out,{recursive:true});
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.K6_EDGE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
  try{
    const page=await browser.newPage({offline:true,viewport:{width:1120,height:844},hasTouch:true});
    const errors=[];page.on('pageerror',e=>errors.push(String(e)));
    await page.goto(pathToFileURL(path.resolve(__dirname,'../release/菜单与帮助对照.html')).href);
    const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
    const ok=async()=>assert.equal(await page.evaluate(async()=>{
      await Promise.all([...document.images].map(img=>img.decode()));
      return [...document.querySelectorAll('#frame img')].every(i=>i.naturalWidth===640&&i.naturalHeight===480)&&
        [...document.querySelectorAll('#frame img')].filter(i=>getComputedStyle(i).visibility==='visible').length===1&&
        document.documentElement.scrollWidth<=innerWidth;
    }),true);
    await ok();await shot('desktop');
    await page.locator('nav button').nth(8).click();
    await ok();const before=await page.locator('#frame').screenshot();
    await page.locator('#frame').hover();await page.mouse.down();
    const hold=await page.locator('#frame').screenshot();assert.ok(!before.equals(hold));await page.mouse.up();
    assert.ok(before.equals(await page.locator('#frame').screenshot()));
    await page.locator('#ja').click();assert.ok(hold.equals(await page.locator('#frame').screenshot()));
    await page.locator('#hant').click();
    const tc=await page.locator('#frame').screenshot();
    assert.ok(!before.equals(tc)&&!hold.equals(tc));
    await page.keyboard.down('Space');assert.ok(hold.equals(await page.locator('#frame').screenshot()));
    await page.keyboard.up('Space');assert.ok(tc.equals(await page.locator('#frame').screenshot()));
    await page.locator('#ja').click();
    await page.keyboard.down('Space');assert.ok(tc.equals(await page.locator('#frame').screenshot()));
    await page.keyboard.up('Space');
    for(let i=0;i<17;i++){
      await page.keyboard.press('ArrowRight');await ok();
      for(const [k,tag] of ['zh','hant','ja'].entries()){
        await page.keyboard.press(String(k+1));
        assert.equal(await page.locator('#frame').getAttribute('data-active'),tag);
      }
    }
    await page.locator('#hant').click();
    const frame=page.locator('#frame'), art=page.locator('#detail');
    const visible=async()=>{await ok();await art.waitFor({state:'visible'})};
    for(let i=0;i<9;i++){
      await page.locator('nav button').nth(8+i).click();
      await page.keyboard.press('4');await visible();
      assert.equal(await frame.getAttribute('data-active'),'bare');
      const png=await art.evaluate(el=>el.toDataURL().split(',')[1]);
      fs.writeFileSync(path.join(out,'art-'+(i+1)+'.png'),Buffer.from(png,'base64'));
      const bare=await frame.screenshot();
      await page.keyboard.down('Space');
      assert.equal(await frame.getAttribute('data-active'),'ja');
      assert.ok(!bare.equals(await frame.screenshot()));
      await page.keyboard.up('Space');
      assert.ok(bare.equals(await frame.screenshot()));
    }
    await page.locator('nav button').nth(8).click();await visible();await shot('clean');
    await page.locator('[data-scale="4"]').click();await visible();await shot('zoom');
    const detail=await frame.screenshot();
    await page.keyboard.press('1');
    assert.ok(!detail.equals(await frame.screenshot()));
    await page.keyboard.press('4');
    assert.ok(detail.equals(await frame.screenshot()));
    const drag=async()=>{
      const session=await page.context().newCDPSession(page);
      const {x,y,width,height}=await frame.boundingBox();
      const send=(type,u)=>session.send('Input.dispatchTouchEvent',{type,
        touchPoints:u?[{x:x+u*width,y:y+.5*height,id:1}]:[]});
      await send('touchStart',.2);
      await send('touchMove',.44);
      await send('touchMove',.8);
      await send('touchEnd');
      await session.detach();
      await page.waitForTimeout(300);
      assert.equal(await frame.getAttribute('data-active'),'bare');
    };
    await drag();
    assert.ok(!detail.equals(await frame.screenshot()));
    await page.keyboard.press('-');await visible();
    assert.equal(await page.locator('[data-scale="2"]').getAttribute('aria-pressed'),'true');
    await page.locator('nav button').nth(1).click();await ok();
    assert.equal(await page.locator('#art').isVisible(),false);
    assert.equal(await art.isVisible(),false);
    assert.equal(await frame.getAttribute('data-active'),'zh');
    await page.locator('nav button').nth(8).click();
    await page.locator('#hant').click();
    for(const width of [320,366,390,440,604,620,861,910]){
      await page.setViewportSize({width,height:700});await ok();
      if(width<860){
        await page.locator('select').selectOption('12');await ok();await shot('mobile'+width);
        if(width===320||width===390){
          await page.locator('select').selectOption('8');await ok();
          await page.locator('#bare').tap();await visible();
          await page.locator('[data-scale="4"]').tap();await visible();
          await shot('mobile-zoom'+width);
          const first=await frame.screenshot();await drag();
          assert.ok(!first.equals(await frame.screenshot()));
          await page.locator('[data-scale="1"]').tap();
          assert.equal(await page.locator('[data-scale="1"]').getAttribute('aria-pressed'),'true');
          await page.locator('#bare').tap();
          await page.waitForTimeout(100);
          assert.equal(await art.isVisible(),false);
          assert.equal(await frame.getAttribute('data-active'),'hant');
          await page.locator('#next').tap();await ok();
          assert.equal(await page.locator('select').inputValue(),'9');
          await page.locator('#prev').tap();await ok();
          assert.equal(await page.locator('select').inputValue(),'8');
        }
      }
    }
    assert.deepEqual(errors,[]);console.log('PASS 17 triplets, 9 restored cards, hold, zoom and touch panning at desktop and mobile widths');
  }finally{await browser.close()}
})().catch(e=>{console.error(e.stack.slice(0,600));process.exitCode=1});
