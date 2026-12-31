// Runs on a published ZIP or a disconnected offline HTML. Fixtures are tiny
// serialized test tables, never real player data or copied game resources.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
const z=require('node:zlib');
const {pathToFileURL}=require('node:url');
const id='6kinoko.web.save.v1',A='marisaA.dat',B='marisaB.dat',C='marisaC.dat';
const int=n=>{const b=Buffer.alloc(4);b.writeInt32LE(n);return b;};
const str=s=>Buffer.concat([int(s.length),Buffer.from(s)]);
function slot(name,n){
  const nil=int(0x01000001),string=int(0x08000010),integer=int(0x05000002),table=int(0x0a000020);
  const raw=Buffer.concat([
    string,string,str('filename'),str(name),
    table,string,str('result'),integer,string,str('savecount'),int(n),
    integer,string,str('clearCount'),int(n),nil,
    table,string,str('status'),integer,string,str('score'),int(n*12500),nil,nil]);
  const body=z.deflateSync(raw);
  return Buffer.concat([int(body.length),body]).toString('base64');
}
run(async({open,browser,out,path,errors})=>{
  const options={isMobile:true,hasTouch:true,deviceScaleFactor:2,viewport:{width:390,height:844}};
  const page=process.argv[2]?await browser.newPage({...options,offline:true}):await open(options);
  if(process.argv[2]){
    await run.returning(page);
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(process.argv[2])).href);
  }
  page.setDefaultTimeout(10000);
  const ready=()=>page.waitForFunction(()=>document.querySelector('#boot').hidden);
  const tap=selector=>page.locator(selector).tap();
  const shot=async name=>{
    await page.waitForTimeout(80);
    await page.screenshot({path:path.join(out,name+'.png')});
  };
  const stored=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),id);
  const past=()=>page.evaluate(()=>new SaveStore().timeline('marisaA.dat'));
  const openTime=async()=>{await tap('#options');await tap('#show-time');};
  const applied=async()=>{await Promise.all([page.waitForEvent('load'),tap('#accept')]);await ready();};
  const first=()=>page.locator('#versions button:enabled').first().tap();
  const wait=async n=>page.waitForFunction(n=>document.querySelectorAll('#versions .save-version').length===n,n);
  const commit=files=>page.evaluate(files=>{
    const s=new SaveStore();
    for(const [name,text] of Object.entries(files))s.commit(name,{readFile:()=>s.decode(text)});
  },files);
  await ready();
  await tap('#options');await shot('settings');await tap('#show-guide');
  assert.match(await page.locator('#guide-run').innerText(),/移动即奔跑/);
  for(const [width,height,name] of [[390,844,'guide'],[844,390,'guide-wide'],[480,270,'guide-small']]){
    await page.setViewportSize({width,height});
    await page.waitForFunction(w=>parseFloat(shell.style.width)===w,width);
    await shot(name);
    const extent=await page.locator('#guide-pages').evaluate(n=>[n.scrollWidth-n.clientWidth,n.scrollHeight-n.clientHeight]);
    assert.ok(extent.every(v=>v<=1),width+' guide overflow '+extent);
    await page.locator('.route-steps div:last-child').scrollIntoViewIfNeeded();
  }
  await page.setViewportSize(options.viewport);
  await page.keyboard.press('Escape');
  await page.uncheck('#autoRun');await page.uncheck('#slide');await tap('#show-guide');
  assert.match(await page.locator('#guide-run').innerText(),/按住黄键/);
  assert.match(await page.locator('#guide-slide').innerText(),/已关/);
  await tap('#handbook .resume');
  await openTime();assert.match(await page.locator('#versions').innerText(),/还没有存档/);
  await tap('#rewind .resume');

  const base={[B]:slot(B,2),[C]:slot(C,3),'keyconfig.dat':Buffer.from([255,...Array(67).fill(0)]).toString('base64')};
  await commit(base);
  await page.evaluate(()=>window.nativeClock=Date.now);
  const baseTime=Date.now()-14*270000;
  for(let i=1;i<=14;i++){
    await page.evaluate(t=>Date.now=()=>t,baseTime+i*270000);
    await commit({[A]:slot(A,i)});
  }
  await page.evaluate(()=>{Date.now=window.nativeClock;});
  await commit({[A]:slot(A,14)});
  assert.equal((await past()).length,11);
  assert.deepEqual((await past()).map(r=>r.text),Array.from({length:11},(_,i)=>slot(A,14-i)));
  assert.deepEqual(await stored(),{...base,[A]:slot(A,14)});
  await openTime();await wait(11);await shot('rewind');
  await tap('[data-rewind=B]');await wait(1);await tap('[data-rewind=A]');await wait(11);
  await first();await shot('confirm');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'cancel');
  await tap('#cancel');await wait(11);
  assert.deepEqual(await stored(),{...base,[A]:slot(A,14)});
  await first();await applied();
  assert.deepEqual(await stored(),{...base,[A]:slot(A,13)});
  assert.equal((await past())[0].source,'rewind');
  await openTime();await wait(11);await first();await applied();
  assert.deepEqual(await stored(),{...base,[A]:slot(A,14)});
  // Stale confirmation, local-only revision added by another tab.
  await openTime();await wait(11);await first();await commit({[A]:slot(A,15)});
  await tap('#accept');
  assert.match(await page.locator('#msg-body').innerText(),/变化/);
  assert.equal((await stored())[A],slot(A,15));
  await tap('#accept');await wait(11);await tap('#rewind .back');
  const upload=(name,buffer)=>page.locator('#upload').setInputFiles({name,mimeType:'application/octet-stream',buffer});
  await upload(A,Buffer.from(slot(A,20),'base64'));await page.waitForSelector('#dat-import');await applied();
  assert.deepEqual((await past()).slice(0,2).map(r=>r.text),[slot(A,20),slot(A,15)]);
  assert.equal((await past())[0].source,'dat');
  await tap('#options');
  await upload('snapshot.json',Buffer.from(JSON.stringify({format:id,files:{[A]:slot(A,21)}})));
  await page.waitForSelector('#accept');await applied();
  assert.deepEqual((await past()).slice(0,2).map(r=>r.text),[slot(A,21),slot(A,20)]);
  assert.equal((await past())[0].source,'json');
  assert.deepEqual(await stored(),{...base,[A]:slot(A,21)});
  await page.evaluate(()=>new SaveStore().restore({'marisaA.dat':new SaveStore().timeline('marisaA.dat')[3].text},'cloud'));
  assert.equal((await past())[0].source,'cloud');
  assert.equal((await past())[1].text,slot(A,21));
  const last=(await stored())[A];
  await page.evaluate(id=>{
    const data=JSON.parse(localStorage.getItem(id));
    data['marisaA.dat']='CORRUPT';
    localStorage.setItem(id,JSON.stringify(data));
  },id);
  await page.reload();await ready();await openTime();await wait(11);
  assert.match(await page.locator('#versions').innerText(),/存档损坏/);
  await first();await applied();
  assert.deepEqual(await stored(),{...base,[A]:last});
  const ok=await page.evaluate(()=>{
    const s=new SaveStore(),old=Storage.prototype.setItem;
    try{
      Storage.prototype.setItem=function(k,v){
        if(k.includes('.timeline.'))throw new DOMException('Full','QuotaExceededError');
        return old.call(this,k,v);
      };
      s.commit('/marisaA.dat',{readFile:()=>s.decode(s.timeline('marisaA.dat')[2].text)});
      return s.persistent&&s.files['marisaA.dat']===new SaveStore().files['marisaA.dat'];
    }finally{Storage.prototype.setItem=old;}
  });
  assert.ok(ok);
  console.log('PASS illustrated controls, 10 older versions, undo, cancellation, DAT/JSON/cloud snapshots, damaged slot repair, quota fallback');
}).catch(e=>{console.error(e);process.exitCode=1;});
