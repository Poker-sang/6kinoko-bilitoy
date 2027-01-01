// Cold navigation to the first interactive screen over a local test origin.
// K6_BUILD points at an unpacked release. The server uses no HTTP compression.
const test=require('./harness.cjs');
const assert=require('node:assert/strict');
test(async({browser,url,fs,path,out})=>{
  const mbps=Number(process.env.K6_MBPS||10);
  const latency=Number(process.env.K6_RTT||60);
  const samples=[];
  for(let run=0;run<Number(process.env.K6_RUNS||1);run++){
    const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    await page.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
    const client=await page.context().newCDPSession(page);
    await client.send('Network.enable');
    await client.send('Network.setCacheDisabled',{cacheDisabled:true});
    await client.send('Network.emulateNetworkConditions',{offline:false,latency,
      downloadThroughput:mbps*1e6/8,uploadThroughput:mbps*1e6/8});
    await page.addInitScript(()=>{
      const watch=new MutationObserver(()=>{
        if(!document.getElementById('boot')?.hidden)return;
        watch.disconnect();
        requestAnimationFrame(()=>{window.firstMenu=performance.now();});
      });
      watch.observe(document,{subtree:true,attributes:true,attributeFilter:['hidden']});
    });
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
    await page.waitForFunction(()=>window.firstMenu||!document.querySelector('#message').hidden,null,{timeout:150000});
    assert.equal(await page.isVisible('#message'),false,await page.innerText('#msg-body'));
    assert.ok(await page.isVisible('#welcome'));
    const data=await page.evaluate(()=>{
      const all=performance.getEntriesByType('resource').filter(r=>r.startTime<=window.firstMenu);
      const size=list=>list.reduce((n,r)=>n+r.decodedBodySize,0);
      const data=all.filter(r=>r.name.endsWith('.data'));
      return {ms:Math.round(window.firstMenu),requests:all.length,bytes:size(all),data:size(data),
        music:data.filter(r=>r.name.includes('/music.')).length,
        wasm:size(all.filter(r=>r.name.endsWith('.wasm'))),progress:document.getElementById('progress').style.width};
    });
    assert.equal(data.music,0);
    assert.ok(data.data>1e6&&data.wasm>1e6);
    assert.equal(data.progress,'100%');
    assert.deepEqual(errors,[]);
    await page.close();
    samples.push(data);
    console.log('cold start',mbps,'Mbps',latency,'ms',JSON.stringify(data));
  }
  fs.writeFileSync(path.join(out,'startup.json'),JSON.stringify({version:browser.version(),mbps,latency,samples},null,2));
}).catch(e=>{console.error(e);process.exitCode=1;});
