// Production-only checks, using a temporary profile and a loopback origin.
const test=require('./harness.cjs');
const assert=require('node:assert/strict');
test(async({browser,url,fs,path,out})=>{
  const root=path.resolve(__dirname,'../runtime-builds',process.env.K6_BUILD||'web');
  const files=fs.readdirSync(root);
  const boot=files.filter(n=>n.startsWith('boot')&&n.endsWith('.data')).sort();
  const music=files.filter(n=>n.startsWith('music.')&&n.endsWith('.data'));
  assert.equal(music.length,22);
  assert.ok(boot.length>=3);
  for(const manual of [true,false]){
    const viewport=manual?{width:320,height:568}:{width:844,height:390};
    const page=await browser.newPage({viewport,isMobile:true,hasTouch:true,locale:'zh-CN'});
    const requests=[],errors=[];
    const count=name=>requests.filter(n=>n===name).length;
    page.on('pageerror',e=>errors.push(String(e)));
    await page.addInitScript(saver=>{
      Object.defineProperty(navigator,'connection',{value:{saveData:saver,effectiveType:'4g'}});
      // Chromium 109 on Xiaomi Browser rejects synchronous instantiation
      // of large modules on the UI thread, including precompiled modules.
      WebAssembly.Instance=new Proxy(WebAssembly.Instance,{
        construct(){throw new RangeError('Synchronous Wasm disabled');}
      });
    },!manual);
    let allow=false;
    const block=new Set(manual?boot.slice(-1):boot.slice(0,2));
    await page.route('**/*',r=>{
      const dest=r.request().url();
      if(!dest.startsWith(url))return r.abort();
      const n=dest.slice(url.length);
      requests.push(n);
      if(!allow&&block.has(n))return r.fulfill({status:503,body:'offline'});
      return r.continue();
    });
    await page.goto(url);
    await page.waitForFunction(()=>!document.getElementById('message').hidden);
    assert.equal(await page.innerText('#msg-title'),'下载中断');
    assert.equal(await page.innerText('#accept'),'继续下载');
    assert.ok(await page.isVisible('#boot'));
    assert.ok(!requests.some(n=>music.includes(n)));
    assert.ok(await page.evaluate(()=>parseFloat(document.getElementById('progress').style.width)>0));
    assert.ok([...block].some(n=>count(n)===3));
    const retries=new Map([...block].map(n=>[n,count(n)]));
    await page.screenshot({path:path.join(out,manual?'retry-phone.png':'retry-wide.png')});
    const key=await page.locator('#accept').boundingBox();
    assert.ok(key.height>=36&&key.y>=0&&key.y+key.height<=viewport.height);
    await page.waitForTimeout(220);
    for(const n of block)assert.equal(count(n),retries.get(n));
    allow=true;
    if(manual)await page.tap('#accept');
    else await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await page.waitForFunction(()=>document.getElementById('boot').hidden);
    assert.ok(await page.isVisible('#welcome'));
    assert.equal(await page.isVisible('#message'),false);
    assert.equal(requests.filter(n=>n==='').length,1);
    for(const n of [...boot,...files.filter(n=>n.endsWith('.wasm'))])
      assert.equal(count(n),1+(retries.get(n)||0),n);
    assert.equal(await page.evaluate(()=>typeof window.inspectGame),'undefined');
    assert.ok(!requests.some(n=>music.includes(n)));
    assert.equal(await page.evaluate(()=>document.getElementById('progress').style.width),'100%');
    if(manual){
      await page.waitForFunction(n=>performance.getEntriesByType('resource').filter(e=>e.name.includes('/music.')).length===n,music.length);
      for(const name of music)assert.equal(count(name),1,name);
    }else{
      await page.waitForTimeout(2150);
      assert.ok(!requests.some(n=>music.includes(n)));
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',manual?'manual retry + idle prefetch':'online resume + data saver',boot.length,'startup parts, no reload or duplicate successful downloads');
    await page.close();
  }
  // The Emscripten hook receives only a success callback. A failed
  // asynchronous link must still leave the loading screen with a retry.
  const denied=await browser.newPage();
  await denied.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
  await denied.addInitScript(()=>{
    WebAssembly.instantiate=async()=>{throw Error('Async link failed');};
  });
  await denied.goto(url);
  await denied.waitForFunction(()=>!document.getElementById('message').hidden,null,{timeout:10000});
  assert.match(await denied.innerText('#msg-body'),/Async link failed/);
  assert.equal(await denied.innerText('#accept'),'重新载入');
  await denied.close();
  console.log('PASS asynchronous Wasm boot and explicit link error recovery');
}).catch(error=>{console.error(error);process.exitCode=1;});
