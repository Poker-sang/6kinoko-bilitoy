// In a temporary dev session, use the game's own crystal and attack callbacks.
// Only the fixture setup uses the script console. All actions come from the DOM.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
const route=require('./level-one.json');
run(async({open,path,out,fs})=>{
  const page=await open({viewport:{width:844,height:390},isMobile:true,hasTouch:true});
  await require('./touch-clock.cjs')(page);
  const start=async()=>{
    await page.reload();
    await page.waitForFunction(()=>window.inspectGame && window.drawOnce);
    if(process.env.K6_DPAD){
      await page.tap('#options');await page.selectOption('#padStyle','cross');await page.tap('#resume');
      await page.waitForFunction(()=>window.drawOnce);
    }
    assert.equal((await page.evaluate(s=>playRoute(s),route.enter))[0],'w1-c01a.act');
  };
  const read=s=>page.evaluate(s=>readGame(s),s);
  const shot=name=>page.screenshot({path:path.join(out,name+'.png')});
  const trace=[];
  const step=async(name,frames,gesture)=>{
    const state=await page.evaluate(([frames,gesture])=>{
      const {pad}=inspectGame();
      for(const event of gesture||[]){
        const [type,target='run']=event.split('/');
        const p=pad[target];
        document.getElementById(target).dispatchEvent(new PointerEvent('pointer'+type,{
          pointerId:17,pointerType:'touch',bubbles:true,cancelable:true,clientX:p.x,clientY:p.y
        }));
      }
      playRoute(frames);
      const [run,x,attack,carry,jump,vy]=readGame('input.run+" "+input.b3+" "+input.attack+" "+input.carry+" "+input.jump+" "+player.vy').split(' ').map(Number);
      return {run,x,attack,carry,jump,vy,holding:readGame('typeof player.user.hold'),ball:readGame('typeof player.user.ball')};
    },[frames,gesture]);
    trace.push({name,...state});
    assert.equal(state.attack,state.x,name+' attack');
    assert.equal(state.carry,state.x,name+' carry');
    return state;
  };

  await start();
  assert.equal(await read('typeof CreateActor(t_enemy.Init048b,player.x+50.0,player.y,1.0,{})'),'instance');
  const pass=await step('contact','2 24:2');
  assert.equal(pass.x,0);assert.ok(pass.run>=24);assert.equal(pass.holding,'null');
  await shot('pass');
  const pick=await step('pick','1:2',['down']);
  assert.equal(pick.x,1);assert.equal(pick.run,pass.run+1);assert.equal(pick.holding,'instance');
  assert.equal(await read('player.user.hold.user.name'),'item-crystal-b');
  await step('hold','2:2');
  const jump=await step('jump','9:2',['move/jump']);
  assert.equal(jump.x,12);assert.equal(jump.run,pick.run+11);assert.equal(jump.jump,9);
  assert.ok(jump.vy<0);assert.equal(jump.holding,'instance');
  await shot('carry-jump');
  const release=await step('release','1:2',['up/jump']);
  assert.equal(release.x,0);assert.equal(release.jump,0);
  assert.equal(release.run,jump.run+1);assert.equal(release.holding,'null');
  await step('flight','5:2');await shot('release');

  await start();
  await read('t_player.SetType.call(player,TYPE_MIKO)');
  assert.equal(await read('player.user.type==TYPE_MIKO'),'true');
  const silent=await step('no shot','5 20:2');
  assert.equal(silent.x,0);assert.ok(silent.run>=25);assert.equal(silent.ball,'null');
  const shotTap=await step('short tap','1:2',['down','up']);
  assert.equal(shotTap.x,1);assert.equal(shotTap.run,silent.run+1);assert.equal(shotTap.ball,'instance');
  const lift=await step('tap ended','1:2');
  assert.equal(lift.x,0);assert.equal(lift.run,shotTap.run+1);
  await shot('manual-shot');
  const cancelled=await step('cancelled','1:2',['down','cancel']);
  assert.equal(cancelled.x,0);assert.equal(cancelled.run,lift.run+1);
  const held=await step('automatic','3:2',['down']);
  await page.tap('#auto');
  const manual=await step('manual','1:2');
  assert.equal(manual.run,held.run+1);assert.equal(manual.x,4);
  await page.tap('#auto');
  const back=await step('automatic again','1:2');
  assert.equal(back.run,manual.run+1);assert.equal(back.x,5);
  await step('up','1',['up']);
  await page.tap('#options');await page.uncheck('#slide');await page.tap('#resume');
  const noSlide=await step('slide disabled','1',['down']);
  assert.equal(noSlide.x,1);
  const jumpOnly=await step('jump only','1',['move/jump']);
  assert.equal(jumpOnly.x,0);assert.equal(jumpOnly.jump,1);assert.equal(jumpOnly.run,noSlide.run+1);
  await step('done','1',['up/jump']);
  fs.writeFileSync(path.join(out,'actions.json'),JSON.stringify(trace,null,2));
  console.log('PASS Run independent of X/Attack/Carry, crystal contact, grab, slide jump, throw, Miko shot, tap, cancel and handoff');
}).catch(e=>{console.error(e);process.exitCode=1;});
