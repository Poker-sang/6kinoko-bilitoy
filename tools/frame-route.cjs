// Compare single-step rendering against 1/2/3-step displays with the same
// input at each tick. Fix only the initial browser time used by the game's RNG.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
const route=require('./level-one.json');
run(async({open,browser,out,path,fs})=>{
  const page=await open({viewport:{width:844,height:390},hasTouch:true,isMobile:true});
  await require('./touch-clock.cjs')(page);
  await page.addInitScript(()=>{
    const real=performance.now.bind(performance);
    performance.now=()=>12345;
    window.realTime=()=>{performance.now=real;};
  });
  const single=!!process.env.K6_SINGLE;
  await page.reload();
  await page.waitForFunction(()=>window.inspectGame&&window.drawOnce);
  await page.evaluate(()=>realTime());
  const start=await page.evaluate(seq=>playRoute(seq),route.enter);
  assert.equal(start[0],'w1-c01a.act');
  await page.evaluate(()=>{
    const {mod,pad}=inspectGame(),frame=mod._k6_frame;
    const gl=document.getElementById('screen').getContext('webgl2');
    const stats=window.stats={presents:0,vertices:0,indexBytes:0,draws:0,indexed:0};
    const blit=gl.blitFramebuffer.bind(gl),data=gl.bufferData.bind(gl);
    gl.blitFramebuffer=(...args)=>{stats.presents++;return blit(...args);};
    gl.bufferData=(target,src,usage,offset,size)=>{
      const bytes=typeof src==='number'?src:size?size*src.BYTES_PER_ELEMENT:src.byteLength;
      if(target===gl.ARRAY_BUFFER)stats.vertices+=bytes;else stats.indexBytes+=bytes;
      return offset===undefined?data(target,src,usage):data(target,src,usage,offset,size);
    };
    for(const name of ['drawArrays','drawElements']){
      const draw=gl[name].bind(gl);
      gl[name]=(...args)=>{
        stats.draws++;
        if(name==='drawElements')stats.indexed++;
        return draw(...args);
      };
    }
    const hash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
      n=>n.toString(16).padStart(2,'0')).join('');
    let steps=[],stamp=1000+timelineMs,at=0;
    const rgba=new Uint8Array(640*480*4);
    mod._k6_frame=(...args)=>{
      // Snapshot the mask before hashing. The Promise can finish after
      // later ticks have already changed pad.last (e.g. at the goal).
      const last=pad.last;
      const wait=frame(...args),p=mod._k6_actors(),count=mod.HEAPF32[(p>>>2)+2];
      const actors=hash(mod.HEAPU8.slice(p,p+(3+9*count)*4));
      const keys=Array.from(new Int32Array(mod.HEAPU8.buffer,mod._k6_input(),8));
      steps.push(actors.then(digest=>[args[0],last,...keys,count,digest]));
      if(wait)throw Error('Unexpected wait in level: '+wait);
      return wait;
    };
    const advance=n=>{
      const draw=window.drawOnce;
      window.drawOnce=null;draw(stamp+=16*n);
    };
    const cadence=[1,2,3,2,2,1,3,3,1,2];
    window.segment=async(token,single)=>{
      const [frames,mask]=token.split(':').map(Number);
      playRoute('0:'+mask);
      const pixels=[],n0=inspectGame().ticks;
      for(let left=frames;left>0;){
        const n=Math.min(cadence[at++%cadence.length],left);
        const shown=stats.presents;
        if(single)for(let i=0;i<n;i++)advance(1);
        else advance(n);
        if(stats.presents-shown!==(single?n:1))throw Error('Unexpected display count at '+inspectGame().ticks);
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
        gl.readPixels(0,0,640,480,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
        pixels.push(hash(rgba));
        left-=n;
      }
      const sample={token,delta:inspectGame().ticks-n0,actors:await Promise.all(steps),
        pixels:await Promise.all(pixels),score:readGame('score'),life:readGame('life'),star:readGame('star'),
        stage:readGame('stageName'),time:readGame('time')};
      steps=[];
      return sample;
    };
  });
  const samples=[];
  for(const token of route.play.split(' ')){
    const result=await page.evaluate(([item,single])=>segment(item,single),[token,single]);
    assert.equal(result.delta,Number(token.split(':')[0]));
    assert.equal(result.actors.length,result.delta);
    for(const [mask,last,...input] of result.actors){
      assert.equal(mask,last);
      assert.equal(mask&32,0,'Touch auto-run sent a yellow button press');
      assert.equal(input[5],0,'Legacy X reached game scripts without a press');
    }
    samples.push(result);
  }
  const stats=await page.evaluate(()=>window.stats);
  const report={single,stats,samples};
  fs.writeFileSync(path.join(out,'frames.json'),JSON.stringify(report));
  const last=samples.at(-1);
  console.log('Snapshot',browser.version(),samples.reduce((s,r)=>s+r.delta,0),'ticks',
    samples.reduce((s,r)=>s+r.pixels.length,0),'images',last.stage,last.life,last.star,last.score,JSON.stringify(stats));
  assert.equal(last.life,'5');
  if(process.env.K6_COMPARE){
    const reference=JSON.parse(fs.readFileSync(path.resolve(out,'..',process.env.K6_COMPARE,'frames.json')));
    assert.equal(reference.samples.length,samples.length);
    for(const [i,r] of samples.entries()){
      const v=reference.samples[i],label='segment '+i+' '+r.token;
      assert.deepEqual(r.actors,v.actors,'Actor or input difference in '+label);
      assert.deepEqual(r.pixels,v.pixels,'Image difference in '+label);
      assert.deepEqual(r,v,'Clock or result difference in '+label);
    }
    console.log('PASS actor, camera, key states, score, game clock and full screen pixel hashes');
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
