// Real mobile pointer input. Only the dev build exposes the held button masks.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
run(async({open,out,path})=>{
  const size=(width,height)=>({width,height});
  const page=await open({viewport:size(390,844),hasTouch:true,isMobile:true,deviceScaleFactor:2});
  page.setDefaultTimeout(5000);const tap=id=>page.locator('#'+id).tap(),box=id=>page.locator('#'+id).boundingBox();
  const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
  const resize=async(width,height)=>{
    await page.setViewportSize(size(width,height));
    await page.waitForFunction(w=>parseFloat(shell.style.width)===w,width);
  };
  const ready=()=>page.waitForFunction(()=>window.inspectGame&&inspectGame().ticks>1);
  const client=await page.context().newCDPSession(page);
  const send=(type,...points)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:
    points.map(({x,y},id)=>({x,y,id:id+1,force:1,radiusX:2,radiusY:2}))});
  const center=async id=>{const b=await box(id);return {x:b.x+b.width/2,y:b.y+b.height/2};};
  const same=(a,b)=>assert.ok(Math.hypot(a.x-b.x,a.y-b.y)<1,JSON.stringify({a,b}));
  const coords=async(id,x,y,cancel=false)=>{
    const a=await center(id);
    await send('touchStart',a);
    await send('touchMove',{x:(x+a.x)/2,y:(y+a.y)/2});
    await send('touchMove',{x,y});
    // Hold briefly at the drop point, so the browser does not interpret
    // the next tap as a gesture to stop an artificial high-velocity fling.
    await page.waitForTimeout(130);
    await send(cancel?'touchCancel':'touchEnd');
    await page.waitForFunction(()=>!document.querySelector('#layout-editor').classList.contains('dragging'));
  };
  const slide=(id,value)=>page.locator('#layout-'+id).evaluate((input,value)=>{
    input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));
  },value);
  const press=async(id,mask)=>{
    await send('touchStart',await center(id));
    assert.equal(await page.evaluate(()=>inspectGame().pad.held),mask);
    await send('touchEnd');
  };
  const visible=async id=>assert.ok(await page.locator('#'+id).isVisible(),id);
  const panel=async()=>{await tap('options');await tap('edit-pad');};
  const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('6kinoko.web.layout.v1')));
  const checkLayout=async()=>{
    const errors=await page.evaluate(()=>{
      const {pad}=inspectGame(),bad=[];
      const names=['stick','jump','run','item','pause'];
      const controls=names.map(name=>{
        const rect=byId(name).getBoundingClientRect(),p=name==='stick'?pad.anchor:pad[name];
        const center=pad.local({clientX:rect.x+rect.width/2,clientY:rect.y+rect.height/2});
        if(Math.hypot(p.x-center.x,p.y-center.y)>.1)bad.push([name,'center']);
        if(rect.left<-.1||rect.top<-.1||rect.bottom>innerHeight+.1||rect.right>innerWidth+.1)bad.push([name,'edge']);
        if(Math.abs(p.r-(pad.rotated?rect.height:rect.width)/2)>.11)bad.push([name,'size']);
        return pad.editor.bounds(byId(name));
      });
      for(const [i,a] of controls.entries())for(const b of controls.slice(i+1)){
        if(Math.hypot(a.x-b.x,a.y-b.y)<Math.min(a.rx,a.ry)+Math.min(b.rx,b.ry)-.5)bad.push([names[i],'overlap']);
      }
      return bad;
    });
    assert.deepEqual(errors,[]);
  };
  await ready();
  const original=await center('jump');
  await tap('options');await page.selectOption('#padStyle','cross');
  await page.waitForSelector('#stick.modeled');
  await tap('edit-pad');
  const ticks=()=>page.evaluate(()=>inspectGame().ticks);
  const paused=await ticks();
  await coords('jump',284,746,true);same(await center('jump'),original);
  await coords('jump',284,746);same(await center('jump'),{x:284,y:746});
  await slide('size',115);await slide('fade',35);
  assert.equal(await page.locator('#jump').evaluate(e=>getComputedStyle(e).opacity),'0.65');
  await coords('stick',100,695);await slide('size',110);
  await checkLayout();await shot('portrait');
  assert.equal(await ticks(),paused);
  await tap('layout-save');await tap('resume');
  const portrait=await saved();
  assert.equal(portrait.portrait.jump.fade,35);assert.equal(portrait.portrait.stick.size,110);
  await press('jump',16);await press('item',64);await press('run',32);await press('pause',128);
  const stick=await center('stick'),right={x:stick.x+44,y:stick.y};
  await send('touchStart',right,await center('run'));
  assert.equal(await page.evaluate(()=>inspectGame().pad.held),34);
  await send('touchMove',right,await center('jump'));
  assert.equal(await page.evaluate(()=>inspectGame().pad.held),50);
  await send('touchEnd');
  await page.waitForFunction(()=>inspectGame().pad.points.size===0);
  await press('jump',16);
  await page.reload();await ready();same(await center('jump'),{x:284,y:746});
  await page.waitForFunction(()=>inspectGame().ticks>=30);
  await panel();await tap('layout-reset');same(await center('jump'),original);
  await page.keyboard.press('Escape');await visible('prefs');await tap('resume');
  same(await center('jump'),{x:284,y:746});assert.deepEqual(await saved(),portrait);
  await resize(844,390);
  const wide=await center('jump');
  await panel();await tap('move-tools');assert.ok(await page.locator('#layout-save').isHidden());
  await coords('jump',690,320);
  await tap('move-tools');await slide('size',120);await slide('fade',20);
  await coords('item',666,100);
  await checkLayout();assert.equal(await page.locator('#layout-control').inputValue(),'item');
  await shot('wide');await tap('layout-save');await tap('resume');
  assert.notDeepEqual(await center('jump'),wide);
  const both=await saved();
  assert.deepEqual(both.portrait,portrait.portrait);
  assert.equal(both.landscape.jump.size,120);
  await press('jump',16);
  await resize(390,844);same(await center('jump'),{x:284,y:746});
  await tap('rotate');await checkLayout();
  same(await center('jump'),{x:70,y:690});await press('jump',16);
  await panel();await coords('jump',59,764);await tap('layout-cancel');await tap('resume');
  same(await center('jump'),{x:70,y:690});await tap('rotate');
  for(const [w,h] of [[320,568],[375,812],[480,270],[568,320],[667,375],[896,414],[1024,768],[1280,720],[844,390]]){
    await resize(w,h);await checkLayout();
  }
  await panel();await tap('layout-reset');await tap('layout-save');await tap('resume');
  assert.deepEqual((await saved()).landscape,{});same(await center('jump'),wide);
  await resize(390,844);same(await center('jump'),{x:284,y:746});
  console.log('PASS actual touch drag, cancellation, position/opacity, rotation, per-orientation reset, simultaneous run and jump');
}).catch(e=>{console.error(e);process.exitCode=1;});
