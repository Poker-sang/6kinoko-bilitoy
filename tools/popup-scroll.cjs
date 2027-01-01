// Exercise the real panel markup and controls without a game, SDK or user data.
const {chromium}=require('playwright-core');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=file=>fs.readFileSync(path.resolve(__dirname,'..',file),'utf8');
async function check(browser,width,height,rotated,inset){
  const page=await browser.newPage({isMobile:true,hasTouch:true,viewport:rotated?{width:height,height:width}:{width,height}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>r.abort());
  await page.setContent(read('web/index.html').replace(/<script[\s\S]*?<\/script>|<link[^>]*>/g,''));
  await page.addStyleTag({content:read('web/shell.css')+read('platform/bilitoy/panel.css')});
  for(const f of ['dpad.js','controls.js'])await page.addScriptTag({content:read('web/'+f)});
  const services=read('platform/bilitoy/panel.js').split('ui.innerHTML=`')[1].split('`;')[0];
  await page.evaluate(({rotated,inset,services})=>{
    for(const side of rotated?['l','r']:['t','b'])document.documentElement.style.setProperty('--safe-'+side,inset+'px');
    pad.rotated=rotated;
    layout();
    byId('boot').hidden=true;
    byId('layer').hidden=byId('prefs').hidden=false;
    const ui=document.createElement('details');
    ui.id='toy-services';ui.innerHTML=services;
    byId('scroll').prepend(ui);
    window.taps=0;
    byId('show-guide').onclick=()=>window.taps++;
  },{rotated,inset,services});
  const cdp=await page.context().newCDPSession(page);
  const top=sel=>page.locator(sel).evaluate(el=>el.scrollTop);
  async function swipe(sel,dy,dx=0){
    const b=await page.locator(sel).boundingBox();
    const x=b.x+b.width/2,y=b.y+b.height/2;
    const event=(type,v)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{
      x:x+(rotated?dy:dx)*v,y:y+(rotated?dx:-dy)*v
    }]});
    await event('touchStart',0);
    for(let i=1;i<=6;i++)await event('touchMove',i/6);
    await event('touchEnd');
    await page.waitForTimeout(170);
  }
  console.log(width,height,rotated?'rotated':'native','usable',height-2*inset);
  await swipe('#show-guide',65);
  assert.ok(await top('#scroll')>20,'swipe starting on button');
  assert.equal(await page.evaluate(()=>window.taps),0);
  for(let i=0;i<8;i++){
    if(await page.locator('#scroll').evaluate(s=>s.scrollHeight-s.clientHeight-s.scrollTop<=1))break;
    await swipe('#scroll',105);
  }
  assert.ok(await page.locator('#scroll').evaluate(s=>s.scrollHeight-s.clientHeight-s.scrollTop<=1),'reach bottom');
  await swipe('#scroll',-72);
  assert.ok(await page.locator('#scroll').evaluate(s=>s.scrollHeight-s.clientHeight-s.scrollTop>10),'return from bottom');
  await page.waitForTimeout(650);
  await page.locator('#scroll').evaluate(s=>s.scrollTop=0);
  await page.locator('#show-guide').tap();
  assert.equal(await page.evaluate(()=>window.taps),1);
  await page.locator('#toy-services summary').tap();
  assert.ok(await page.locator('#toy-services').evaluate(s=>s.open));
  await swipe('#toy-cloud',67);
  assert.ok(await top('#scroll')>15,'swipe starting in Toy services');
  await page.waitForTimeout(720);
  // Dragging across a switch scrolls without changing its value. A tap
  // must still toggle it, and a horizontal drag must adjust the slider.
  const center=sel=>page.locator(sel).evaluate(el=>el.scrollIntoView({block:'center'}));
  await center('#strictDown');
  const toggle=page.locator('#strictDown'),initial=await toggle.isChecked();
  await swipe('#strictDown',58);
  assert.equal(await toggle.isChecked(),initial);
  await page.waitForTimeout(720);
  await center('#strictDown');
  await toggle.tap();
  assert.notEqual(await toggle.isChecked(),initial);
  await center('#padSize');
  const size=page.locator('#padSize'),value=await size.inputValue();
  const offset=await top('#scroll');
  await swipe('#padSize',0,50);
  assert.notEqual(await size.inputValue(),value);
  assert.equal(await top('#scroll'),offset);
  if(rotated){
    const after=await size.inputValue();
    await swipe('#padSize',52);
    assert.equal(await size.inputValue(),after);
    assert.ok(await top('#scroll')>offset,'vertical drag on slider');
  }
  await page.evaluate(()=>{byId('prefs').hidden=true;byId('welcome').hidden=false;});
  const overflow=await page.locator('.welcome-body').evaluate(el=>el.scrollHeight-el.clientHeight);
  if(overflow>1){
    await swipe('.welcome-body',56);
    assert.ok(await top('.welcome-body')>0,'first visit scroll');
  }
  assert.ok(await page.locator('#welcome-start').evaluate(b=>{
    const r=b.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;
  }));
  console.log('PASS settings, actions, Toy, welcome overflow',overflow);
  assert.deepEqual(errors,[]);
  await page.close();
}
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.K6_EDGE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
  try{
    for(const rotated of [false,true]){
      await check(browser,568,260,rotated,26);
      await check(browser,740,320,rotated,34);
      await check(browser,844,390,rotated,0);
    }
    await check(browser,390,844,false,48);
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
