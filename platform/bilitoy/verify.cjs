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
function slot(name,score){
  const nil=int(0x01000001),string=int(0x08000010),integer=int(0x05000002),table=int(0x0a000020);
  const raw=Buffer.concat([
    string,string,str('filename'),str(name),
    table,string,str('result'),integer,string,str('savecount'),int(1),nil,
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
  async getCloudStorage(keys){calls.push(['get',keys]);return {...window.cloud};},
  async setCloudStorage(values){calls.push(['set',values]);Object.assign(window.cloud,values);},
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
    window.calls=[];window.cloud={};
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
  assert.equal(sdkLoads,0);
  await button('rank');await text('score','20,400');
  await button('submit');await text('review','20,400');
  await button('cancel');
  assert.equal(sdkLoads,0);assert.deepEqual(await calls(),[]);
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
  assert.equal((await calls()).filter(v=>v[0]==='get').length,1);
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
  assert.deepEqual(requests,[]);assert.equal(sdkLoads,3);
  console.log('PASS optional Toy ZIP, no live services, rank, cloud, cancellation, rate limit, cache, resume, slot A',Buffer.from(a,'base64').length);
}).catch(error=>{console.error(error);process.exitCode=1;});
