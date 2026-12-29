// Run only with the independent dev build. Capture the display pixels at
// blit time: the browser is free to discard the default framebuffer later.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
const route=require('./level-one.json');
run(async({open,browser,path,out,fs})=>{
  const page=await open({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
  page.setDefaultTimeout(7500);
  await require('./touch-clock.cjs')(page);
  await page.addInitScript(()=>{
    const proto=WebGL2RenderingContext.prototype,real=proto.blitFramebuffer;
    const events=[];
    window.track={events};
    for(const name of ['visibilitychange','freeze','resume','webglcontextlost','webglcontextrestored'])
      document.addEventListener(name,()=>events.push(name+':'+document.visibilityState),true);
    proto.blitFramebuffer=function(...args){
      const v=real.apply(this,args);
      if(track.capture){
        const pixels=new Uint8Array(640*480*4);
        this.bindFramebuffer(this.READ_FRAMEBUFFER,null);
        this.readPixels(0,0,640,480,this.RGBA,this.UNSIGNED_BYTE,pixels);
        track[track.capture]=pixels;
        track.capture=null;
      }
      return v;
    };
  });
  const shot=n=>page.screenshot({path:path.join(out,n+'.png')});
  const tap=id=>page.locator('#'+id).tap();
  const play=s=>page.evaluate(s=>playRoute(s),s);
  const transition=name=>page.evaluate(name=>window.dispatchEvent(new PageTransitionEvent(name,{persisted:true})),name);
  const capture=name=>page.evaluate(name=>{track.capture=name;track[name]=null;},name);
  const checkPixels=async label=>{
    const result=await page.evaluate(()=>{
      if(!track.before||!track.after)return 'no capture';
      const before=track.before,after=track.after;
      let changes=0,visible=0;
      for(let i=0;i<before.length;i+=4){
        if(before[i]+before[i+1]+before[i+2]>30)++visible;
        for(let k=0;k<4;k++)changes+=Number(before[i+k]!==after[i+k]);
      }
      return {changes,visible};
    });
    assert.ok(result.visible>1000,label+' '+JSON.stringify(result));
    assert.equal(result.changes,0,label);
    console.log(label,'identical RGBA, visible pixels',result.visible);
  };
  const loss=async()=>{
    await page.evaluate(async()=>{
      const canvas=byId('screen');
      const ext=canvas.getContext('webgl2').getExtension('WEBGL_lose_context');
      if(!ext)throw Error('Test needs WEBGL_lose_context');
      track.ext=ext;
      await new Promise(resolve=>{
        canvas.addEventListener('webglcontextlost',resolve,{once:true});
        ext.loseContext();
      });
    });
    await page.waitForTimeout(160);
  };
  const restore=async()=>{
    await page.evaluate(()=>new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('WebGL restore timeout')),4000);
      byId('screen').addEventListener('webglcontextrestored',()=>{clearTimeout(timer);resolve();},{once:true});
      track.ext.restoreContext();
    }));
  };
  const snapshot=()=>page.evaluate(()=>{
    const {ticks,mod,store}=inspectGame();
    return [ticks,mod._k6_frame_count(),readGame('stageName'),...['player.x','player.y','player.vx','player.vy'].map(n=>readGame('castf2i('+n+')')),
      readGame('time'),readGame('score'),readGame('star'),readGame('life'),JSON.stringify(store.files),localStorage.getItem(store.id)];
  });
  const hold=async()=>{
    await page.locator('#continue-play').waitFor();
    await page.waitForFunction(()=>inspectGame().audio.ctx.state==='suspended');
    const result=await page.evaluate(()=>{
      const {pad,frozen,audio}=inspectGame();
      return [frozen,audio.paused,pad.held,pad.pending,pad.raw.some(Boolean),pad.points.size,pad.physical.size];
    });
    assert.deepEqual(result,[true,true,0,0,false,0,0]);
  };
  const resume=async keyboard=>{
    if(keyboard)await page.keyboard.press('Enter');
    else await tap('continue-play');
    await page.waitForFunction(()=>window.drawOnce&&!inspectGame().frozen && inspectGame().audio.ctx.state==='running');
  };
  await page.reload();
  await page.waitForFunction(()=>window.inspectGame&&window.drawOnce);
  await tap('options');await page.selectOption('#padStyle','cross');await tap('resume');
  await page.locator('#stick.modeled .rocker').waitFor();
  await page.waitForFunction(()=>inspectGame().audio.ctx.state==='running');
  await play(route.enter);
  await play('24:2 19:18');
  await capture('before');await play('1:18');
  const start=await snapshot();
  assert.equal(start[2],'w1-c01a.act');
  assert.equal(await page.evaluate(()=>inspectGame().pad.held),18);
  await page.evaluate(()=>{track.oldAtlas=rocker.bitmap;});
  await transition('pagehide');await transition('pagehide');
  const atlas=await page.evaluate(()=>[rocker.bitmap,rocker.canvas.width,rocker.encoded?.size,track.oldAtlas.width]);
  assert.equal(atlas[0],null);assert.equal(atlas[1],1);
  assert.ok(atlas[2]>0 && atlas[2]<150*1024);assert.equal(atlas[3],0);
  await page.context().setOffline(true);
  await capture('after');await transition('pageshow');
  await hold();await checkPixels('mid-jump pagehide');
  await page.locator('#stick.modeled .rocker').waitFor();
  assert.ok(await page.evaluate(()=>rocker.bitmap.width===5*rocker.canvas.width));
  await page.context().setOffline(false);
  await shot('jump-return');
  const t0=await page.evaluate(()=>inspectGame().audio.ctx.currentTime);
  await page.waitForTimeout(190);
  assert.equal(await page.evaluate(()=>inspectGame().audio.ctx.currentTime),t0);
  assert.deepEqual(await snapshot(),start);
  await resume(true);
  await play('1');
  assert.equal((await snapshot())[0],start[0]+1);
  assert.equal(await page.evaluate(()=>inspectGame().pad.last & 31),0);
  await capture('before');await play('1');
  const jumped=await snapshot();
  for(let i=0;i<4;i++){
    if(i===1||i===2)await transition('pagehide');
    await loss();
    if(i===1)await transition('pageshow');
    await capture('after');await restore();
    if(i===2){
      assert.equal(await page.evaluate(()=>track.after),null);
      await transition('pageshow');
    }
    await hold();await checkPixels('GPU restore '+i);
    assert.deepEqual(await snapshot(),jumped);
    await resume(false);
  }
  await play('3 2:128 50');await capture('before');await play('1');
  const paused=await snapshot();
  await tap('options');await page.selectOption('#menuLanguage','hant');
  await transition('pagehide');await loss();await restore();
  await capture('after');await transition('pageshow');
  assert.ok(await page.locator('#prefs').isVisible());
  assert.equal(await page.inputValue('#menuLanguage'),'hant');
  assert.ok(!await page.locator('#intermission').isVisible());
  assert.deepEqual(await snapshot(),paused);
  await page.selectOption('#menuLanguage','zh');await tap('resume');
  await capture('before');await play('1');
  await loss();await capture('after');await restore();await hold();
  await checkPixels('native pause');await resume(false);
  await tap('options');
  const bytes=Buffer.alloc(68);bytes[0]=255;
  const data=JSON.stringify({format:'6kinoko.web.save.v1',files:{'keyconfig.dat':bytes.toString('base64')}});
  await page.locator('#upload').setInputFiles({name:'sample.json',mimeType:'application/json',buffer:Buffer.from(data)});
  await page.locator('#cancel').waitFor();
  await transition('pagehide');await transition('pageshow');
  assert.equal(await page.locator('#msg-title').innerText(),'导入备份');
  assert.ok(!await page.locator('#intermission').isVisible());
  await tap('cancel');await tap('resume');
  assert.equal(await page.evaluate(()=>Object.keys(inspectGame().store.files).length),0);
  // Drive the standardized document events explicitly here. Automation
  // sessions can pin visibility to the foreground even with a second tab.
  await capture('before');await play('1');
  const held=await snapshot();
  await capture('after');
  await page.evaluate(()=>document.dispatchEvent(new Event('freeze')));
  await page.waitForTimeout(260);
  await page.evaluate(()=>document.dispatchEvent(new Event('resume')));
  await hold();await checkPixels('document freeze');
  assert.deepEqual(await snapshot(),held);
  await page.setViewportSize({width:390,height:844});
  await shot('portrait-return');
  await resume(false);
  await play('2:128 60');
  const time=await page.evaluate(()=>inspectGame().audio.ctx.currentTime);
  await page.waitForTimeout(125);
  assert.ok(await page.evaluate(()=>inspectGame().audio.ctx.currentTime)>time);
  const events=await page.evaluate(()=>track.events);
  assert.ok(events.some(n=>n.startsWith('freeze')));
  fs.writeFileSync(path.join(out,'events.json'),JSON.stringify(events,null,2));
  console.log('PASS jump, keyboard, touch, raw pixels, queued audio, settings, native pause, import, lifecycle events',browser.version());
}).catch(e=>{console.error(e);process.exitCode=1});
