// K6_BUILD points at an unpacked PWA edition under runtime-builds/.
// A real, loopback-only origin and throwaway context exercise Service Workers.
const assert=require('node:assert/strict');
const http=require('node:http');
const run=require('../../tools/harness.cjs');
run(async({browser,path,fs,out})=>{
  const root=path.resolve(__dirname,'../../runtime-builds',process.env.K6_BUILD||'pwa-web');
  const mime={html:'text/html; charset=utf-8',css:'text/css',js:'text/javascript',wasm:'application/wasm',
    png:'image/png',webp:'image/webp',svg:'image/svg+xml',webmanifest:'application/manifest+json',txt:'text/plain'};
  const errors=[],requests=[];
  let revision=1,denied=false,broken=false;
  const base='/nested/path/';
  const server=http.createServer((req,res)=>{
    const url=new URL(req.url,'http://localhost');
    const name=url.pathname.slice(base.length)||'index.html';
    requests.push(name);
    const file=path.join(root,name);
    if(denied||!url.pathname.startsWith(base)||!/^[a-z0-9.-]+$/i.test(name)||name.includes('..')||!fs.existsSync(file)){
      res.writeHead(404);res.end();return;
    }
    res.writeHead(200,{'Content-Type':mime[name.split('.').pop()]||'application/octet-stream','Cache-Control':'no-store'});
    if(name==='sw.js'){
      res.end(fs.readFileSync(file,'utf8').replace("const version=prefix+'","const version=prefix+'r"+revision+"-"));
    }else if(broken&&name.endsWith('.webp'))res.end('bad');
    else fs.createReadStream(file).pipe(res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+base;
  const context=await browser.newContext({isMobile:true,hasTouch:true,viewport:{width:390,height:844},locale:'zh-CN'});
  context.setDefaultTimeout(18000);
  await context.route('**/*',r=>r.request().url().startsWith(url)?r.continue():r.abort());
  const open=async(rel='')=>{
    const page=await context.newPage();
    page.on('pageerror',e=>errors.push(String(e)));
    await run.returning(page);
    await page.goto(url+rel);
    await page.waitForFunction(()=>document.querySelector('#boot')?.hidden);
    return page;
  };
  const cached=async page=>page.waitForFunction(()=>document.querySelector('#offline-status')?.textContent.includes('已可离线'));
  const keys=page=>page.evaluate(()=>caches.keys());
  const update=page=>page.evaluate(async()=>{
    const reg=await navigator.serviceWorker.getRegistration();
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('update not observed')),12000);
      reg.addEventListener('updatefound',()=>{
        const seen=reg.installing;
        seen.addEventListener('statechange',()=>{
          if(['installed','redundant'].includes(seen.state)){clearTimeout(timer);resolve(seen.state);}
        });
      },{once:true});
      reg.update().catch(reject);
    });
  });
  try{
    broken=true;
    const page=await open();
    await page.waitForFunction(()=>document.querySelector('#retry-cache')?.hidden===false);
    assert.deepEqual(await keys(page),[]);
    broken=false;
    await page.locator('#options').tap();
    await page.locator('#retry-cache').tap();
    await cached(page);
    const details=await page.evaluate(async()=>{
      const reg=await navigator.serviceWorker.ready;
      const href=document.querySelector('link[rel=manifest]').href;
      const manifest=await (await fetch(href)).json();
      const icons=[];
      for(const icon of manifest.icons){
        const el=new Image();el.src=icon.src;await el.decode();icons.push([el.width,el.height]);
      }
      const names=await caches.keys(),cache=await caches.open(names.find(k=>k.startsWith('6kinoko-pwa:')));
      return {scope:reg.scope,icons,manifest,paths:(await cache.keys()).map(r=>r.url)};
    });
    assert.equal(details.scope,url);
    assert.equal(new URL(details.manifest.start_url,url).href,url);
    assert.equal(details.manifest.display,'standalone');
    assert.deepEqual(details.icons,[[192,192],[512,512]]);
    assert.deepEqual(details.paths.sort(),fs.readdirSync(root).filter(n=>n!=='sw.js').map(n=>url+n).sort());
    await page.locator('#offline-app').scrollIntoViewIfNeeded();
    await page.screenshot({path:path.join(out,'installed.png')});
    await page.evaluate(async()=>{
      await caches.open('6kinoko-pwa:'+location.origin+'/different/:keep');
      await caches.open('unrelated');
    });
    const cacheNames=await keys(page);
    const active=cacheNames.find(k=>k.includes('/nested/path/'));
    assert.ok(active);
    // A damaged update cannot replace a playable copy or evict another app.
    requests.length=0;
    revision=2;broken=true;
    assert.equal(await update(page),'redundant');
    assert.deepEqual((await keys(page)).sort(),cacheNames.sort());
    assert.ok(requests.some(n=>n.endsWith('.webp')));
    revision=3;broken=false;
    assert.equal(await update(page),'installed');
    assert.equal((await keys(page)).length,cacheNames.length+1);
    assert.ok(!requests.some(n=>/\.(wasm|data)$/.test(n)),'unchanged game files downloaded twice');
    assert.ok(await page.locator('#prefs').isVisible(),'in-progress update interrupted the session');
    await page.close();
    await new Promise(resolve=>setTimeout(resolve,350));
    denied=true;await context.setOffline(true);
    const cold=await open('?from=home');
    await cached(cold);
    assert.equal((await keys(cold)).includes(active),false);
    assert.equal((await keys(cold)).length,cacheNames.length);
    await cold.locator('#options').tap();
    await cold.selectOption('#padStyle','cross');await cold.locator('#resume').tap();
    await cold.waitForSelector('#stick.modeled');
    await cold.locator('#options').tap();await cold.locator('#show-credits').tap();
    await cold.locator('#show-licenses').tap();
    await cold.waitForFunction(()=>document.querySelector('#license-text').textContent.includes('MIT'));
    await cold.close();
    const second=await open('index.html');
    await cached(second);
    await second.waitForSelector('#stick.modeled');
    await second.locator('#options').tap();await second.locator('#show-guide').tap();
    await second.waitForSelector('#handbook');
    assert.equal(await second.locator('#toy-services').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS manifest, icons, scoped cache, reject corrupt update, non-disruptive upgrade, offline relaunch and lazy assets');
  }finally{await context.close();server.close();}
}).catch(e=>{console.error(e);process.exitCode=1;});
