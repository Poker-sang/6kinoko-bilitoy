// Instrument the real Toy WebAssembly game with deterministic display timestamps.
// Results are callback/tick counts and simulated input timing, not phone latency.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
const route=require('./level-one.json');
run(async({open,fs,path,out,browser})=>{
  const page=await open({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
  await require('./touch-clock.cjs')(page);
  await page.addInitScript(()=>{
    const counts=window.counts={};
    const proto=WebGL2RenderingContext.prototype;
    for(const key of ['blitFramebuffer','drawArrays','drawElements','bufferData','bindTexture','bindSampler',
        'uniform1i','uniform1f','enable','disable','blendEquation','blendFuncSeparate','depthMask',
        'depthFunc','cullFace','clear','clearColor','uniform2f','texSubImage2D','bindFramebuffer','viewport']){
      const original=proto[key];
      proto[key]=function(...args){
        counts[key]=(counts[key]||0)+1;
        return original.apply(this,args);
      };
    }
    const controller={index:0,connected:true,mapping:'standard',buttons:[{pressed:false}],axes:[0,0]};
    window.button=controller.buttons[0];
    Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>{
      counts.polls=(counts.polls||0)+1;return [controller];
    }});
  });
  await page.reload();
  await page.waitForFunction(()=>window.inspectGame && window.drawOnce);
  const start=await page.evaluate(seq=>{
    const state=playRoute(seq);
    window.ms=1000+timelineMs;
    const {pad,mod}=inspectGame(),frame=mod._k6_frame;
    mod._k6_frame=(...args)=>{
      const wait=frame(...args);
      if(pad.last&16){
        window.published++;
        if(new Int32Array(mod.HEAPU8.buffer,mod._k6_input(),8)[2]<=0)window.invalid=true;
      }
      return wait;
    };
    window.advance=dt=>{
      if(!window.drawOnce)throw Error('Missing frame callback');
      const draw=window.drawOnce;
      window.drawOnce=null;
      window.published=0;window.invalid=false;
      const before=inspectGame().ticks;
      draw(ms+=dt);
      return inspectGame().ticks-before;
    };
    window.press=down=>{
      const j=inspectGame().pad.jump;
      document.getElementById('jump').dispatchEvent(new PointerEvent(down?'pointerdown':'pointerup',{
        bubbles:true,cancelable:true,pointerType:'touch',pointerId:2,clientX:j.x,clientY:j.y
      }));
    };
    return state;
  },route.enter);
  assert.equal(start[0],'w1-c01a.act');
  const results=[];
  for(const hz of [60,90,120,144,30,'mixed']){
    const result=await page.evaluate(hz=>{
      const {ticks}=inspectGame();
      const schedule=hz==='mixed'?Array.from({length:50},()=>[8,10,15,11,32,28,24,5,7,20]).flat():
        Array.from({length:hz*4},()=>1000/hz);
      const start=ms,delays=[],steps=[0,0,0,0],draws=[0,0,0,0],ticksInFrame=[];
      let when=41.17,pending=0,missed=0,dirty=0,error=0,min=0,max=0;
      const duration=schedule.reduce((a,b)=>a+b,0);
      const pressTimes=[];
      Object.keys(counts).forEach(k=>counts[k]=0);
      for(const dt of schedule) {
        // Identical sub-frame tap times across refresh rates. A complete
        // touch can fit between callbacks. Match against the engine's Z bit.
        if(ms-start+dt>=when && when<duration-75){
          if(pending)missed++;
          press(true);press(false);pending=when;pressTimes.push(when);when+=137.13;
        }
        const shown=counts.blitFramebuffer||0;
        const n=advance(dt);
        steps[n]++;
        draws[(counts.blitFramebuffer||0)-shown]++;
        if(n){
          if(pending && window.published) {
            if(window.published!==1 || window.invalid)dirty++;
            delays.push(ms-start-pending);
            pending=0;
          } else if(window.published)error++;
          ticksInFrame.push(ms-start);
        }
        const skew=16*(inspectGame().ticks-ticks)-(ms-start);
        min=Math.min(min,skew);max=Math.max(max,skew);
      }
      const round=n=>Math.round(n*100)/100;
      const gaps=ticksInFrame.slice(1).map((v,i)=>v-ticksInFrame[i]);
      delays.sort((a,b)=>a-b);
      return {hz,frames:schedule.length,ticks:inspectGame().ticks-ticks,steps,draws,presses:pressTimes.length,
        missed:missed+!!pending,dirty,error,counts:{...counts},maxGap:round(Math.max(...gaps)),skew:[round(min),round(max)],
        mean:round(delays.reduce((a,b)=>a+b,0)/delays.length),p95:round(delays[Math.ceil(.95*delays.length)-1]),
        worst:round(Math.max(...delays)),stage:readGame('stageName')};
    },hz);
    console.log(result.hz,'Hz / ticks',result.ticks,'/ presents',result.counts.blitFramebuffer,
      '/ GL draws',(result.counts.drawArrays||0)+(result.counts.drawElements||0),'/ polls',result.counts.polls,'/ short taps',result.presses,
      '/ missed',result.missed,'/ avg p95 max ms',result.mean,result.p95,result.worst,'/ largest gap',result.maxGap);
    results.push(result);
    assert.equal(result.ticks,hz==='mixed'?500:250);
    assert.equal(result.missed+result.error+result.dirty,0);
    assert.equal(result.stage,start[0]);
    assert.ok(result.skew[0]>=-16.01 && result.skew[1]<=5.01);
    if(hz!=='mixed')assert.ok(result.maxGap<=Math.ceil(16*hz/1000)*1000/hz+.01);
  }
  const gamepad=await page.evaluate(()=>{
    const {pad}=inspectGame();
    let tapped=0,duplicate=0;
    counts.polls=0;
    for(let trial=0;trial<120;trial++){
      let seen=false;
      for(let raf=0;raf<5;raf++){
        button.pressed=raf===0;
        const n=advance(1000/120);
        if(n && (pad.last&16)){
          if(seen)duplicate++;
          else tapped++;
          seen=true;
        }
      }
    }
    return {hz:120,trials:120,tapped,duplicate,polls:counts.polls};
  });
  console.log('One-refresh standard gamepad pulses',JSON.stringify(gamepad));
  fs.writeFileSync(path.join(out,'pacing.json'),JSON.stringify({browser:browser.version(),results,gamepad},null,2));
  if(!process.env.K6_BASELINE) {
    assert.equal(gamepad.tapped,gamepad.trials);
    assert.equal(gamepad.duplicate,0);
    for(const row of results){
      assert.equal(row.draws[2]+row.draws[3],0);
      assert.equal(row.counts.polls,row.frames);
    }
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
