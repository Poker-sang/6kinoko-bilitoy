// Use a real browser pointer stream, including moves on both sides of
// the threshold, then check the full range of adjustable control sizes.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
run(async({open,out,path,browser})=>{
  const page=await open({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  await page.waitForFunction(()=>window.inspectGame && inspectGame().ticks>10);
  const client=await page.context().newCDPSession(page);
  const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
  const send=async(type,x,y)=>client.send('Input.dispatchTouchEvent',{
    type,touchPoints:x===undefined?[]:[{id:1,x,y,radiusX:2,radiusY:2,force:.9}]});
  const tap=name=>page.locator('#'+name).tap();
  const move=async(x,y,mask,type='touchMove')=>{
    await send(type,x,y);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const state=await page.evaluate(()=>inspectGame().pad.held);
    assert.equal(state,mask,[type,x,y,mask,state].join(', '));
  };
  if(process.env.K6_DPAD){
    await tap('options');await page.selectOption('#padStyle','cross');await tap('resume');
    await page.locator('#stick.modeled .rocker').waitFor();
  }
  const {x,y,r}=await page.evaluate(()=>inspectGame().pad.anchor);
  for(const sign of [1,-1]){
    let first=true;
    const flag=sign===1?2:1;
    for(const [degrees,expected] of [[0,flag],[36,flag],[45,flag],[49,flag],[52,flag|8],[45,flag|8],[38,flag],[80,8],[90,8],[-36,flag|4],[-90,4]]){
      const angle=degrees*Math.PI/180;
      await move(x+sign*r*.85*Math.cos(angle),y+r*.85*Math.sin(angle),expected,first?'touchStart':'touchMove');
      first=false;
    }
    await send('touchEnd');
  }
  await move(x,y,0,'touchStart');
  await move(x,y+r*.23,0);
  await move(x,y+r*.38,8);
  await move(x,y+r*.22,8);
  await move(x,y+r*.14,0);
  await send('touchEnd');
  const pending=await page.evaluate(()=>{
    const c=inspectGame().pad;
    const e=(x,y)=>({pointerType:'touch',pointerId:11,target:document.getElementById('stick'),clientX:x,clientY:y});
    const {x,y,r}=c.anchor;
    c.pointer(e(x+r*.7,y),'down');c.pointer(e(x+r*.44,y+r*.7),'move');c.pointer(e(x+r*.7,y),'move');
    const m=c.sample(new Uint8Array(256),0,true);c.pointer(e(x+r*.7,y),'up');
    return m;
  });
  assert.equal(pending,(1<<10)|2);
  await tap('options');await page.uncheck('#strictDown');await tap('resume');
  await move(x+r*.51,y+r*.51,10,'touchStart');
  await send('touchEnd');
  await tap('options');await page.check('#strictDown');await tap('resume');
  console.log('PASS down, up, diagonals, both sides, distance, same-tick corrections, optional classic');
  const failures=[];
  for(const [width,height,top=0,right=0,bottom=0,left=0] of [
    [844,390],[844,390,0,47,21,47],[667,375],[568,320],[640,320],[480,270],[896,414],[915,412],[932,430,0,59,21,59],[1280,720],
    [320,480],[360,640],[375,667],[390,844],[393,852,59,0,34,0],[400,820],[412,915],[480,800],[490,820],[540,720],
    [768,1024],[820,1180],[1024,768],[1366,630],[1180,820],[800,800],[320,568,20,0,15,0]
  ]){
    await page.setViewportSize({width,height});
    const result=await page.evaluate(([top,right,bottom,left])=>{
      const d=document.documentElement.style;
      for(const [k,v] of Object.entries({'t':top,'r':right,'b':bottom,'l':left}))d.setProperty('--safe-'+k,v+'px');
      const failures=[];
      const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
      const box=id=>document.querySelector(id).getBoundingClientRect();
      const overlap=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>.8 &&
        Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>.8;
      for(let size=80;size<=120;size+=5){
        prefs.padSize=size;layout();
        const {pad}=inspectGame();
        const auto=box('#auto'),pause=box('#pause'),stick=box('#stick');
        const check=(bad,id)=>{if(bad)failures.push([size,id]);};
        const label=box('#auto b');
        check(label.height>24 || label.right>auto.right+1 || label.left<auto.left-1,'switch label overflow');
        check(auto.bottom>stick.top,'switch near stick');
        check(auto.y<top-1 || auto.x<left-1 || auto.right>innerWidth-right+1,'switch outside');
        for(const other of ['.brand','.system.left-system','.system.right-system','#pause','#display'])check(overlap(auto,box(other)),'switch over '+other);
        check(pause.bottom>stick.top+1,'pause-stick');
        check(Math.abs(pad.screen.w/pad.screen.h-4/3)>.00001,'aspect ratio');
        for(const i of ['jump','item','run','anchor']){
          const a=pad[i];
          check(a.x-a.r<left-1 || a.x+a.r>innerWidth-right+1 || a.y-a.r<top-1 || a.y+a.r>innerHeight-bottom+1,'outside '+i);
          for(const j of ['jump','item','run','anchor'])if(i<j){
            const b=pad[j];
            check(dist(a,b)<a.r+b.r-1,'overlap '+i+' '+j);
          }
          const s=pad.screen;
          check(Math.hypot(Math.max(0,s.x-a.x,a.x-s.x-s.w),Math.max(0,s.y-a.y,a.y-s.y-s.h))<a.r-1,'over game '+i);
        }
      }
      prefs.padSize=100;layout();
      return failures;
    },[top,right,bottom,left]);
    if(result.length)failures.push({width,height,issues:[...new Set(result.map(x=>x[1]))],first:result[0]});
    if([844,320,480,390,360,490,800,1024].includes(width))await shot('w'+width+'h'+height+'s'+top+right);
  }
  console.log('Layout issues',JSON.stringify(failures));
  assert.equal(failures.length,0);
  console.log('PASS 27 viewports at 9 sizes',browser.version());
}).catch(e=>{console.error(e);process.exitCode=1;});
