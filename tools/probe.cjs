const run=require('./harness.cjs');
const doc='<!DOCTYPE html><meta charset="utf-8"><link rel="icon" href="data:,"><style>*{margin:0}</style><canvas id="screen" width="640" height="480"></canvas><script src="./kinoko.js"></script><script src="./sound.js"></script>';
run(async({open,out,path,browser})=>{
  console.log(browser.version());
  const page=await open({viewport:{width:640,height:480}});
  await page.evaluate(async()=>{
    window.sound=new KinokoSound();
    window.mod=await Kinoko({canvas:document.getElementById('screen'),sound,
      onMessage:(e,t,x)=>console[e?'error':'log'](t,x),onSaved:(p,fs)=>console.log("save",p,fs.stat(p).size)});
    sound.module=mod;
    window.read=(key,n)=>Array.from(new Int32Array(mod.HEAPU8.buffer,mod['_k6_'+key](),n));
    document.body.onclick=()=>sound.unlock();
  });
  await page.mouse.click(80,80);
  console.log('boot',await page.evaluate(()=>{
    const t=performance.now(),result=mod._k6_boot();
    return {result,ms:performance.now()-t,bindings:read('binding',17),stats:read('memory',5),pcm:[...sound.voices.values()].reduce((n,v)=>n+v.size,0),files:mod.FS.readdir('/')};
  }));
  let count=0;
  const advance=async(n,mask=0)=>{
    let left=n;
    while(left>0) {
      const k=Math.min(left,15);left-=k;
      const stats=await page.evaluate(([k,mask])=>{
        for(let i=0;i<k;++i) {
          const r=mod._k6_frame(mask);
          if(r)console.log("response",r);
          if(r<0)throw Error('engine stopped at '+mod._k6_frame_count());
        }
        return [mod._k6_frame_count(),mod.HEAPU8.byteLength,sound.voices.size,sound.clips,sound.blocks,read('input',8)];
      },[k,mask]);
      if(!left)console.log('step',JSON.stringify(stats));
    }
    count+=n;
    await page.screenshot({path:path.join(out,'f'+count+'.png')});
  };
  for(const pair of (process.argv.slice(2).length?process.argv.slice(2):['1','40','80','140','2:16','30','4:16','80']))
    await advance(...pair.split(':').map(Number));
},doc).catch(e=>{console.error(e);process.exitCode=1;});
