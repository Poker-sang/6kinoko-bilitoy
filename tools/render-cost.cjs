// Local comparison of the two ordinary offline bundles. Same browser,
// alternating order. This measures forced frame submission, not phone FPS.
const run=require('./harness.cjs');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const route=require('./level-one.json');
run(async({browser,out,path,fs,errors})=>{
  const entries=process.argv.slice(2).map(f=>path.resolve(f));
  assert.equal(entries.length,2,'Pass the previous and current offline HTML files');
  const all=[[],[]];
  const page=await browser.newPage({offline:true,hasTouch:true,viewport:{width:844,height:390},isMobile:true});
  await run.returning(page);
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
    const raf=requestAnimationFrame.bind(window);
    window.requestAnimationFrame=fn=>{
      if(fn.name!=='draw')return raf(fn);
      window.nextDraw=fn;
      return 15000000;
    };
    window.stamp=1000;
    window.tick=(n=1)=>{
      const frame=nextDraw;window.nextDraw=undefined;frame(stamp+=n*16);
    };
    let orig=performance.now.bind(performance);
    performance.now=()=>12345;window.resetTime=()=>performance.now=orig;
  });
  for(const variant of [0,1,1,0,0,1]){
    await page.goto(pathToFileURL(entries[variant]).href);
    await page.waitForFunction(()=>window.nextDraw);
    const report=await page.evaluate(async({enter})=>{
      resetTime();
      const gl=document.getElementById('screen').getContext('webgl2');
      const rgba=new Uint8Array(4);
      const sync=()=>{
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
        gl.readPixels(1,1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      };
      const touch=(down,id)=>{
        const box=document.getElementById(id),rect=box.getBoundingClientRect();
        box.dispatchEvent(new PointerEvent(down?'pointerdown':'pointerup',{
          pointerType:'touch',pointerId:id==='stick'?1:2,cancelable:true,bubbles:true,
          clientX:rect.x+rect.width*(id==='stick' ? .85 : .5),clientY:rect.y+rect.height/2
        }));
      };
      let held=0;
      for(const token of enter.split(' ')){
        const [n,m=0]=token.split(':').map(Number);
        for(const [bit,id] of [[2,'stick'],[16,'jump']])if((held^m)&bit)touch(!!(m&bit),id);
        held=m;for(let i=0;i<n;i++)tick();
      }
      for(let i=0;i<36;i++)tick();
      sync();
      const image=new Uint8Array(640*480*4);
      const fingerprint=async()=>{
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
        gl.readPixels(0,0,640,480,gl.RGBA,gl.UNSIGNED_BYTE,image);
        if(!image.some((x,i)=>i%4!==3 && x>60))throw Error('Empty screen');
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',image)),
          v=>v.toString(16).padStart(2,'0')).join('');
      };
      const before=await fingerprint();
      const times=[[],[],[]];
      let start;
      for(let cycle=0;cycle<10;cycle++)for(const count of [1,2,3]){
        start=performance.now();
        for(let j=0;j<48;j+=count)tick(count);
        sync();
        times[count-1].push(performance.now()-start);
      }
      return {before,after:await fingerprint(),times,alive:!!window.nextDraw&&document.getElementById('message').hidden,
        gl:gl.getParameter(gl.VERSION),canvas:[gl.drawingBufferWidth,gl.drawingBufferHeight]};
    },route);
    assert.ok(report.alive);
    if(all[0].length){
      assert.equal(report.before,all[0][0].before);
      assert.equal(report.after,all[0][0].after);
    }
    if(!all[variant].length)await page.screenshot({path:path.join(out,'end-'+variant+'.png')});
    all[variant].push(report);
    console.log(variant,report.times.map(a=>Math.round(a.reduce((s,x)=>s+x,0)/a.length)));
  }
  const summary=all.map(samples=>[0,1,2].map(k=>{
    const arr=samples.flatMap(row=>row.times[k]).sort((a,b)=>a-b);
    return {p50:+((arr[14]+arr[15])/2).toFixed(2),p90:+arr[26].toFixed(2),n:arr.length};
  }));
  fs.writeFileSync(path.join(out,'cost.json'),JSON.stringify({browser:browser.version(),summary,all},null,2));
  console.log(JSON.stringify(summary));
}).catch(e=>{console.error(e);process.exitCode=1;});
