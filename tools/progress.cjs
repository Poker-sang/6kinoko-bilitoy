// Browser end-to-end. Only advance the clock and send pointer events.
// The debug interface reads state for assertions, it never writes progress.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
const sequence=require('./level-one.json');
run(async({open,fs,path,out,browser})=>{
  const page=await open({viewport:{width:844,height:390},isMobile:true,hasTouch:true,acceptDownloads:true});
  page.setDefaultTimeout(15000);
  await require('./touch-clock.cjs')(page);
  const wait=()=>page.waitForFunction(()=>window.inspectGame && window.drawOnce);
  const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
  const route=s=>page.evaluate(s=>playRoute(s),s);
  const read=expr=>page.evaluate(expr=>readGame(expr),expr);
  const slot=()=>page.evaluate(()=>{
    const {store,mod}=inspectGame();
    return [store.files['marisaA.dat'],store.encode(mod.FS.readFile('/marisaA.dat')),JSON.parse(localStorage.getItem(store.id))['marisaA.dat']];
  });
  await page.reload();await wait();
  if(process.env.K6_DPAD){
    await page.locator('#options').tap();await page.selectOption('#padStyle','cross');
    await page.locator('#resume').tap();await wait();
    await page.locator('#stick.modeled .rocker').waitFor();
  }
  const launch=await route(sequence.enter);
  assert.equal(launch[0],'w1-c01a.act');
  const play=sequence.play;
  const cuts=play.split(' ');
  const interrupt=async()=>{
    // End synthetic pointers without advancing the clock. A real thumb
    // leaving the page cannot be relied on to send pointerup.
    await route('0');
    const state=await page.evaluate(()=>{
      const {ticks,store}=inspectGame();
      const before=[ticks,JSON.stringify(store.files)];
      window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
      window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
      return before;
    });
    await page.locator('#continue-play').tap();await wait();
    assert.deepEqual(await page.evaluate(()=>[inspectGame().ticks,JSON.stringify(inspectGame().store.files)]),state);
  };
  for(let attempt=1;attempt<=6;attempt++){
    if(attempt>1)await route('3:16 196');
    if(attempt===1) {
      await route(cuts.slice(0,9).join(' '));await shot('dash');
      if(process.env.K6_RESTORE)await interrupt();
      await route(cuts.slice(9).join(' '));await shot('goal');
      await route('380');await shot('clear');
      await route('520');await shot('world');
    } else await route(play+' 900');
    const stats=await route('1');
    console.log('finish',attempt,stats.join(' '));
    assert.equal(stats[0],'c01a');assert.equal(stats[1],'5');assert.equal(stats[3],''+attempt*9);
    assert.equal(await read('currentSavedata["w1-c01a"].clear'),'1');
  }
  assert.equal(await read('currentSavedata.result.savecount'),'0');
  await route('29:8 40 3:16 200');await shot('shop');
  assert.equal(await read('stageName'),'w1-s01a.act');
  await route('41:34 28:32 20:48 80:32');await shot('saved');
  assert.equal(await read('currentSavedata.result.savecount'),'1');
  assert.equal(await read('star'),'4');
  const [original,fsBytes,local]=await slot();
  if(process.env.K6_RESTORE) {
    await interrupt();
    assert.deepEqual(await slot(),[original,fsBytes,local]);
  }
  assert.ok(original);assert.equal(original,fsBytes);assert.equal(original,local);
  console.log('SAVED',Buffer.from(original,'base64').length,'bytes');
  const tap=id=>page.locator('#'+id).tap();
  await tap('options');
  const [download]=await Promise.all([page.waitForEvent('download'),tap('backup')]);
  const data=fs.readFileSync(await download.path());
  const backup=JSON.parse(data);
  assert.deepEqual(backup.files,{'marisaA.dat':original});
  await page.locator('#menuLanguage').selectOption('ja');
  assert.deepEqual(await slot(),[original,original,original]);
  await page.reload();await wait();
  assert.deepEqual(await slot(),[original,original,original]);
  await route('180 2:16 150');await shot('slot-ja');
  await tap('options');assert.equal(await page.locator('#menuLanguage').inputValue(),'ja');
  await page.locator('#menuLanguage').selectOption('zh');
  await tap('resume');await route('3');await shot('slot');
  assert.deepEqual(await slot(),[original,original,original]);
  const loaded=await route('3:16 190');
  console.log('LOADED',loaded);
  assert.equal(loaded[3],'4');
  assert.equal(await read('currentSavedata["w1-c01a"].clear'),'1');
  assert.equal(await read('currentSavedata.result.savecount'),'1');
  await shot('restored-world');
  // Use an empty isolated storage area to test cancel and restore.
  await page.evaluate(()=>localStorage.removeItem(inspectGame().store.id));
  await page.reload();await wait();
  await tap('options');
  const upload=buffer=>page.locator('#upload').setInputFiles({name:'test.json',mimeType:'application/json',buffer});
  await upload(Buffer.from('{"format":"6kinoko.web.save.v1","files":{"marisaA.dat":"XXXX"}}'));
  await page.waitForFunction(()=>document.querySelector('#note').textContent.includes('无法读取'));
  await upload(data);await tap('cancel');
  assert.equal(await page.evaluate(()=>localStorage.getItem(inspectGame().store.id)),null);
  await upload(data);await page.locator('#accept').waitFor();
  await Promise.all([page.waitForEvent('load'),tap('accept')]);await wait();
  assert.deepEqual(await slot(),[original,original,original]);
  await route('180 2:16 150 3:16 190');
  assert.equal(await read('currentSavedata.result.savecount'),'1');
  assert.equal(await read('currentSavedata["w1-c01a"].clear'),'1');
  // Restricted storage still allows playing, with an explicit warning.
  await page.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw Error('Unavailable');}}));
  await page.reload();await wait();
  assert.equal(await page.evaluate(()=>inspectGame().store.persistent),false);
  assert.equal((await route(sequence.enter))[0],'w1-c01a.act');
  console.log('PASS six clears, native shop, refresh, reload, backup, reject bad JSON, cancel, restore and restricted storage',browser.version());
}).catch(e=>{console.error(e);process.exitCode=1;});
