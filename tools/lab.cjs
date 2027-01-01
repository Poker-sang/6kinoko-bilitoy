const run=require('./harness.cjs');
// Test either loose development files or the fingerprinted development ZIP.
const path=require('node:path'),fs=require('node:fs');
const files=fs.readdirSync(path.resolve(__dirname,'../runtime-builds',process.env.K6_BUILD||'dev'));
function script(name){
  const file=files.find(f=>f===name+'.js') ||
    files.find(f=>f.startsWith(name+'.')&&/\.[a-f0-9]{16,32}\.js$/.test(f));
  if(!file)throw Error('Missing script '+name);
  return '<script src="./'+file+'"></script>';
}
const doc='<!DOCTYPE html><meta charset="utf-8"><link rel="icon" href="data:,"><style>*{margin:0}</style><canvas id="screen" width="640" height="480"></canvas>'+script('kinoko')+script('sound');
module.exports=async function lab(test){
  await run(async({open,out,path,fs,browser,errors})=>{
    const page=await open({viewport:{width:640,height:480}});
    await page.evaluate(async()=>{
      window.sound=new KinokoSound();
      window.mod=await Kinoko({canvas:document.getElementById('screen'),sound,onMessage:(e,t,x)=>console[e?'error':'log'](t,x),onSaved:(p,fs)=>console.log('SAVE',p,fs.stat(p).size)});
      sound.module=mod;
      window.read=(key,n)=>Array.from(new Int32Array(mod.HEAPU8.buffer,mod['_k6_'+key](),n));
      window.actors=()=>{
        const base=mod._k6_actors()>>>2;
        const heap=mod.HEAPF32;
        const [x,y,count]=heap.subarray(base,base+3);
        const list=[];
        for(let i=0;i<count;i++)list.push(Array.from(heap.subarray(base+3+i*9,base+12+i*9)));
        return {x,y,count,list};
      };
      window.inspect=code=>{
        const data=new TextEncoder().encode(code+'\0');
        if(data.length>=16384)throw Error('test buffer full');
        const ptr=mod._k6_scratch();
        mod.HEAPU8.set(data,ptr);
        return mod.UTF8ToString(mod._k6_inspect());
      };
      window.steps=(n,input=0)=>{
        for(let f=0;f<n;f++)if(mod._k6_frame(input)<0)throw Error('Game stopped');
      };
      document.body.onclick=()=>sound.unlock();
    });
    await page.mouse.click(50,50);
    const result=await page.evaluate(({fixed,batch})=>{
      const now=performance.now;
      if(fixed)performance.now=()=>12345; // initial RNG seed only
      if(batch){
        const step=window.steps;
        window.steps=(n,input=0)=>{
          while(n>0){
            const count=Math.min(n,3);n-=count;
            if(count>1)mod._k6_display_batch(1);
            try {step(count,input);}
            finally {
              if(count>1 && mod._k6_display_batch(0)<0)throw Error('Batch failed');
            }
          }
        };
      }
      try {return mod._k6_boot();}
      finally {if(fixed)performance.now=now;}
    },{fixed:!!process.env.K6_FIXED_SEED,batch:!!process.env.K6_BATCH});
    if(result)throw Error('Cannot boot');
    await page.evaluate(()=>mod.startMusicDownloads?.());
    const step=async(n,m=0)=>page.evaluate(([n,m])=>steps(n,m),[n,m]);
    const route=async seq=>{
      for(const p of seq.split(/\s+/))await step(...p.split(':').map(Number));
    };
    const vm=async s=>page.evaluate(x=>inspect(x),s);
    const shot=async name=>page.screenshot({path:path.join(out,name+'.png')});
    const actors=async()=>page.evaluate(()=>actors());
    const save=(name,data)=>fs.writeFileSync(path.join(out,name),typeof data==='string'?data:JSON.stringify(data));
    const list=async(expr='getroottable()')=>vm('local s="";foreach(k,v in '+expr+'){s+=k+"="+typeof v+"\\n";}return s;');
    await test({page,step,route,vm,shot,actors,save,list,out,path,fs,browser,errors});
  },doc);
};
if(require.main===module)module.exports(async({page,route,actors,shot,list,save,step})=>{
  await route('180 2:16 150 3:16 180');
  save('map.txt',await list());
  await step(3,128);await step(45);await shot('world-menu');
  await step(3,16);await step(30);
  await route('25:2 40 3:16 196');
  save('game.txt',await list());
  const a=await actors();save('actors.json',a);
  console.log(a.count,a.x,a.y,a.list.slice(0,3));
  await shot('stage');
}).catch(e=>{console.error(e);process.exitCode=1;});
