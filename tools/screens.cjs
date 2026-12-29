const run=require('./harness.cjs');
run(async({open,path,out})=>{
  const page=await open({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1});
  await page.waitForFunction(()=>window.inspectGame && inspectGame().ticks>30,null,{timeout:14000});
  const shot=async name=>page.screenshot({path:path.join(out,name+'.png')});
  await shot('intro');
  const tap=id=>page.locator('#'+id).tap();
  await page.waitForFunction(()=>inspectGame().ticks>=200);
  await tap('jump');
  await page.waitForFunction(()=>inspectGame().ticks>=343);
  await shot('portrait');
  console.log('boot',await page.evaluate(()=>[inspectGame().ticks,inspectGame().audio.ctx?.state,inspectGame().audio.blocks,inspectGame().audio.clips]));
  await tap('rotate');
  await shot('rotated');
  await tap('rotate');
  await tap('options');await shot('settings');await tap('resume');
  for(const [width,height] of [[844,390],[667,375],[568,320],[1024,768],[1280,720],[320,480],[768,1024],[1366,630]]){
    await page.setViewportSize({width,height});
    await page.waitForFunction(w=>document.getElementById('shell').offsetWidth===w,width);
    await shot('size'+width);
    console.log(width,await page.evaluate(()=>Object.values(inspectGame().layout)));
  }
}).catch(e=>{console.error(e);process.exitCode=1;});
