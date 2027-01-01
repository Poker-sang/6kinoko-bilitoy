// Only local files and loopback. Inspect external destinations without opening them.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
run(async({browser,open,errors,out,path})=>{
  const options={viewport:{width:844,height:390},isMobile:true,hasTouch:true,deviceScaleFactor:2};
  const file=process.argv[2],requests=[];
  let page;
  if(file){
    page=await browser.newPage({...options,offline:true});
    await run.returning(page);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(/^https?:/i.test(r.url()))requests.push(r.url());});
    await page.goto(pathToFileURL(path.resolve(file)).href);
  }else page=await open(options);
  page.setDefaultTimeout(12000);
  await page.waitForFunction(()=>document.querySelector('#boot').hidden);
  const check=async(selector)=>assert.equal(await page.locator(selector).isVisible(),true,selector);
  const tap=id=>page.locator('#'+id).tap();
  const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
  const esc=()=>page.keyboard.press('Escape');
  const count=()=>page.evaluate(()=>window.inspectGame?.().ticks);
  await page.waitForTimeout(880);
  await tap('options');
  await shot('settings');
  await page.locator('#scroll').evaluate(el=>{el.scrollTop=el.scrollHeight});
  const offset=await page.locator('#scroll').evaluate(el=>el.scrollTop);
  const ticks=await count();
  await tap('show-credits');
  await check('#credits');
  await page.locator('.credit-banner img').evaluate(el=>el.decode());
  assert.equal(await page.locator('.credit-banner img').evaluate(el=>el.naturalWidth),252);
  const links=await page.locator('#credits a').evaluateAll(list=>list.map(el=>[el.href,el.target,el.rel]));
  const profile='https://github.com/Poker-sang';
  const author='https://space.bilibili.com/8528315/';
  const toy=await page.locator('#shell[data-toy]').count()===1;
  assert.deepEqual(links.map(l=>l[0]),toy?[author]:['https://tasofro.net/6kinoko/index.html',author,
    ...['bilitoy','modern','rebuild','tas'].map(s=>profile+'/6kinoko-'+s)]);
  assert.ok(links.every(l=>l[1]==='_blank'&&l[2]==='noopener noreferrer'));
  assert.equal(await page.locator('#credits .copy-url').count(),links.length);
  for(const word of ['扑克','UID 8528315','黄昏边境','6kinoko-modern','6kinoko-rebuild','6kinoko-tas','© 2010 黄昏フロンティア','上海アリス幻樂団','GPT 6.3 Astra','モタ','ziki_7']){
    assert.ok((await page.locator('#credits').innerText()).includes(word),word);
  }
  const dimensions=[[844,390],[390,844],[320,568],[555,375],[568,320],[667,375],[740,360],
                    [360,740],[768,1024],[480,270],[1366,768],[844,390]];
  for(const [width,height] of dimensions){
    await page.setViewportSize({width,height});
    await page.waitForFunction(w=>document.querySelector('#shell').offsetWidth===w,width);
    const shape=await page.evaluate(()=>{
      const el=s=>document.querySelector(s),c=el('#credits'),scroll=el('#credit-scroll');
      scroll.scrollTop=0;
      const rect=c.getBoundingClientRect();
      const overflow=[...c.querySelectorAll('a,button,.credit-link,.toy-attribution,.web-staff,.original')].filter(node=>node.scrollWidth>node.clientWidth+1).map(node=>node.className||node.id||node.innerText);
      return {over:scroll.scrollHeight-scroll.clientHeight,overflow,width:scroll.scrollWidth-scroll.clientWidth,
        safe:rect.left>=0&&rect.right<=innerWidth+.5&&rect.top>=0&&rect.bottom<=innerHeight+.5,
        screen:[el('#screen').width,el('#screen').height]};
    });
    console.log(width,height,'scroll',shape.over);
    assert.deepEqual(shape.overflow,[]);assert.equal(shape.width,0);assert.ok(shape.safe);
    assert.deepEqual(shape.screen,[640,480]);
    if(width>=555&&height>=375)assert.equal(shape.over,0,'credits should fit the screen');
    if(width>=555)assert.equal(await page.locator('#credits .credit-link a span').evaluateAll(els=>els.every(el=>el.getBoundingClientRect().height<26)),true,'project name wrapping');
    await shot('credits-'+width);
  }
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(()=>document.activeElement===document.querySelector('#show-licenses')),true);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'credits-back');
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async url=>{window.copiedUrl=url;}}});
  });
  await page.locator('#credits .web-staff .author button').tap();
  assert.equal(await page.evaluate(()=>window.copiedUrl),author);
  assert.equal(await page.locator('#credit-status').innerText(),'已复制链接');
  await tap('credit-clear');
  await page.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:undefined});});
  await page.locator('#credits .web-staff .author button').tap();
  await check('#credit-url');
  assert.equal(await page.inputValue('#credit-url'),author);
  assert.equal(await page.locator('#credit-url').evaluate(e=>e.selectionEnd-e.selectionStart),author.length);
  await shot('manual-copy');
  await esc();
  await check('#credits');
  await page.evaluate(()=>{
    for(const event of ['pagehide','pageshow'])dispatchEvent(new PageTransitionEvent(event,{persisted:true}));
  });
  await check('#credits');
  assert.ok(!await page.locator('#intermission').isVisible());
  await esc();await check('#prefs');
  assert.equal(await page.locator('#scroll').evaluate(el=>el.scrollTop),offset);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'show-credits');
  await tap('show-credits');await tap('credits-back');
  await check('#prefs');
  assert.equal(await count(),ticks);
  await esc();
  await tap('rotate');
  await tap('options');await tap('show-credits');
  await check('#credits');await shot('rotated');await tap('credits-resume');
  assert.ok(!await page.locator('#layer').isVisible());
  if(ticks!==undefined)await page.waitForFunction(t=>inspectGame().ticks>t,ticks);
  assert.deepEqual(requests,[]);
  console.log('credits OK',browser.version(),file?'offline':'served');
}).catch(e=>{console.error(e);process.exitCode=1;});
