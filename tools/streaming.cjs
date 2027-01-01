// Unpack release/6kinoko-dev.zip under runtime-builds/ and set K6_BUILD.
// This uses the browser package and the actual VM / decoder, not a mock mixer.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const run=require('./harness.cjs');
const route=require('./level-one.json');
run(async({browser,url,path,fs,out})=>{
  const root=path.resolve(__dirname,'../runtime-builds',process.env.K6_BUILD||'dev');
  const files=fs.readdirSync(root);
  const loader=fs.readFileSync(path.join(root,files.find(n=>/^kinoko\..+\.js$/.test(n))),'utf8');
  const plan=JSON.parse(loader.split('\n)(Kinoko,').at(-1).trim().slice(0,-2));
  const original=fs.readFileSync(process.env.K6_BUNDLE||path.resolve(__dirname,'../assets/6kinoko.bin'));
  const sha=buf=>crypto.createHash('sha256').update(buf).digest('hex');
  const errors=[],requests=[],waits=new Map();
  let offline=false;
  const page=await browser.newPage({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  page.on('pageerror',e=>errors.push(String(e)));
  await run.returning(page);
  await require('./touch-clock.cjs')(page);
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,'connection',{value:{saveData:true}});
    window.bars=[];
    const observer=new MutationObserver(()=>{
      const label=document.getElementById('loading');
      if(label && !document.getElementById('boot').hidden)bars.push(label.textContent);
    });
    observer.observe(document,{subtree:true,childList:true});
  });
  const count=name=>requests.filter(item=>item===name).length;
  const bad=[plan.parts[0],plan.parts[1],plan.parts[2],plan.wasm].map(p=>p.url);
  await page.route('**/*',async r=>{
    const request=r.request().url();
    if(!request.startsWith(url))return r.abort();
    const name=request.slice(url.length);
    requests.push(name);
    const kind=bad.indexOf(name);
    if(kind>=0 && count(name)===1){
      if(kind===0)return r.fulfill({status:503,body:'try again'});
      const body=fs.readFileSync(path.join(root,name));
      if(kind===1)return r.fulfill({body:body.subarray(0,body.length-1)});
      body[body.length>>1]^=16;
      return r.fulfill({body});
    }
    if(name.startsWith('music.')){
      if(offline)return r.fulfill({status:503,body:'offline'});
      if(waits.has(name))await waits.get(name);
    }
    return r.continue();
  });
  const song=name=>'data/bgm/'+name+'.ogg';
  const part=name=>plan.tracks[song(name)].url;
  const hold=name=>{
    const key=part(name);
    let unlock;
    waits.set(key,new Promise(resolve=>{unlock=resolve;}));
    return ()=>{waits.delete(key);unlock();};
  };
  await page.goto(url);
  await page.waitForFunction(()=>window.inspectGame&&window.drawOnce);
  const bars=await page.evaluate(()=>bars);
  assert.ok(bars.some(s=>s.includes('重试')));
  const values=bars.filter(s=>s.endsWith('%')).map(s=>Number(s.match(/(\d+)%/)[1]));
  assert.deepEqual(values,[...values].sort((a,b)=>a-b));
  for(const f of [...plan.parts,plan.wasm])assert.equal(count(f.url),bad.includes(f.url)?2:1,f.url);
  assert.ok(!requests.some(n=>n.startsWith('music.')));
  await page.mouse.click(417,178);
  await page.evaluate(()=>{
    const {mod,audio}=inspectGame();
    window.sq=code=>{
      const p=mod._k6_scratch();
      mod.HEAPU8.set(new TextEncoder().encode(code+';return "OK";\0'),p);
      const result=mod.UTF8ToString(mod._k6_inspect());
      if(result!=='OK')throw Error(code+' '+result);
    };
    window.trackLog=[];
    window.songs=()=>[...audio.voices].filter(([id,v])=>v.stream&&v.active)
      .map(([id,v])=>({id,volume:v.volume,bytes:v.queue[0]?.bytes}));
    const check=mod.musicReady;
    mod.musicReady=name=>{
      if(trackLog.at(-1)!==name)trackLog.push(name);
      return check(name);
    };
  });
  const step=n=>page.evaluate(n=>{for(let i=0;i<n;i++)tick();return songs();},n);
  const sq=s=>page.evaluate(code=>sq(code),s);
  const play=async(name,delay=0)=>sq('PlayBgm("'+song(name)+'",'+delay+',0,true)');
  const wait=async(name,n=1)=>{
    for(let i=0;i<200&&count(part(name))<n;i++)await page.waitForTimeout(35);
    assert.equal(count(part(name)),n,name+' requests');
  };
  const installed=async name=>page.waitForFunction(name=>inspectGame().mod.musicReady(name),song(name));
  const enter=await page.evaluate(s=>playRoute(s),route.enter);
  assert.equal(enter[0],'w1-c01a.act');
  const log=await page.evaluate(()=>trackLog);
  console.log('opening music',log,'active',await step(1));
  assert.ok(!requests.some(n=>n.startsWith('music.')),'unexpected music needed to enter first level');
  assert.ok((await step(1)).length);
  await sq('StopBgm()');
  // StopBgm only stops the foreground track. Let any outgoing world-map
  // voice finish the engine's one-second crossfade before isolating BGM.
  assert.deepEqual(await step(70),[]);
  console.log('PASS independent retry for HTTP, truncation, same-size corruption and damaged Wasm');
  // A jump straight to a late world must not stall gameplay. Its slow music
  // must not displace a newer choice when responses arrive in reverse order.
  const old=hold('wd9');
  await play('wd9');
  await wait('wd9');
  const before=await page.evaluate(()=>inspectGame().ticks);
  assert.equal((await step(90)).length,0);
  assert.ok((await page.evaluate(()=>inspectGame().ticks))>=before+90);
  await play('st8');
  await wait('st8');await installed('st8');
  const current=await step(2);
  assert.equal(current.length,1);
  assert.ok(current[0].bytes>0);
  old();
  await page.waitForTimeout(120);
  assert.equal((await step(8))[0].id,current[0].id);
  await sq('StopBgm()');await step(1);
  const stop=hold('st7');
  await play('st7');await wait('st7');await sq('StopBgm()');stop();
  await page.waitForTimeout(90);
  assert.deepEqual(await step(10),[]);
  console.log('PASS live input during download, switch and stop before completion');
  // Freeze through the real settings panel. In the first level the boot
  // script overrides the native PauseBgm, so calling it is not a UI pause.
  const paused=hold('st6');
  await play('st6');await wait('st6');await sq('FadeBgm(96,25)');
  await page.tap('#options');
  const frozen=await page.evaluate(()=>inspectGame().ticks);
  paused();await installed('st6');
  assert.deepEqual(await page.evaluate(()=>[inspectGame().ticks,inspectGame().audio.paused,songs()]),[frozen,true,[]]);
  await page.tap('#resume');
  const faded=await step(12);
  assert.equal(faded.length,1);
  assert.ok(faded[0].volume<0.3);
  await sq('StopBgm()');await step(1);
  await play('boss3',320);await installed('boss3');
  assert.deepEqual(await step(8),[]);
  assert.equal((await step(16)).length,1);
  await sq('StopBgm()');await step(1);
  const quiet=hold('st5');
  await play('st5');await wait('st5');await sq('FadeBgm(96,0)');
  assert.deepEqual(await step(14),[]);
  quiet();await installed('st5');
  assert.equal((await step(1))[0].volume,0,'late song must start at the faded volume');
  await sq('StopBgm()');await step(1);
  console.log('PASS pause, scheduled start and both immediate and delayed fade commands');
  // Exercise the actual late-stage script, including its music choice.
  offline=true;
  await sq('InitStage("w8-c01a.act")');
  await step(183);
  assert.deepEqual(await page.evaluate(()=>[readGame('stageName'),readGame('stageBgm'),inspectGame().mod._k6_playing()]),
    ['w8-c01a.act',song('wd8'),1]);
  await wait('wd8',3);
  const remaining=await page.evaluate(()=>Number(readGame('time')));
  assert.deepEqual(await step(30),[]);
  assert.ok(await page.evaluate(()=>Number(readGame('time')))<remaining);
  await page.waitForTimeout(240);assert.equal(count(part('wd8')),3);
  offline=false;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await installed('wd8');assert.equal(count(part('wd8')),4);
  assert.equal((await step(2)).length,1);
  await sq('StopBgm()');await step(1);
  console.log('PASS world 8 offline play, backoff and reconnect');
  // Two very slow responses must not block a third, newer selection.
  const stale=hold('st4'),slow=hold('wd4');
  await play('st4');await wait('st4');
  await play('wd4');await wait('wd4');
  await play('st3');await wait('st3');await installed('st3');
  const next=await step(2);
  assert.equal(next.length,1);
  stale();slow();
  await page.waitForTimeout(140);
  assert.equal((await step(10))[0].id,next[0].id);
  await sq('StopBgm()');await step(1);
  console.log('PASS priority on a third rapid song change');
  // Verify real Vorbis buffers for every deferred track, even after the
  // cache has been thrashed. No second download on a subsequent playback.
  const early='op title wd1 st1 switch gameover dead clwd clst 8head'.split(' ').map(song);
  for(const name of [...Object.keys(plan.tracks),...early]){
    await sq('PlayBgm("'+name+'",0,0,true)');
    await page.waitForFunction(name=>inspectGame().mod.musicReady(name),name);
    const playing=await step(2);
    assert.equal(playing.length,1,name);
    assert.ok(playing[0].bytes>0,name);
    await sq('StopBgm()');await step(1);
  }
  for(const [key,file] of Object.entries(plan.tracks))
    assert.equal(count(file.url),key===song('wd8')?4:key===song('st4')?2:1,key);
  const digest=await page.evaluate(async()=>{
    const file=inspectGame().mod.FS.readFile('/6kinoko.bin');
    const hash=await crypto.subtle.digest('SHA-256',file);
    return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
  });
  assert.equal(digest,sha(original));
  assert.deepEqual(errors,[]);
  console.log('PASS 32 songs, exactly reconstructed',original.length,'bytes',digest.slice(0,16));
  fs.writeFileSync(path.join(out,'network.json'),JSON.stringify({requests,bars,log,digest},null,2));
}).catch(e=>{console.error(e);process.exitCode=1;});
