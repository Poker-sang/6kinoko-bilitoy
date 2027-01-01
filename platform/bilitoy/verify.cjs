// Use a private browser context and route every HTTPS request to local files
// or an in-memory SDK double. Never submit a score or touch a real Toy account.
// K6_BUILD names an unpacked optional ZIP relative to runtime-builds/.
const assert=require('node:assert/strict');
const path=require('node:path'),fs=require('node:fs'),z=require('node:zlib');
const run=require('../../tools/harness.cjs');
const root=path.resolve(__dirname,'../../runtime-builds',process.env.K6_BUILD||'toy');
const fakeOrigin='https://www.bilibilitoy.com/toy/local-test/';
const sdkUrl='https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js';
const mime={html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css',
            svg:'image/svg+xml',png:'image/png',webp:'image/webp',wasm:'application/wasm',data:'application/octet-stream'};
const storeId='6kinoko.web.save.v1';
const input=process.argv[2];
const int=n=>{const out=Buffer.alloc(4);out.writeInt32LE(n);return out;};
const str=s=>Buffer.concat([int(s.length),Buffer.from(s,'ascii')]);
function slot(name,score,saveCount=1){
  const nil=int(0x01000001),string=int(0x08000010),integer=int(0x05000002),table=int(0x0a000020);
  const raw=Buffer.concat([
    string,string,str('filename'),str(name),
    table,string,str('result'),integer,string,str('savecount'),int(saveCount),
    integer,string,str('clearCount'),int(Math.max(1,Math.floor(score/10000))),nil,
    table,string,str('status'),integer,string,str('score'),int(score),nil,
    // Enough nonrepeating bytes to require several storage values.
    string,string,str('test'),int(1800),Buffer.from(Array.from({length:1800},(_,i)=>(i*73+(i*i>>5))%255+1)),
    nil]);
  const body=z.deflateSync(raw);
  return Buffer.concat([int(body.length),body]).toString('base64');
}
const a=input?fs.readFileSync(input).toString('base64'):slot('marisaA.dat',20400);
const b=slot('marisaB.dat',1200),c=slot('marisaC.dat',3050);
const initial={'marisaA.dat':a,'marisaB.dat':b};
const stub=`window.toy={
  isSupport:async method=>method!==window.unsupported,
  async getContainerState(){return {safeArea:{top:54,bottom:76,left:0,right:0}};},
  onContainerChange(fn){window.pushInsets=fn;return ()=>{window.pushInsets=null;};},
  async getCloudStorage(keys){
    calls.push(['get',keys]);
    if(window.slow)await new Promise(resolve=>window.finishRead=resolve);
    if(window.guest)throw {type:'not_logged_in'};
    if(window.rejectRead)throw {type:'user_denied'};
    return {...window.cloud};
  },
  async setCloudStorage(values){
    if(window.failWrite)throw {type:'network_error'};
    if(window.limitWrite){window.limitWrite=false;throw {code:307044};}
    calls.push(['set',values]);Object.assign(window.cloud,values);
  },
  async submitScore(data){calls.push(['submit',data]);return {score:data.score};},
  async getRankList(query){
    calls.push(['list',query]);if(window.limit)throw {code:307044,type:'http_error'};
    return [{rank:1,score:30000,nickname:'橙色蘑菇'},{rank:2,score:20400,nickname:'<b>Player</b>'}];
  },
  async getMyRank(query){
    calls.push(['mine',query]);if(window.guest)throw {type:'not_logged_in'};
    return {ranked:true,score:20400,rank:2};
  }
};`;
run(async({browser,out,errors})=>{
  const requests=[];
  const page=await browser.newPage({isMobile:true,hasTouch:true,deviceScaleFactor:2,
    viewport:{width:390,height:844},locale:'zh-CN',serviceWorkers:'block'});
  page.setDefaultTimeout(11000);
  let sdkLoads=0,denySdk=false;
  page.on('pageerror',e=>errors.push(String(e)));
  await page.route('**/*',route=>{
    const url=route.request().url();
    if(url===sdkUrl){
      sdkLoads++;
      if(denySdk)return route.abort();
      return route.fulfill({body:stub,contentType:mime.js});
    }
    const origin=[fakeOrigin,'https://example.test/game/'].find(p=>url.startsWith(p));
    if(!origin){requests.push(url);return route.abort();}
    const file=url.slice(origin.length)||'index.html';
    if(!/^[a-z0-9_.-]+$/i.test(file)||file.includes('..')||!fs.existsSync(path.join(root,file))){
      requests.push(url);return route.abort();
    }
    return route.fulfill({body:fs.readFileSync(path.join(root,file)),contentType:mime[file.split('.').pop()]});
  });
  await page.addInitScript(([id,initial])=>{
    window.calls=[];window.cloud=JSON.parse(sessionStorage.getItem('cloud')||'{}');
    window.slow=!!sessionStorage.getItem('slow');
    if(!localStorage.getItem(id))localStorage.setItem(id,JSON.stringify(initial));
  },[storeId,initial]);
  const ready=async()=>{
    await page.waitForFunction(()=>document.querySelector('#boot')?.hidden);
    if(await page.locator('#welcome').isVisible())await page.locator('#welcome-start').tap();
  };
  const tap=selector=>page.locator(selector).tap();
  const button=id=>tap('#toy-'+id);
  const pane=async()=>{await tap('#options');await tap('#toy-services summary');await page.waitForSelector('#toy-cloud-pane');};
  const text=async(id,re)=>{await page.waitForFunction(([id,re])=>{
    const el=document.querySelector('#toy-'+id);return el&&!el.hidden&&new RegExp(re).test(el.innerText);
  },[id,re]);};
  const shot=n=>page.screenshot({path:path.join(out,n+'.png')});
  const calls=()=>page.evaluate(()=>calls);
  const setLocal=files=>page.evaluate(([id,data])=>localStorage.setItem(id,JSON.stringify(data)),[storeId,files]);
  const stored=()=>page.evaluate(id=>JSON.parse(localStorage.getItem(id)),storeId);
  const inspect=()=>page.evaluate(()=>document.querySelector('#toy-status').innerText);
  await page.goto('https://example.test/game/');await ready();
  assert.equal(await page.locator('#toy-services').count(),0);
  await page.goto(fakeOrigin);await ready();await pane();
  await text('local','槽位 A、槽位 B');
  assert.equal(sdkLoads,1);
  assert.deepEqual((await calls()).map(v=>v[0]),['get'],'Default-on cloud restore');
  assert.equal(await page.locator('#toy-auto').isChecked(),true);
  assert.equal(await page.locator('#toy-first-auto').count(),0);
  assert.ok((await page.locator('#toy-consent').innerText()).includes('按键配置'));
  await tap('#resume');
  await page.waitForFunction(()=>typeof window.pushInsets==='function');
  async function checkInsets(top,right,bottom,left,rotated=false) {
    const boxes=await page.evaluate(()=>['options','sound','rotate','full','auto','screen','stick','run','jump','item','pause'].map(id=>{
      const {left,right,bottom,top}=document.getElementById(id).getBoundingClientRect();
      return {id,left,right,bottom,top,w:innerWidth,h:innerHeight};
    }));
    for(const b of boxes)assert.ok(b.top>=top-1&&b.left>=left-1&&b.bottom<=b.h-bottom+1&&b.right<=b.w-right+1,JSON.stringify(b));
    const s=boxes.find(b=>b.id==='screen');
    const width=s.right-s.left,height=s.bottom-s.top;
    // DOM measurements follow the visual rotation, unlike the canvas buffer.
    assert.ok(Math.abs(rotated?width*4-height*3:width*3-height*4)<.5,JSON.stringify(s));
    assert.deepEqual(await page.locator('#screen').evaluate(c=>[c.width,c.height]),[640,480]);
  }
  await checkInsets(54,0,76,0);await shot('safe-portrait');
  await tap('#rotate');await checkInsets(54,0,76,0,true);await shot('safe-rotated');await tap('#rotate');
  await page.setViewportSize({width:844,height:390});
  await page.evaluate(()=>pushInsets({safeArea:{top:45,right:24,bottom:38,left:36}}));
  await checkInsets(45,24,38,36);await shot('safe-landscape');
  await page.evaluate(()=>pushInsets({safeArea:{top:0,right:0,bottom:0,left:0}}));
  await page.setViewportSize({width:390,height:844});
  await page.reload();await ready();await pane();
  assert.ok(await page.locator('#toy-auto').isChecked());
  assert.deepEqual((await calls()).map(v=>v[0]),['get']);
  await page.evaluate(()=>window.calls=[]);
  await button('rank');await text('score','20,400');
  await button('submit');await text('review','20,400');
  await button('cancel');
  assert.equal(sdkLoads,2);assert.deepEqual(await calls(),[]);
  await button('submit');await text('review','20,400');
  await button('accept');await text('status','已提交');
  assert.deepEqual(await calls(),[['submit',{board:1,score:20400}]]);
  await button('submit');await text('status','无需重复');
  await button('list');await page.waitForSelector('#toy-entries li');
  assert.equal(await page.locator('#toy-entries li').count(),2);
  assert.equal(await page.locator('#toy-entries b').count(),0);
  await button('mine');await text('personal','第 2 名');
  assert.deepEqual((await calls()).slice(1),[['list',{board:1,period:'all',limit:10}],['mine',{board:1,period:'all'}]]);
  await shot('ranking');
  await page.evaluate(()=>window.guest=true);await button('mine');await text('status','登录');
  await page.evaluate(()=>{window.guest=false;window.unsupported='getRankList';});
  await button('list');await text('status','不支持');
  await page.evaluate(()=>window.unsupported='');
  await button('cloud');await button('download');await text('status','尚无备份');
  await button('upload');await text('review','槽位 A');
  await shot('upload');
  assert.equal((await calls()).filter(v=>v[0]==='set').length,0);
  await button('accept');await text('status','已备份');
  const cloud=await page.evaluate(()=>window.cloud);
  const meta=JSON.parse(cloud.k6_save_v1);
  assert.ok(meta.count>=2);assert.equal(meta.count+1,Object.keys(cloud).length);
  assert.ok(Object.values(cloud).every(v=>Buffer.byteLength(v)<=1024));
  assert.equal((await calls()).filter(v=>v[0]==='set').length,1);
  await button('upload');await text('status','无需上传');
  await button('download');await text('status','相同');
  assert.equal((await calls()).filter(v=>v[0]==='get').length,2);
  await setLocal({'marisaC.dat':c});
  await button('download');await text('review','重新载入');
  await button('cancel');assert.deepEqual(await stored(),{'marisaC.dat':c});
  await button('download');await text('review','重新载入');
  await page.setViewportSize({width:844,height:390});
  await page.waitForFunction(()=>{
    const el=id=>document.getElementById(id).getBoundingClientRect();
    return el('toy-confirm').bottom<=el('scroll').bottom+.5&&el('toy-confirm').top>=el('scroll').top-.5;
  });
  await shot('restore');
  await Promise.all([page.waitForNavigation(),button('accept')]);
  await ready();
  assert.deepEqual(await stored(),{...initial,'marisaC.dat':c});
  await page.evaluate(data=>{window.cloud=data;window.cloud.k6_save_v1_0='bad';},cloud);
  await pane();await button('download');await text('status','不完整');
  assert.deepEqual(await stored(),{...initial,'marisaC.dat':c});
  assert.ok(!await page.locator('#toy-accept').isVisible());
  await button('rank');await text('score','20,400');
  await page.evaluate(()=>window.limit=true);
  await button('list');await text('status','秒后');
  const count=(await calls()).length;
  await button('mine');await text('status','秒后');
  assert.equal((await calls()).length,count);
  await tap('#show-credits');await page.waitForSelector('#credits');await tap('#credits-back');
  assert.equal(await page.locator('#toy-services').evaluate(n=>n.open),false);
  await tap('#resume');
  denySdk=true;await page.reload();await ready();await pane();
  await button('download');await text('status','不可用');console.log('SDK fallback',await inspect());
  await tap('#resume');assert.equal(await page.locator('#layer').isVisible(),false);
  assert.deepEqual(await stored(),{...initial,'marisaC.dat':c});
  assert.deepEqual(requests,[]);assert.equal(sdkLoads,5);
  // Exercise the exact SaveStore callback on a separate browser storage
  // snapshot, without accessing a real account or depending on a clock.
  denySdk=false;
  const pendingKey='6kinoko.toy.sync.v1.pending';
  const start=async(files,remote,slow=false)=>{
    await setLocal(files);
    await page.evaluate(([data,slow])=>{
      sessionStorage.setItem('cloud',JSON.stringify(data));
      if(slow)sessionStorage.setItem('slow','1');else sessionStorage.removeItem('slow');
    },[remote,slow]);
    await page.reload();
  };
  const commit=async files=>page.evaluate(values=>{
    const s=new SaveStore();
    s.onChange=(name,ok)=>{if(ok)SaveStore.sync.saved(name,s);};
    for(const [name,v] of Object.entries(values))s.commit(name,{readFile:()=>s.decode(v)});
  },files);
  const remoteFiles=()=>page.evaluate(()=>{
    const meta=JSON.parse(window.cloud.k6_save_v1);
    return JSON.parse(Array.from({length:meta.count},(_,i)=>window.cloud['k6_save_v1_'+i]).join('')).files;
  });
  const methods=async()=> (await calls()).map(v=>v[0]);
  const written=async n=>{
    await page.waitForFunction(n=>calls.filter(v=>v[0]==='set').length===n,n);
    await page.waitForFunction(k=>!localStorage.getItem(k),pendingKey);
  };
  const newer=slot('marisaA.dat',40400,2),different=slot('marisaB.dat',5400,2);
  await start({},cloud);await ready();
  assert.deepEqual(await stored(),initial);assert.deepEqual(await methods(),['get']);
  await commit({'marisaA.dat':newer,'marisaC.dat':c});
  await written(1);
  const updated={...initial,'marisaA.dat':newer,'marisaC.dat':c};
  assert.deepEqual(await remoteFiles(),updated);
  assert.deepEqual(await methods(),['get','get','set']);
  const nextCloud=await page.evaluate(()=>window.cloud);
  await start(updated,nextCloud);await ready();
  assert.deepEqual(await methods(),['get']);
  // A raw v1 backup has no ancestry. Its exact bytes can still be a known
  // parent of a later save. Independently calculate the DAT hash in Node.
  const historyKey='6kinoko.toy.sync.v1.history';
  const sha=data=>require('node:crypto').createHash('sha256').update(data).digest('hex');
  const hash=text=>sha(Buffer.from(text,'base64'));
  function unpack(values){
    const info=JSON.parse(values.k6_save_v1);
    const raw=Array.from({length:info.count},(_,i)=>values['k6_save_v1_'+i]).join('');
    assert.equal(sha(raw),info.sha256);
    return JSON.parse(raw);
  }
  function packet(body){
    const raw=JSON.stringify(body),count=Math.ceil(raw.length/1024);
    const values={k6_save_v1:JSON.stringify({version:1,count,size:raw.length,sha256:sha(raw),date:Date.now()})};
    for(let i=0;i<count;i++)values['k6_save_v1_'+i]=raw.slice(i*1024,(i+1)*1024);
    return values;
  }
  const freshHistory=()=>page.evaluate(k=>localStorage.removeItem(k),historyKey);
  const readHistory=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)),historyKey);
  const legacy=packet({format:storeId,files:initial});
  const A='marisaA.dat',B='marisaB.dat',C='marisaC.dat';
  const firstLine=unpack(nextCloud).history[A];
  assert.deepEqual(firstLine.map(v=>v.sha256),[hash(newer),hash(a)]);
  assert.ok(firstLine[0].date>0);assert.equal(firstLine[1].date,0);
  // The upload queue has already been acknowledged. An older cloud snapshot
  // is still an ancestor and must fast-forward without any user confirmation.
  await start(updated,legacy);await ready();await written(1);
  assert.deepEqual(await remoteFiles(),{...initial,[A]:newer});
  await freshHistory();await start(initial,nextCloud);await ready();
  assert.deepEqual(await stored(),updated);
  assert.deepEqual(await methods(),['get']);
  assert.deepEqual((await readHistory())[A],firstLine);
  // The next two saves arrive in one debounce window. The latest score is
  // lower, and ancestry must survive across both device changes and reloads.
  const mid=slot(A,50200,3),last=slot(A,10300,4);
  await commit({[A]:mid});await commit({[A]:last});await written(1);
  const laterCloud=await page.evaluate(()=>window.cloud);
  const later=unpack(laterCloud);
  assert.deepEqual(later.history[A].map(v=>v.sha256),[last,mid,newer,a].map(hash));
  later.history[A][0].date=1; // Deliberately wrong clock.
  await freshHistory();await start(initial,packet(later));await ready();
  assert.equal((await stored())[A],last);assert.deepEqual(await methods(),['get']);
  // In the same sync A advances the cloud, C fills an empty slot, while B
  // has no evidence either way and remains genuinely ambiguous.
  const ambiguous={...initial,[C]:c};
  await start({[A]:last,[B]:different},packet({format:storeId,files:ambiguous}));
  await page.waitForSelector('#toy-choice[open]');
  assert.equal(await page.locator('#toy-choice fieldset').count(),1);
  assert.match(await page.locator('#toy-choice legend').innerText(),/B/);
  await button('later');await ready();
  assert.deepEqual(await stored(),{[A]:last,[B]:different,[C]:c});
  assert.deepEqual(await remoteFiles(),{[A]:last,[B]:b,[C]:c});
  // A mismatched head, a cycle, or an old untracked DAT must not cause
  // either side to be overwritten, regardless of dates, scores or counters.
  for(const line of [undefined,firstLine,[...later.history[A],later.history[A][0]]]){
    await freshHistory();
    await start(initial,packet({format:storeId,files:{...initial,[A]:last},history:{[A]:line}}));
    await page.waitForSelector('#toy-choice[open]');
    await button('later');await ready();
    assert.deepEqual(await stored(),initial);assert.deepEqual(await methods(),['get']);
  }
  // A new run reusing the same filename must not inherit the old chain.
  await start(updated,nextCloud);await ready();
  await commit({[A]:slot(A,200,1)});
  await page.waitForSelector('#toy-choice[open]');
  assert.equal((await readHistory())[A].length,1);
  assert.deepEqual(await methods(),['get','get']);
  await button('later');
  await page.evaluate(k=>localStorage.removeItem(k),pendingKey);
  // Pre-upgrade interrupted uploads have exact before/after bytes, even
  // without a history. Migration must preserve that evidence.
  await freshHistory();
  await page.evaluate(([key,k,before,after])=>localStorage.setItem(key,JSON.stringify({[k]:{before,after}})),
    [pendingKey,A,a,newer]);
  await start({...initial,[A]:newer},legacy);await ready();await written(1);
  assert.deepEqual((await readHistory())[A].map(v=>v.sha256),[hash(newer),hash(a)]);
  await freshHistory();
  console.log('PASS raw DAT SHA-256, both directions, multiple parents, clock skew, mixed slots, legacy and invalid history');
  // Import through the actual picker, including reload and a second cloud read.
  const pick=async data=>{
    await page.locator('#upload').setInputFiles({name:'player.dat',mimeType:'application/octet-stream',
      buffer:Buffer.from(data,'base64')});
    await page.waitForSelector('#dat-import');
  };
  const applyDat=()=>Promise.all([page.waitForEvent('load'),tap('#accept')]);
  await start(updated,nextCloud);await ready();await tap('#options');
  await pick(a);
  assert.equal(await page.locator('#accept').innerText(),'确认覆盖 A');
  await tap('#cancel');
  assert.deepEqual(await stored(),updated);assert.deepEqual(await methods(),['get']);
  await pick(a);await applyDat();await ready();await written(1);
  const rolledBack={...updated,[A]:a};
  assert.deepEqual(await stored(),rolledBack);
  assert.deepEqual(await remoteFiles(),rolledBack);
  assert.deepEqual(await methods(),['get','get','set']);
  const importedLine=unpack(await page.evaluate(()=>window.cloud)).history[A];
  assert.deepEqual(importedLine.map(v=>v.sha256),[hash(a)]);
  assert.ok(importedLine[0].date>0);
  assert.match(importedLine[0].importId,/^[0-9a-f]{32}$/);
  const rollbackCloud=await page.evaluate(()=>window.cloud);
  // The rollback itself is reversible. Restore the snapshot via the local
  // history UI, then let startup perform the same guarded upload as for DAT.
  const timeline=()=>page.evaluate(()=>new SaveStore().timeline('marisaA.dat'));
  assert.equal((await timeline())[1].text,newer);
  await page.evaluate(data=>sessionStorage.setItem('cloud',JSON.stringify(data)),rollbackCloud);
  await tap('#options');await tap('#show-time');
  await page.locator('#versions button:enabled').first().tap();
  assert.match(await page.locator('#msg-body').innerText(),/同步云端/);
  await tap('#cancel');assert.deepEqual(await stored(),rolledBack);
  await page.locator('#versions button:enabled').first().tap();
  await applyDat();await ready();await written(1);
  assert.deepEqual(await stored(),updated);assert.deepEqual(await remoteFiles(),updated);
  assert.deepEqual(await methods(),['get','get','set']);
  assert.equal((await timeline())[0].source,'rewind');
  const version=unpack(await page.evaluate(()=>window.cloud)).history[A];
  assert.notEqual(version[0].importId,importedLine[0].importId);
  await freshHistory();
  // A device with pre-import history must not silently undo a rollback.
  await page.evaluate(([k,line])=>localStorage.setItem(k,JSON.stringify({'marisaA.dat':line})),[historyKey,firstLine]);
  await start(updated,rollbackCloud);await page.waitForSelector('#toy-choice[open]');
  assert.deepEqual(await methods(),['get']);assert.deepEqual(await stored(),updated);
  await tap('[data-source=cloud]');await button('apply');await ready();
  assert.deepEqual(await stored(),rolledBack);
  assert.equal((await timeline())[0].source,'cloud');
  assert.equal((await timeline())[1].text,newer);
  await commit({[A]:newer});await written(1);
  const continued=unpack(await page.evaluate(()=>window.cloud));
  assert.equal(continued.history[A][1].importId,importedLine[0].importId);
  assert.deepEqual(continued.files,updated);
  // A different device changed A after preview. Even a known descendant
  // must not overwrite the import automatically.
  await start({...initial,[A]:mid},packet({format:storeId,files:{...initial,[A]:mid}}));
  await ready();await tap('#options');await pick(a);
  await page.evaluate(data=>sessionStorage.setItem('cloud',JSON.stringify(data)),nextCloud);
  await applyDat();await page.waitForSelector('#toy-choice[open]');
  assert.deepEqual(await methods(),['get']);
  assert.equal((await stored())[A],a);assert.equal((await remoteFiles())[A],newer);
  await tap('[data-source=local]');await button('apply');await ready();await written(1);
  assert.deepEqual(await remoteFiles(),rolledBack);
  // An empty imported slot is queued even if the SDK cannot be reached.
  await start(initial,legacy);await ready();await tap('#options');await pick(c);
  denySdk=true;await applyDat();await ready();
  assert.equal((await stored())[C],c);assert.deepEqual(await methods(),[]);
  assert.ok(await page.evaluate(k=>JSON.parse(localStorage.getItem(k))['marisaC.dat'].importId,pendingKey));
  denySdk=false;await page.reload();await ready();await written(1);
  assert.deepEqual(await remoteFiles(),rolledBack);
  await freshHistory();
  console.log('PASS DAT overwrite, explicit rollback, cancellation, remote changes and retry');
  // Another device has diverged. A score alone must never break a tie.
  const branches={'marisaA.dat':newer,'marisaB.dat':different,'marisaC.dat':c};
  await start(branches,cloud);
  await page.waitForSelector('#toy-choice[open]');
  assert.equal(await page.locator('#toy-choice fieldset').count(),2);
  assert.ok(await page.locator('#toy-apply').isDisabled());
  assert.deepEqual(await stored(),branches);assert.deepEqual(await methods(),['get']);
  await page.setViewportSize({width:390,height:844});
  await page.locator('[data-source=cloud]').nth(0).tap();
  assert.ok(await page.locator('#toy-apply').isDisabled());
  await page.locator('[data-source=local]').nth(1).tap();
  assert.ok((await page.locator('#toy-choice').innerText()).includes('已过 1 关'));
  await shot('choose');
  await page.setViewportSize({width:568,height:320});
  await page.locator('#toy-apply').scrollIntoViewIfNeeded();
  await shot('choose-wide');
  await button('apply');await ready();
  const merged={...branches,'marisaA.dat':a};
  assert.deepEqual(await stored(),merged);
  assert.deepEqual(await remoteFiles(),merged);
  assert.deepEqual(await methods(),['get','get','set']);
  await start(branches,cloud);await page.waitForSelector('#toy-choice[open]');
  await button('later');await ready();
  assert.deepEqual(await stored(),branches);
  assert.deepEqual(await methods(),['get']);
  await pane();await button('resolve');
  await page.waitForSelector('#toy-choice[open]');
  await page.evaluate(data=>window.cloud=data,nextCloud);
  for(const row of await page.locator('[data-source=local]').all())await row.tap();
  await button('apply');await text('sync','变化');
  assert.deepEqual(await stored(),branches);
  assert.ok(!(await methods()).includes('set'));
  await tap('#resume');

  // If the remote slot changed during play, pause and ask before writing.
  await page.setViewportSize({width:844,height:390});
  await start({...initial,'marisaC.dat':c},cloud);await ready();
  await page.evaluate(data=>window.cloud=data,nextCloud);
  const recent=slot('marisaA.dat',23500,2);
  await commit({'marisaA.dat':recent});await page.waitForSelector('#toy-choice[open]');
  assert.ok(await page.locator('#prefs').isVisible());
  assert.ok(!(await methods()).includes('set'));
  assert.equal((await remoteFiles())['marisaA.dat'],newer);
  await page.locator('[data-source=local]').first().tap();
  await shot('during-play');
  await button('apply');
  await written(1);
  assert.equal((await remoteFiles())['marisaA.dat'],recent);
  assert.equal((await remoteFiles())['marisaC.dat'],c);
  await ready();

  // Failed writes stay on this device and get retried on reconnect or reload.
  await start(initial,cloud);await ready();
  await page.evaluate(()=>window.failWrite=true);
  await commit({'marisaA.dat':newer});
  await text('sync','留在本机');
  assert.equal((await stored())['marisaA.dat'],newer);
  assert.deepEqual(await remoteFiles(),initial);
  await page.evaluate(()=>{window.failWrite=false;dispatchEvent(new Event('online'));});
  await written(1);
  assert.equal((await remoteFiles())['marisaA.dat'],newer);
  await page.evaluate(()=>window.failWrite=true);
  await commit({'marisaB.dat':different});await text('sync','留在本机');
  await start(await stored(),await page.evaluate(()=>window.cloud));await ready();await written(1);
  assert.equal((await remoteFiles())['marisaB.dat'],different);
  await page.evaluate(()=>window.limitWrite=true);await commit({'marisaC.dat':c});await written(2);
  assert.equal((await remoteFiles())['marisaC.dat'],c);
  assert.ok(!(await methods()).includes('submit'));

  // A late startup result must never mount new data into an active game.
  await start({},cloud,true);await ready();
  await page.evaluate(()=>window.finishRead());await page.waitForTimeout(150);
  assert.deepEqual(await stored(),{});
  await start({},{...cloud,k6_save_v1_0:'bad'});await ready();
  assert.deepEqual(await stored(),{});assert.deepEqual(await methods(),['get']);
  await pane();await text('sync','不完整');
  await page.setViewportSize({width:390,height:844});
  await button('auto');await tap('#resume');
  const loads=sdkLoads;
  await start({},cloud);await ready();
  await commit({'marisaA.dat':newer});await page.waitForTimeout(400);
  assert.deepEqual(await methods(),[]);assert.equal(sdkLoads,loads+1);
  await tap('#options');await pick(a);await applyDat();await ready();
  assert.deepEqual(await stored(),{[A]:a});
  assert.deepEqual(await methods(),[]);assert.equal(sdkLoads,loads+2);
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),pendingKey),null);
  assert.deepEqual(requests,[]);
  console.log('PASS startup, automatic saves, branch choices, offline retry, timeout, damaged data, opt-out');
  console.log('PASS optional Toy ZIP, no live services, rank, cloud, cancellation, rate limit, cache, resume, slot A',Buffer.from(a,'base64').length);
}).catch(error=>{console.error(error);process.exitCode=1;});
