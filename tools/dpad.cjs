// Check the assembled gamepad, not a standalone CSS mock. Keep the game
// clock still between samples so input, pose and the original frame agree.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
const sequence=require('./level-one.json');
run(async({open,out,path,browser})=>{
  const page=await open({viewport:{width:844,height:390},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  await require('./touch-clock.cjs')(page);
  const ready=()=>page.waitForFunction(()=>window.inspectGame&&window.drawOnce);
  const tap=selector=>page.locator('#'+selector).tap();
  const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
  const padShot=name=>page.locator('#stick').screenshot({path:path.join(out,name+'.png')});
  const style=async mode=>{
    await tap('options');await page.selectOption('#padStyle',mode);await tap('resume');await ready();
  };
  await page.reload();await ready();await style('cross');
  assert.equal(await page.locator('#stick').getAttribute('aria-label'),'八方向十字键');
  await page.locator('#stick.modeled .rocker').waitFor();
  assert.ok(!await page.locator('.knob').isVisible());
  assert.equal((await page.evaluate(s=>playRoute(s),sequence.enter))[0],'w1-c01a.act');
  const cdp=await page.context().newCDPSession(page);
  const send=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
  const center=async selector=>{
    const b=await page.locator(selector).boundingBox();
    return {x:b.x+b.width/2,y:b.y+b.height/2,r:b.width/2};
  };
  let anchor=await center('#stick');
  const pos=(x,y)=>({x:anchor.x+x*anchor.r,y:anchor.y+y*anchor.r,id:7});
  const pose=async(mask,x,y)=>{
    await page.waitForFunction(n=>inspectGame().pad.held===n,mask,{timeout:3000});
    const expected=x||y ? 1+(Math.round(4*Math.atan2(-y,x)/Math.PI)+8)%8 : 0;
    await page.waitForFunction(()=>rocker.raf===0);
    // Compare the actual displayed pixels with the requested atlas cell.
    const s=await page.evaluate(expected=>{
      const view=document.querySelector('.rocker');
      const d=view.width,cell=document.createElement('canvas');
      cell.width=cell.height=d;
      cell.getContext('2d').drawImage(rocker.bitmap,expected%3*d,Math.floor(expected/3)*d,d,d,0,0,d,d);
      return [rocker.frame,view.toDataURL()===cell.toDataURL(),getComputedStyle(view).transform];
    },expected);
    assert.deepEqual(s,[expected,true,'none']);
    const b=await center('#stick');
    for(const k of ['x','y','r'])assert.ok(Math.abs(anchor[k]-b[k])<.05,'socket moved');
  };
  await pose(0,0,0);await shot('rest');await padShot('center');
  // Walk the renderer's physical samples independently of touch timing.
  // Include the half-size transitions so a packing error can't hide between holds.
  const checked=await page.evaluate(()=>{
    const d=rocker.canvas.width,ref=document.createElement('canvas');
    ref.width=ref.height=d;
    const ctx=ref.getContext('2d'),seen=new Set();
    for(let i=0;i<=32;i++){
      const a=((i-1)%8+(i>24?.5:0))*Math.PI/4;
      const r=i===0?0:i<=8?1:i<=16?.32:i<=24?.695:1;
      rocker.x=r*Math.cos(a);rocker.y=-r*Math.sin(a);rocker.paint();
      const k=i<9?i:i-9,w=i<9?d:d/2,n=i<9?3:4;
      ctx.clearRect(0,0,d,d);
      ctx.drawImage(rocker.bitmap,(i<9?0:3*d)+(k%n)*w,Math.floor(k/n)*w,w,w,0,0,d,d);
      const pixels=rocker.canvas.toDataURL();
      if(rocker.frame!==i||pixels!==ref.toDataURL())throw Error('Wrong D-pad pose '+i);
      seen.add(pixels);
    }
    rocker.x=rocker.y=0;rocker.paint();
    return seen.size;
  });
  assert.equal(checked,33);
  let first=true;
  for(const [x,y,mask,name] of [
    [1,0,2,'right'],[1,-1,6,'up-right'],[0,-1,4,'up'],[-1,-1,5,'up-left'],
    [-1,0,1,'left'],[-1,1,9,'down-left'],[0,1,8,'down'],[1,1,10,'down-right'],[1,0,2,'right']
  ]){
    await send(first?'touchStart':'touchMove',pos(x*(y?.45:.72),y*.68));first=false;
    await pose(mask,x,y);await padShot(name);
  }
  await send('touchMove',pos(0,0));await pose(0,0,0);await send('touchEnd');
  await send('touchStart',pos(.74,0));
  await page.evaluate(()=>playRoute('24'));
  const jump=await center('#jump');
  await send('touchStart',pos(.74,0),{x:jump.x,y:jump.y,id:8});
  await page.evaluate(()=>playRoute('16'));
  await pose(18,1,0);assert.equal(await page.evaluate(()=>inspectGame().pad.last),(1<<10)|18);
  assert.equal(await page.evaluate(()=>readGame('input.run > 0 && input.b3 == 0 && input.carry == 0 && input.attack == 0')),'true');
  await shot('jump');
  await send('touchCancel');await pose(0,0,0);
  await send('touchStart',pos(-.8,0));await send('touchMove',pos(.8,0));await send('touchEnd');
  await pose(0,0,0);
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>document.querySelector('#shell').classList.contains('portrait'));
  anchor=await center('#stick');
  await shot('portrait');
  await send('touchStart',pos(.48,.48));await pose(2,1,0);
  await send('touchMove',pos(.45,.67));await pose(10,1,1);
  await shot('portrait-diagonal');await send('touchEnd');await pose(0,0,0);
  await tap('rotate');anchor=await center('#stick');
  await send('touchStart',pos(0,.72));await pose(2,1,0);await send('touchEnd');
  await tap('rotate');anchor=await center('#stick');
  await page.keyboard.down('ArrowLeft');await pose(0,-1,0);
  await page.keyboard.down('ArrowUp');await pose(0,-1,-1);
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await pose(0,0,0);
  await page.keyboard.up('ArrowUp');await page.keyboard.up('ArrowLeft');
  await page.emulateMedia({reducedMotion:'reduce'});
  await send('touchStart',pos(-.8,0));await pose(1,-1,0);
  assert.equal(await page.evaluate(()=>rocker.duration),0);
  await send('touchEnd');await pose(0,0,0);
  await page.reload();await ready();await page.locator('#stick.modeled .rocker').waitFor();
  await style('stick');assert.ok(await page.locator('.knob').isVisible());
  assert.ok(!await page.locator('.rocker').isVisible());
  await page.reload();await ready();assert.ok(await page.locator('.knob').isVisible());
  console.log('PASS 33 distinct frames, 8 rendered directions at 13.5 degrees, fixed center, neutral, cancel, reversal, two thumbs, diagonals, rotation, keyboard, blur, reduced motion, persistence',browser.version());
}).catch(e=>{console.error(e);process.exitCode=1;});
