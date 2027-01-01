// Exercise every intermediate pointer position. Jumping straight from one
// button centre to the other skips the gap on wide, short landscape screens.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
const route=require('./level-one.json');
run(async({open,out,path,fs})=>{
  const page=await open({viewport:{width:1080,height:400},hasTouch:true,isMobile:true});
  await require('./touch-clock.cjs')(page);
  await page.reload();
  await page.waitForFunction(()=>window.inspectGame && window.drawOnce);
  const tap=id=>page.tap('#'+id);
  if(process.env.K6_DPAD){
    await tap('options');await page.selectOption('#padStyle','cross');await tap('resume');
    await page.waitForFunction(()=>window.drawOnce);
  }
  assert.equal((await page.evaluate(s=>playRoute(s),route.enter))[0],'w1-c01a.act');
  const read=expr=>page.evaluate(e=>readGame(e),expr);
  assert.equal(await read('typeof CreateActor(t_enemy.Init048b,player.x+50.0,player.y,1.0,{})'),'instance');
  await page.evaluate(()=>playRoute('2 24:2'));
  assert.equal(await read('typeof player.user.hold'),'null');
  const client=await page.context().newCDPSession(page);
  const [a,b]=await page.evaluate(()=>[inspectGame().pad.run,inspectGame().pad.jump]);
  const track=[];
  const touch=async(type,t)=>{
    const x=a.x+(b.x-a.x)*t,y=a.y+(b.y-a.y)*t;
    await client.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{id:17,x,y}]});
    const sample=await page.evaluate(()=>{
      tick();
      const [x,carry,jump,held,vy]=readGame('input.b3+" "+input.carry+" "+input.jump+" "+typeof player.user.hold+" "+player.vy').split(' ');
      return {x:+x,carry:+carry,jump:+jump,held,vy:+vy};
    });
    track.push({t,...sample});
  };
  await touch('touchStart',0);
  for(let n=1;n<=16;n++)await touch('touchMove',n/16);
  await page.screenshot({path:path.join(out,'jump.png')});
  for(let n=15;n>=0;n--)await touch('touchMove',n/16);
  await touch('touchEnd',0);
  fs.writeFileSync(path.join(out,'slide.json'),JSON.stringify(track,null,2));
  const dropped=track.slice(0,-1).findIndex(row=>!row.carry||row.held!=='instance');
  console.log('First interrupted sample',dropped,'middle',track[8],'jump',track[16]);
  assert.equal(dropped,-1,'Crystal dropped during a continuous slide');
  for(const [i,row] of track.slice(0,-1).entries()){
    assert.equal(row.x,i+1);assert.equal(row.carry,row.x);
  }
  assert.ok(track[16].jump>0 && track[16].vy<0);
  assert.equal(track[32].jump,0);
  assert.equal(track.at(-1).carry,0);assert.equal(track.at(-1).held,'null');

  // Check paths with mild thumb curvature, both run modes and every button
  // size. This part samples the controller only; no engine time passes.
  let paths=0;
  for(const [width,height,rotate] of [[1080,400],[1080,432],[1366,630],[1440,640],
    [844,390],[667,375],[480,270],[320,568],[390,844],[400,1080,true]]){
    await page.setViewportSize({width,height});
    const result=await page.evaluate(rotated=>{
      const {pad}=inspectGame();
      pad.rotated=rotated;
      const heap=new Uint8Array(256);
      const failures=[];
      let paths=0;
      for(const auto of [true,false])for(let size=80;size<=120;size+=5){
        prefs.padSize=size;prefs.autoRun=auto;layout();
        const a=pad.run,b=pad.jump,dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
        const send=(phase,t,bow=0)=>{
          const x=a.x+t*dx-dy/len*bow,y=a.y+t*dy+dx/len*bow;
          pad.pointer({pointerId:9,pointerType:'touch',target:document.getElementById('run'),
            clientX:rotated?innerWidth-y:x,clientY:rotated?x:y},phase);
          return pad.sample(heap,0,true)&(32|16);
        };
        const check=(ok,label)=>{if(!ok && failures.length<4)failures.push({size,auto,label});};
        for(const offset of [-.65,0,.65]){
          check(send('down',0)===32,'start');
          for(let i=1;i<=32;i++){
            const t=i/32;
            const mask=send('move',t,4*t*(1-t)*a.r*offset);
            check((mask&32)!==0,'outbound '+i);
            if(i===32)check(mask===48,'jump');
          }
          for(let i=31;i>=0;i--){
            const t=i/32;
            const mask=send('move',t,4*t*(1-t)*a.r*offset);
            check((mask&32)!==0,'return '+i);
            if(!i)check(mask===32,'back on yellow');
          }
          check(send('up',0)===0,'release');paths++;
        }
        send('down',0);
        check(send('move',.5,Math.max(a.r,b.r)+40)===0,'outside both buttons');
        check(send('move',1)===16,'re-entry through jump after release');
        check(send('cancel',1)===0,'cancel');
        if(len/2>Math.max(a.r,b.r)+8){
          check(send('down',.5)===0,'empty gap cannot start an action');
          send('up',.5);
        }
        prefs.slide=false;
        send('down',0);
        check(send('move',1)===16,'disabled');
        send('up',1);prefs.slide=true;
      }
      return {paths,failures};
    },!!rotate);
    assert.deepEqual(result.failures,[],width+'x'+height+' '+JSON.stringify(result.failures));
    paths+=result.paths;
  }
  // A saved layout can put another key on the way to Jump. A finger
  // already bound to the yellow button must not press or release that key.
  await page.setViewportSize({width:1080,height:400});
  const custom=await page.evaluate(()=>{
    const {pad}=inspectGame();
    pad.rotated=false;prefs.padSize=100;prefs.autoRun=false;
    pad.editor.saved.landscape={
      run:{u:.68,v:.7,size:65},item:{u:.79,v:.7},jump:{u:.93,v:.7,size:145}
    };
    layout();
    const {run:a,jump:b,item:c}=pad,heap=new Uint8Array(256);
    const send=(phase,x,y)=>{
      pad.pointer({pointerId:10,pointerType:'touch',target:document.getElementById('run'),
        clientX:x,clientY:y},phase);
      return pad.sample(heap,0,true);
    };
    const keys=[send('down',a.x,a.y)];
    for(let i=1;i<=40;i++)keys.push(send('move',a.x+(b.x-a.x)*i/40,a.y+(b.y-a.y)*i/40));
    const cancelled=send('cancel',b.x,b.y);
    const item=send('down',c.x,c.y);
    send('up',c.x,c.y);
    return {keys,cancelled,item,centres:[a.x,c.x,b.x]};
  });
  assert.deepEqual(custom.centres.map(Math.round),[734,853,1004]);
  assert.equal(custom.item,64);assert.equal(custom.cancelled,0);
  assert.equal(custom.keys.at(-1),48);
  assert.deepEqual(custom.keys.filter(mask=>mask!==32 && mask!==48),[]);
  console.log('PASS continuous crystal carry with browser touch events,',paths,'controller paths, custom layout, cancellation and opt-out');
}).catch(e=>{console.error(e);process.exitCode=1;});
