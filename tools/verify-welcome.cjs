// A genuine first visit, without the returning-player fixture in harness.cjs.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
run(async({browser,open,errors,out,path,url})=>{
  const options={viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2};
  const file=process.argv[2],marker='6kinoko.web.welcome.v1',slot='6kinoko.web.save.v1';
  const direct=file?pathToFileURL(path.resolve(file)).href:url;
  const fresh=async restriction=>{
    const page=await browser.newPage({...options,offline:!!file});
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const dest=route.request().url();
      if(file?dest.startsWith('file:'):dest.startsWith(url))return route.continue();
      errors.push('unexpected network request '+dest.slice(0,160));return route.abort();
    });
    if(restriction)await page.addInitScript(keys=>{
      for(const key of keys)Object.defineProperty(window,key,{get(){throw Error('Blocked');}});
    },restriction);
    await page.goto(direct);
    return page;
  };
  const page=file?await fresh():await open(options,true);
  page.setDefaultTimeout(11000);
  const tap=id=>page.locator('#'+id).tap();
  const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
  const ready=p=>p.waitForFunction(()=>document.querySelector('#boot')?.hidden);
  const isVisible=(id,p=page)=>p.locator('#'+id).isVisible();
  const get=key=>page.evaluate(key=>localStorage.getItem(key),key);
  const intro=async p=>{await ready(p);assert.ok(await isVisible('welcome',p));};
  const back=()=>page.keyboard.press('Escape');
  await intro(page);
  assert.equal(await get(marker),null);
  const copy=await page.locator('#welcome').innerText();
  for(const required of ['黄昏边境','MIT','原作素材','50 颗星','香霖堂','SAVE','已保存','导出'])assert.ok(copy.includes(required));
  await back();assert.ok(await isVisible('welcome'));
  for(const [width,height] of [[390,844],[844,390],[320,568],[568,320],[667,375],[480,270],[1366,768],[390,844]]){
    await page.setViewportSize({width,height});
    await page.waitForFunction(w=>document.querySelector('#shell').offsetWidth===w,width);
    const shape=await page.evaluate(()=>{
      const el=s=>document.querySelector(s),root=el('#welcome'),body=el('.welcome-body'),button=el('#welcome-start');
      const b=button.getBoundingClientRect(),modal=root.getBoundingClientRect();
      return {height:modal.height,scroll:body.scrollHeight-body.clientHeight,
        overflow:body.scrollWidth-body.clientWidth,visible:modal.left>=0&&modal.right<=innerWidth&&
        modal.top>=0&&modal.bottom<=innerHeight+.5&&b.height>=40&&b.bottom<=modal.bottom};
    });
    console.log(width,height,Math.round(shape.height),shape.scroll);
    assert.ok(shape.visible);assert.equal(shape.overflow,0);
    assert.equal(shape.scroll,0);
    await shot('welcome-'+width);
  }
  await tap('welcome-about');
  assert.ok(await isVisible('credits'));assert.ok(!await isVisible('credits-resume'));
  await tap('show-licenses');
  await page.waitForFunction(()=>document.querySelector('#license-text').textContent.includes('MIT License'));
  const notices=await page.locator('#license-text').textContent();
  assert.ok(notices.includes('Copyright (c) 2026 Poker')&&notices.includes('GPT 6.3 Astra'));
  assert.ok(notices.includes('扑克 · UID 8528315')&&notices.includes('https://space.bilibili.com/8528315/'));
  assert.ok(notices.includes('SIL OPEN FONT LICENSE')&&notices.includes('libvorbis'));
  await shot('licenses');
  await back();assert.ok(await isVisible('credits'));
  await back();assert.ok(await isVisible('welcome'));
  await page.evaluate(()=>{for(const name of ['pagehide','pageshow'])dispatchEvent(new PageTransitionEvent(name,{persisted:true}));});
  assert.ok(await isVisible('welcome'));
  if(await page.evaluate(()=>!!window.inspectGame)){
    assert.deepEqual(await page.evaluate(()=>[inspectGame().ticks,inspectGame().frozen]),[0,true]);
  }
  assert.equal(await get(marker),null);
  await page.reload();await intro(page);
  await tap('welcome-start');
  assert.equal(await get(marker),'1');
  assert.equal(await get(slot),null);
  assert.ok(!await isVisible('layer'));
  if(await page.evaluate(()=>!!window.inspectGame))await page.waitForFunction(()=>inspectGame().ticks>1);
  await page.reload();await ready(page);
  assert.ok(!await isVisible('layer'));
  await tap('options');await tap('show-credits');await tap('show-licenses');
  await page.waitForFunction(()=>document.querySelector('#license-text').textContent.includes('MIT License'));
  await tap('credits-back');await tap('credits-back');assert.ok(await isVisible('prefs'));
  await tap('resume');await page.close();

  const blocked=await fresh(['localStorage']);
  await intro(blocked);
  assert.ok((await blocked.locator('#welcome-backup').innerText()).includes('限制'));
  await blocked.keyboard.press('Enter');
  assert.equal(await blocked.evaluate(k=>sessionStorage.getItem(k),marker),'1');
  await blocked.reload();await ready(blocked);
  assert.ok(!await isVisible('layer',blocked));await blocked.close();

  const noStore=await fresh(['localStorage','sessionStorage']);
  await intro(noStore);await noStore.keyboard.press('z');
  assert.ok(!await isVisible('layer',noStore));
  await noStore.reload();await intro(noStore);
  await noStore.close();
  console.log('PASS first visit, no early frames, notices, keyboard, storage fallback',file?'offline':'served');
}).catch(error=>{console.error(error);process.exitCode=1;});
