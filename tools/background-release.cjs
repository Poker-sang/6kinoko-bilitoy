// Production check. Only browser UI and WebGL's loss-test extension.
// Pass the single-file HTML as the first argument for a fully offline test.
process.env.K6_BUILD ||= 'web';
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
run(async({browser,open,errors,path,out})=>{
  const options={viewport:{width:844,height:390},isMobile:true,hasTouch:true};
  let page;
  if(process.argv[2]){
    page=await browser.newPage({...options,offline:true});
    await run.returning(page);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('Network request from offline file');});
    await page.goto(pathToFileURL(path.resolve(process.argv[2])).href);
  }else page=await open(options);
  page.setDefaultTimeout(15000);
  page.on('requestfailed',r=>console.warn('Request failed',r.url().slice(0,140),r.failure()?.errorText));
  const tap=key=>page.locator('#'+key).tap();
  const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
  const center=()=>page.evaluate(()=>document.querySelector('#screen').getBoundingClientRect().toJSON());
  const event=kind=>page.evaluate(kind=>window.dispatchEvent(new PageTransitionEvent(kind,{persisted:true})),kind);
  await page.waitForFunction(()=>document.querySelector('#boot').hidden);
  assert.equal(await page.evaluate(()=>typeof window.inspectGame),'undefined');
  await tap('options');await page.selectOption('#padStyle','cross');await tap('resume');
  await page.locator('#stick.modeled .rocker').waitFor();
  await page.waitForTimeout(380);
  await page.evaluate(()=>{
    window.originDocument=document;
    const canvas=document.querySelector('#screen');
    window.ext=canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
    window.lose=()=>new Promise(resolve=>{
      canvas.addEventListener('webglcontextlost',()=>resolve(true),{once:true});ext.loseContext();
    });
    window.recover=()=>new Promise(resolve=>{
      canvas.addEventListener('webglcontextrestored',()=>resolve(true),{once:true});ext.restoreContext();
    });
  });
  await event('pagehide');await page.evaluate(()=>lose());
  await page.waitForTimeout(160);await page.evaluate(()=>recover());
  if(!process.argv[2])await page.context().setOffline(true);
  await event('pageshow');
  await page.locator('#continue-play').waitFor();
  await page.locator('#stick.modeled .rocker').waitFor();
  for(const [width,height] of [[844,390],[667,375],[568,320],[320,480],[390,844],[1024,768],[768,1024],[360,640],[1366,768]]){
    await page.setViewportSize({width,height});await page.waitForTimeout(85);
    const b=await page.locator('#continue-play').boundingBox(),s=await center();
    assert.ok(b.x>=0&&b.y>=0&&b.x+b.width<=width+.5&&b.y+b.height<=height+.5);
    assert.ok(b.x>=s.right-.5||b.y>=s.bottom-.5,'covering playfield '+width);
    assert.ok(Math.abs(s.width/s.height-4/3)<.001);
    if(width===844||width===390)await shot('returned-'+width);
  }
  await tap('continue-play');
  await page.waitForTimeout(180);
  assert.ok(!await page.locator('#intermission').isVisible());
  await page.evaluate(()=>lose());
  await page.locator('#hold-title').waitFor();
  if(process.env.K6_DELAY){
    await page.locator('#hold-reload').waitFor({timeout:18000});
    await tap('hold-reload');assert.match(await page.locator('#hold-detail').innerText(),/未存档/);
    await tap('continue-play');assert.ok(!await page.locator('#hold-detail').evaluate(e=>e.textContent.includes('丢失')));
    await tap('continue-play');
  }else await page.waitForTimeout(220);
  await page.evaluate(()=>recover());
  await page.locator('#continue-play').waitFor();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(245);
  assert.ok(await page.evaluate(()=>window.originDocument===document));
  assert.equal(await page.locator('#message').isVisible(),false);
  assert.equal(await page.locator('#intermission').isVisible(),false);
  await tap('options');await event('pagehide');await event('pageshow');
  assert.ok(await page.locator('#prefs').isVisible());
  await tap('resume');
  console.log('PASS production offline recovery, 9 layouts, no reload, keyboard, touch, settings',browser.version());
}).catch(e=>{console.error(e);process.exitCode=1});
