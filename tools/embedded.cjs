// Run the final web build from a nested path in an embedded browsing context.
// No debug exports or modified engine clock. Observe only the DOM and keys.
process.env.K6_BUILD ||= 'web';
process.env.K6_TEST ||= 'embedded';
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
const doc='<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1"><style>*{margin:0;border:0}iframe{position:fixed;inset:0;width:100%;height:100%}</style><iframe name="game" src="./index.html" allow="fullscreen; gamepad"></iframe>';
run(async({open,out,path,browser})=>{
  async function embedded(options){
    const page=await open(options);
    const frame=page.frame('game');
    await frame.waitForFunction(()=>document.querySelector('#boot')?.hidden || document.querySelector('#message')?.hidden===false,null,{timeout:24000});
    assert.equal(await frame.locator('#message').isVisible(),false,await frame.locator('#msg-body').innerText());
    assert.equal(await frame.evaluate(()=>typeof window.inspectGame),'undefined');
    const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
    return {page,frame,shot};
  }
  const {page,frame,shot}=await embedded({viewport:{width:1366,height:768},hasTouch:false});
  const key=async(code,ms=86)=>page.keyboard.press(code,{delay:ms});
  const sleep=ms=>page.waitForTimeout(ms);
  const visible=selector=>frame.locator(selector).isVisible();
  await frame.locator('#screen').click();
  await sleep(2930);
  await key('z');await sleep(2360);
  await shot('desktop-title');
  await key('Escape');
  assert.ok(await visible('#prefs'));
  await frame.locator('#gamepad').uncheck();
  await key('Escape');
  assert.ok(!await visible('#panel'));
  assert.ok(!await visible('#prefs'));
  await key('z');await sleep(3140);
  await shot('desktop-world');
  await key('ArrowRight',380);await sleep(820);
  await key('z');await sleep(3280);
  await shot('desktop-stage');
  await page.keyboard.down('ArrowRight');await page.keyboard.down('x');await sleep(390);
  await page.keyboard.down('z');await sleep(235);
  await shot('desktop-jump');
  await page.keyboard.up('z');await page.keyboard.up('x');await page.keyboard.up('ArrowRight');
  await sleep(890);await key('a');await sleep(520);
  await shot('desktop-pause');
  await key('Escape');
  assert.ok(await visible('#prefs'));
  await frame.locator('#resume').click();
  for(const [width,height] of [[1366,768],[1024,768],[880,670],[800,600],[640,480],[480,270],[390,844]]){
    await page.setViewportSize({width,height});
    await frame.waitForFunction(w=>document.querySelector('#shell').offsetWidth===w,width);
    const failures=await frame.evaluate(()=>{
      const box=selector=>document.querySelector(selector).getBoundingClientRect();
      const b=box('#screen'),bad=[];
      const {width,height}=document.querySelector('#screen');
      if(width!==640 || height!==480 || Math.abs(b.width/b.height-4/3)>.0001 || b.x<0 || b.y<0 || b.right>innerWidth || b.bottom>innerHeight)bad.push('viewport');
      for(const id of ['#options','#sound','#rotate','#full']){
        const r=box(id);
        if(r.x<-.01||r.y<-.01||r.bottom>innerHeight+.01||r.right>innerWidth+.01)bad.push('clipped '+id);
        if(r.left<b.right && r.right>b.left && r.top<b.bottom && r.bottom>b.top)bad.push('overlap '+id);
      }
      return bad;
    });
    if(width===1024)await shot('desktop-4x3');
    if(failures.length)throw Error(width+'x'+height+' hidden pad: '+failures.join(', '));
  }
  await page.reload();
  const reloaded=page.frame('game');
  await reloaded.waitForFunction(()=>document.querySelector('#boot')?.hidden);
  assert.ok(!await reloaded.locator('#panel').isVisible());
  await page.close();
  console.log('PASS embedded production keyboard, hide controls and resize');
  const m=await embedded({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  await m.frame.locator('#options').tap();
  const client=await m.page.context().newCDPSession(m.page);
  const p=await m.frame.locator('#scroll').boundingBox();
  const swipe=async(type,frac)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:frac===undefined?[]:[{id:11,x:p.x+p.width*.16,y:p.y+frac*p.height,radiusX:2,radiusY:2,force:.92}]});
  await swipe('touchStart',.85);
  for(const v of [.76,.64,.51,.40,.29,.18,.10])await swipe('touchMove',v);
  await swipe('touchEnd');
  await m.page.waitForTimeout(550);
  assert.ok(await m.frame.locator('#scroll').evaluate(e=>e.scrollTop>50),'settings did not scroll');
  await m.shot('embedded-touch-scroll');
  await m.frame.locator('#resume').tap();
  await m.frame.locator('#rotate').tap();
  await m.page.waitForTimeout(150);
  await m.frame.locator('#rotate').tap();
  assert.ok(await m.frame.locator('#panel').isVisible());
  assert.ok(!await m.frame.locator('#message').isVisible());
  console.log('PASS embedded production touch scroll and orientation',browser.version());
},doc).catch(e=>{console.error(e);process.exitCode=1;});
