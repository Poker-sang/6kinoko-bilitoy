// Check commands, not the felt strength of a particular phone or controller.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
run(async({open,browser,fs,out,path})=>{
  const page=await open({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
  await require('./touch-clock.cjs')(page);
  await page.addInitScript(()=>{
    window.pulses=[];window.motors=[];
    Object.defineProperty(navigator,'vibrate',{configurable:true,value:ms=>{pulses.push(ms);return true;}});
    window.controllers=[null,1,2].map(index=>index && ({
      index,connected:true,mapping:'standard',buttons:[{pressed:false}],axes:[0,0],
      vibrationActuator:{effects:['dual-rumble'],playEffect:(type,args)=>{
        motors.push({index,type,...args});return Promise.resolve('complete');
      }}
    }));
    Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>controllers});
  });
  const ready=()=>page.waitForFunction(()=>window.inspectGame&&window.drawOnce);
  const tap=id=>page.locator('#'+id).tap();
  await page.reload();await ready();
  await tap('jump');
  await page.evaluate(()=>tick());
  assert.deepEqual(await page.evaluate(()=>[pulses,motors]),[[],[]]);
  await tap('options');
  await page.locator('#padStyle').selectOption('cross');
  await page.check('#vibrate');await page.check('#rumble');
  assert.equal(await page.locator('#vibrate').evaluate(e=>e.parentElement.textContent),'触摸振动按键或换向时手机轻振');
  assert.equal(await page.locator('#rumble').evaluate(e=>e.parentElement.textContent),'外接手柄振动蓝牙或 USB 手柄');
  await page.screenshot({path:path.join(out,'settings.png')});
  await tap('resume');
  assert.deepEqual(await page.evaluate(()=>[pulses,motors.map(m=>m.index)]),[[12],[1]]);
  await page.reload();await ready();
  const result=await page.evaluate(()=>{
    const pad=inspectGame().pad;
    const events=[];
    const a=pad.anchor;
    const click=(type,x,y,id='stick',pid=1)=>{
      const c=id==='stick'?a:pad[id];
      document.getElementById(id).dispatchEvent(new PointerEvent('pointer'+type,{
        pointerType:'touch',pointerId:pid,bubbles:true,cancelable:true,
        clientX:c.x+x*c.r,clientY:c.y+y*c.r
      }));
      events.push([pad.held,pulses.length]);
    };
    let time=100;
    const realNow=performance.now.bind(performance);
    performance.now=()=>time;
    click('down',0,0);       // dead zone
    click('move',.8,0);      // contact
    time+=80;
    click('move',.81,.05);   // hold
    click('move',.6,-.6);    // roll to a diagonal
    time+=10;
    click('move',0,-.8);     // suppress chatter
    time+=80;
    click('move',0,-.82);    // no deferred buzz
    click('move',0,0);
    click('move',-.76,0);    // new throw
    click('down',0,0,'jump',2);
    click('up',0,0,'jump',2);
    click('up',-.76,0);
    time+=80;
    click('down',.7,0);
    click('cancel',0,0);
    time+=80;
    prefs.padStyle='stick';
    click('down',.75,0);
    click('up',.75,0);
    time+=80;
    click('down',0,0,'run');
    click('move',0,0,'jump');
    click('up',0,0,'jump');
    performance.now=realNow;
    return {pulses,events,rumble:prefs.rumble};
  });
  assert.deepEqual(result.events.slice(0,12),[[0,0],[2,1],[2,1],[6,2],[4,2],[4,2],[0,2],[1,3],[17,4],[1,4],[0,4],[2,5]]);
  assert.deepEqual(result.pulses,[12,7,12,10,12,7,10,8]);
  assert.ok(result.rumble);
  const real=await page.evaluate(()=>{
    const {pad}=inspectGame();
    tick();
    const [_,left,right]=controllers;
    right.buttons[0].pressed=true;tick();tick();tick();
    right.buttons[0].pressed=false;tick();
    left.axes[0]=.8;tick();tick();
    left.axes[0]=0;tick();
    left.vibrationActuator.playEffect=()=>Promise.reject(Error('no permission'));
    left.buttons[0].pressed=true;tick();
    const held=pad.last;
    left.connected=false;tick();
    Object.defineProperty(navigator,'vibrate',{configurable:true,value:()=>{throw Error('blocked');}});
    const j=pad.jump;
    pad.pointer({target:document.getElementById('jump'),pointerId:9,pointerType:'touch',clientX:j.x,clientY:j.y},'down');
    tick();
    const jumping=pad.last;
    pad.clear(true);tick();
    return {motors,held,jumping,after:pad.last};
  });
  assert.deepEqual(real.motors.map(m=>[m.index,m.type,m.duration,m.strongMagnitude]),[[2,'dual-rumble',32,0],[1,'dual-rumble',20,0]]);
  assert.equal(real.held&16,16);assert.equal(real.jumping&16,16);assert.equal(real.after,0);
  await tap('options');
  await page.uncheck('#vibrate');
  await tap('vibrate');
  assert.equal(await page.isChecked('#vibrate'),false);
  assert.match(await page.locator('#vibrationHint').textContent(),/未允许/);
  await tap('resume');
  await page.evaluate(()=>{
    controllers[2].connected=false;
    Object.defineProperty(navigator,'vibrate',{configurable:true,value:undefined});
  });
  await tap('options');
  assert.equal(await page.isVisible('#vibrate'),false);
  assert.equal(await page.isVisible('#rumble'),false);
  fs.writeFileSync(path.join(out,'commands.json'),JSON.stringify({result,real},null,2));
  console.log('PASS optional vibration, contact, diagonal, chatter, neutral, simultaneous jump, slide, two controllers, denial and absence',browser.version());
}).catch(e=>{console.error(e);process.exitCode=1;});
