// Mock the standard Gamepad API in a disposable context. Verify the engine's
// own input publications, including release, absent API and permission denial.
const run=require('./harness.cjs');
const assert=require('node:assert/strict');
run(async({open,browser})=>{
  const page=await open({viewport:{width:1280,height:720},hasTouch:false});
  await page.waitForFunction(()=>window.inspectGame && inspectGame().ticks>30);
  await page.evaluate(()=>{
    window.testPad={connected:true,mapping:'standard',axes:[0,0],buttons:[]};
    Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[null,window.testPad]});
  });
  const check=async(axes,buttons,mask)=>{
    const tick=await page.evaluate(([axes,buttons])=>{
      const c=window.testPad;
      c.axes=axes;c.buttons=Array.from({length:16},(_,i)=>({pressed:buttons.includes(i)}));
      return inspectGame().ticks;
    },[axes,buttons]);
    await page.waitForFunction(t=>inspectGame().ticks>=t+3,tick);
    assert.deepEqual(await page.evaluate(()=>[inspectGame().pad.last,inspectGame().pad.virtual]),[mask,false]);
  };
  await check([.39,-.48],[],0);await check([.92,0],[0,1],50);
  await check([-.9,.77],[5],41);await check([0,-.9],[3],68);
  await check([0,0],[14,12,2],37);await check([0,0],[15,13,9],138);
  await page.evaluate(()=>{window.testPad.connected=false;});
  await check([1,1],[0,1],0);
  await page.evaluate(()=>Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>{throw new DOMException('Gamepad unavailable','SecurityError');}}));
  await check([1,1],[0,1],0);
  await page.keyboard.down('x');await page.keyboard.down('ArrowRight');
  await page.waitForFunction(()=>{
    const {mod}=inspectGame();const ptr=mod._k6_keys();
    return mod.HEAPU8[ptr+45] && mod.HEAPU8[ptr+205];
  });
  await page.keyboard.up('x');await page.keyboard.up('ArrowRight');
  console.log('PASS simulated standard gamepad, disconnect, policy denial and keyboard fallback',browser.version());
}).catch(e=>{console.error(e);process.exitCode=1;});
