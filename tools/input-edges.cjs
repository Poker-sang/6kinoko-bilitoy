// Edge cases that depend on event ordering between two simulation ticks.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
const route=require('./level-one.json');
run(async({open,out,path,fs})=>{
  const page=await open({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
  await require('./touch-clock.cjs')(page);
  await page.reload();await page.waitForFunction(()=>window.inspectGame&&window.drawOnce);
  assert.equal((await page.evaluate(s=>playRoute(s),route.enter))[0],'w1-c01a.act');
  const edges=await page.evaluate(()=>{
    const {pad,mod}=inspectGame();
    const dispatch=(type,id,name,x=0,y=0)=>{
      const c=name==='stick'?pad.anchor:pad[name];
      document.getElementById(name).dispatchEvent(new PointerEvent('pointer'+type,{
        pointerType:'touch',pointerId:id,bubbles:true,cancelable:true,
        clientX:c.x+c.r*x,clientY:c.y+c.r*y}));
    };
    const key=(type,code)=>document.body.dispatchEvent(new KeyboardEvent(type,{bubbles:true,cancelable:true,code}));
    const next=()=>{
      tick();
      const p=mod._k6_keys();
      return [pad.last,...[44,45,205].map(i=>mod.HEAPU8[p+i])];
    };
    const cases={};
    prefs.autoRun=false;
    dispatch('down',4,'jump');dispatch('move',4,'run');dispatch('cancel',4,'run');
    cases.cancelSlide=next()[0];
    dispatch('down',4,'run');dispatch('move',4,'jump');
    dispatch('down',5,'jump');dispatch('up',5,'jump');dispatch('cancel',4,'jump');
    cases.independentTap=next()[0];cases.lift=next()[0];
    dispatch('down',2,'stick',.8,0);dispatch('move',2,'stick',.35,.85);
    dispatch('move',2,'stick',.8,0);dispatch('up',2,'stick',.8,0);
    cases.fleetingDiagonal=next()[0];
    dispatch('down',2,'stick',.8,0);dispatch('move',2,'stick',-.8,0);
    dispatch('down',3,'jump');dispatch('up',3,'jump');
    cases.reverse=next()[0];cases.held=next()[0];dispatch('up',2,'stick');
    key('keydown','KeyZ');key('keyup','KeyZ');key('keydown','KeyX');key('keydown','ArrowRight');
    cases.keyboard=next();cases.keyboardHeld=next();
    key('keyup','KeyX');key('keyup','ArrowRight');cases.keyboardLift=next();
    key('keydown','Space');key('keyup','Space');cases.alias=next()[0];cases.aliasLift=next()[0];
    key('keydown','KeyZ');dispatch('down',7,'jump');
    window.dispatchEvent(new Event('blur'));cases.blur=next();
    return cases;
  });
  console.log('Sub-tick events',JSON.stringify(edges));
  assert.deepEqual(edges,{cancelSlide:0,independentTap:16,lift:0,fleetingDiagonal:2,reverse:17,held:1,
    keyboard:[0,128,128,128],keyboardHeld:[0,0,128,128],keyboardLift:[0,0,0,0],
    alias:16,aliasLift:0,blur:[0,0,0,0]});
  const stress=await page.evaluate(()=>{
    const {pad,mod}=inspectGame();
    let stamp=1000+timelineMs;
    const advance=ms=>{
      const f=window.drawOnce;window.drawOnce=null;
      const n=inspectGame().ticks;f(stamp+=ms);return inspectGame().ticks-n;
    };
    advance(16);
    const start=inspectGame().ticks;
    let time=0,min=0,max=0,burst=0;
    // Alternate presses and releases every display at changing rates.
    for(let repeat=0;repeat<4;repeat++){
      for(const hz of [90,120,144,60,30,75,240,120]){
        for(let j=0;j<hz;j++){
          const dt=1000/hz;
          document.body.dispatchEvent(new KeyboardEvent((j&1)?'keyup':'keydown',
            {bubbles:true,cancelable:true,code:'KeyZ'}));
          time+=dt;burst=Math.max(burst,advance(dt));
          const difference=16*(inspectGame().ticks-start)-time;
          max=Math.max(max,difference);min=Math.min(min,difference);
        }
      }
    }
    const ticks=inspectGame().ticks-start;
    // A long stall advances once. A 48 ms callback advances three times.
    const stall=advance(1500),catchUp=advance(48);
    const real=mod._k6_frame;
    let delay=48;
    mod._k6_frame=(...args)=>{
      const result=real(...args),extra=delay;
      delay=0;return result+extra;
    };
    const calls=[advance(32),advance(32),advance(15),advance(1)];
    mod._k6_frame=real;
    return {ms:Math.round(time),min,max,ticks,burst,stall,catchUp,calls,held:pad.held};
  });
  fs.writeFileSync(path.join(out,'edges.json'),JSON.stringify({edges,stress},null,2));
  console.log('Changing rates / pause bounds',JSON.stringify(stress));
  assert.equal(stress.ms,32000);
  assert.equal(stress.ticks,2000);
  assert.ok(stress.min>=-16.01 && stress.max<=5.01);
  assert.equal(stress.burst,3);
  assert.equal(stress.stall,1);assert.equal(stress.catchUp,3);
  assert.deepEqual(stress.calls,[1,0,0,1]);
  assert.equal(stress.held,0);
}).catch(e=>{console.error(e);process.exitCode=1;});
