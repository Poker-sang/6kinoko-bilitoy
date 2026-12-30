// Supply a disposable game-generated marisaA.dat. No personal data is needed.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
const z=require('node:zlib');
const {pathToFileURL}=require('node:url');
run(async({open,browser,fs,path,out})=>{
  const a=fs.readFileSync(process.argv[2]);
  const A='marisaA.dat',B='marisaB.dat',C='marisaC.dat',id='6kinoko.web.save.v1';
  const options={viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2};
  const page=process.argv[3]?await browser.newPage({...options,offline:true}):await open(options);
  if(process.argv[3]){
    await run.returning(page);
    await page.route('https?://**/*',r=>r.abort());
    await page.goto(pathToFileURL(path.resolve(process.argv[3])).href);
  }
  page.setDefaultTimeout(12000);
  const ready=()=>page.waitForFunction(()=>document.querySelector('#boot').hidden);
  const stored=()=>page.evaluate(id=>JSON.parse(localStorage.getItem(id)||'{}'),id);
  const put=files=>page.evaluate(([id,f])=>localStorage.setItem(id,JSON.stringify(f)),[id,files]);
  const tap=selector=>page.locator(selector).tap();
  const upload=(buffer,name='renamed-C.DAT')=>page.locator('#upload').setInputFiles({name,buffer,mimeType:'application/octet-stream'});
  const openFile=async buffer=>{await upload(buffer);await page.waitForSelector('#dat-import');};
  const accept=async()=>{await Promise.all([page.waitForEvent('load'),tap('#accept')]);await ready();};
  const save=async selector=>{
    const [file]=await Promise.all([page.waitForEvent('download'),tap(selector)]);
    return [file.suggestedFilename(),fs.readFileSync(await file.path())];
  };
  const check=async(name,data)=>{
    const [filename,file]=await save('#dat-downloads button:has-text("'+name[6]+'")');
    assert.ok(filename===name&&file.equals(data));
  };
  const wrap=raw=>{
    const body=z.deflateSync(raw),size=Buffer.alloc(4);size.writeUInt32LE(body.length);
    return Buffer.concat([size,body]);
  };
  const raw=z.inflateSync(a.subarray(4));
  const patch=(from,to)=>{
    const b=Buffer.from(raw),index=b.indexOf(from);
    assert.ok(index>=0);b.write(to,index);return b;
  };
  await ready();await tap('#options');
  for(const bad of [Buffer.alloc(26),a.subarray(0,-1),Buffer.alloc(131077),wrap(Buffer.alloc(131073)),
    wrap(raw.subarray(0,-1)),wrap(patch(A,'marisaD.dat')),wrap(patch('savecount','bad-count'))]){
    await upload(bad,A);
    await page.waitForFunction(()=>document.querySelector('#note').textContent.length>0);
    assert.ok(await page.locator('#message').isHidden());
    assert.deepEqual(await stored(),{});
  }
  await openFile(a);
  assert.equal(await page.locator('#accept').innerText(),'导入到 A');
  await accept();await tap('#options');await check(A,a);
  const first=await stored();
  await openFile(a);
  assert.equal(await page.locator('#accept').innerText(),'确认覆盖 A');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'cancel');
  await page.keyboard.press('Escape');assert.deepEqual(await stored(),first);
  await openFile(a);await tap('[data-slot=B]');await accept();await tap('#options');
  const second=await stored(),b=Buffer.from(second[B],'base64');
  assert.ok(z.inflateSync(b.subarray(4)).equals(patch(A,B)));
  await check(B,b);await check(A,a);
  const [,json]=await save('#backup');
  assert.deepEqual(JSON.parse(json),{format:id,files:second});
  await upload(json,'backup.json');await page.waitForSelector('#cancel');
  assert.equal(await page.locator('#msg-title').innerText(),'导入备份');
  await tap('#cancel');
  await openFile(b);
  assert.equal(await page.locator('#accept').innerText(),'确认覆盖 B');
  await tap('[data-slot=A]');
  for(const [width,height,name] of [[390,844,'import'],[480,270,'wide'],[320,568,'small']]){
    await page.setViewportSize({width,height});
    assert.ok(await page.locator('#message').evaluate(m=>m.scrollHeight<=m.clientHeight+1&&m.scrollWidth<=m.clientWidth+1));
    await page.screenshot({path:path.join(out,name+'.png')});
  }
  await put({[B]:second[B]});await tap('#accept');
  await page.waitForFunction(()=>document.querySelector('#msg-body').textContent.includes('已有变化'));
  assert.deepEqual(await stored(),{[B]:second[B]});
  await tap('#accept');
  await openFile(a);await tap('[data-slot=C]');
  await put(second);await accept();
  const third=await stored();
  assert.ok(third[A]===first[A]&&third[B]===second[B]&&z.inflateSync(Buffer.from(third[C],'base64').subarray(4)).equals(patch(A,C)));
  await tap('#options');await openFile(a);
  await page.evaluate(()=>{Storage.prototype.setItem=()=>{throw new DOMException('denied');};});
  await tap('#accept');
  await page.waitForFunction(()=>document.querySelector('#msg-title').textContent==='导入失败');
  assert.deepEqual(await stored(),third);
  console.log('PASS DAT validation, native bytes, download, slot change, cancellation, JSON, stale preview and blocked storage');
}).catch(e=>{console.error(e);process.exitCode=1;});
