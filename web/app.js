(() => {
'use strict';
const store=new SaveStore();
const audio=new KinokoSound();
const layer=byId('layer'),dialog=byId('message'),settings=byId('prefs');
const credits=new Credits(settings,dismiss);
const extras=new GameExtras(store,settings,message,dismiss,slotProgress);
const editor=pad.editor=new LayoutEditor(settings,store);
const welcome=byId('welcome'),welcomeKey='6kinoko.web.welcome.v1';
function hasAcknowledged(){
  for(const key of ['localStorage','sessionStorage']){
    try {if(window[key].getItem(welcomeKey)==='1')return true;}catch(_){}
  }
  return false;
}
function startFromWelcome(){
  if(welcome.hidden||stopped)return;
  for(const key of ['localStorage','sessionStorage']){
    try {window[key].setItem(welcomeKey,'1');break;}catch(_){}
  }
  dismiss();
  storageWarning();
}
function storageWarning(){
  if(!store.persistent)toast('浏览器限制了存储，请手动导出进度',4200);
  else if(store.damaged)toast('本地备份无法读取，请尝试从设置恢复',4200);
}
const progress=byId('progress'),label=byId('loading');
const STEP=16,INPUT_LEAD=5,EPS=.01;
let mod,heapKeys=0,ready=false,stopped=false,frameId=0;
let previous=null,lastUpdate=null,elapsed=STEP,wait=0,ticks=0,tipId=0;
let frozen=false;
const background=new BackgroundPause({
  ready:()=>ready&&!stopped,
  shouldPause:()=>ticks>0 && layer.hidden,
  sleep(lost) {
    mod._k6_gpu_suspend(lost?1:0);
    audio.trim();
    rocker.suspend();
  },
  wake() {
    rocker.suspended=false;
    layout();
    return mod._k6_gpu_resume();
  },
  sync
});
const fullscreen=()=>!!(document.fullscreenElement||document.webkitFullscreenElement);
const active=()=>ready&&!frozen&&!stopped;
function icon(id,name,text) {
  const el=byId(id);
  el.querySelector('use').setAttribute('href','#i-'+name);
  el.setAttribute('aria-label',text);
  el.title=text;
}
function toast(text,delay=2100) {
  clearTimeout(tipId);
  const tip=byId('tip');
  tip.textContent=text;
  tip.hidden=false;
  tipId=setTimeout(()=>tip.hidden=true,delay);
}
function sync() {
  frozen=background.blocked||!layer.hidden;
  pad.clear();
  previous=lastUpdate=null;
  elapsed=STEP;
  if(ready)audio.pause(frozen||stopped);
  if(!active()) {cancelAnimationFrame(frameId);frameId=0;}
  else if(!frameId) frameId=requestAnimationFrame(draw);
}
function applyLanguage() {
  mod._k6_menu_language(({ja:0,zh:1,hant:2})[prefs.menuLanguage]);
}
function attachedMotor(){
  for(const device of gamepads()){
    const motor=gamepadMotor(device);
    if(motor)return motor;
  }
  return null;
}
function showMotors(){
  byId('rumble').parentElement.hidden=!attachedMotor();
}
function openSettings() {
  if(!layer.hidden || !ready || stopped)return;
  byId('menuLanguage').value=prefs.menuLanguage;
  for(const k of ['padSize','padStyle'])byId(k).value=prefs[k];
  for(const k of ['gamepad','autoRun','strictDown','slide','crisp','vibrate','rumble'])byId(k).checked=prefs[k];
  byId('vibrate').parentElement.hidden=typeof navigator.vibrate!=='function';
  showMotors();
  byId('scaleValue').textContent=prefs.padSize+'%';
  const slots=Object.keys(store.files).filter(n=>n.startsWith('marisa')).map(n=>n[6]).sort();
  byId('save-status').textContent=store.persistent ?
    (slots.length?'本地已有存档 '+slots.join('、'):'此浏览器还没有存档'):'仅保留到本页关闭，请及时导出';
  const downloads=byId('dat-downloads');
  downloads.replaceChildren();
  byId('export-dat').hidden=!slots.length;
  for(const slot of slots){
    const name='marisa'+slot+'.dat',button=document.createElement('button');
    button.textContent=slot;
    button.setAttribute('aria-label','导出 '+name);
    button.onclick=()=>{
      try{
        store.download(name,store.decode(store.files[name]));
        byId('note').textContent='已请求下载 '+name+'，请确认文件已保存。';
      }catch(_){byId('note').textContent='无法导出此槽位。';}
    };
    downloads.append(button);
  }
  byId('note').textContent='';
  layer.hidden=settings.hidden=false;
  dialog.hidden=true;
  sync();
  byId('scroll').scrollTop=0;
  byId('close').focus({preventScroll:true});
}
function dismiss() {
  extras.hide();
  editor.finish(false,false);
  credits.hide();
  layer.hidden=welcome.hidden=settings.hidden=dialog.hidden=true;
  document.activeElement?.blur();
  sync();
}
function message(title,body,action='继续游戏',fn=dismiss,cancel=null) {
  dialog.classList.remove('rewind-confirm');
  extras.hide();
  editor.finish(false,false);
  byId('dat-import').hidden=true;
  byId('dat-slots').replaceChildren();
  byId('accept').disabled=byId('cancel').disabled=false;
  byId('msg-title').textContent=title;
  byId('msg-body').textContent=body;
  byId('accept').textContent=action;
  byId('accept').onclick=fn;
  byId('cancel').hidden=!cancel;
  byId('cancel').onclick=cancel;
  credits.hide();
  layer.hidden=dialog.hidden=false;
  welcome.hidden=settings.hidden=true;
  sync();
  byId(cancel?'cancel':'accept').focus({preventScroll:true});
}
function stop(title,body) {
  if(stopped)return;
  stopped=true;
  byId('intermission').hidden=true;
  message(title,body,'重新载入',()=>location.reload());
}
function fail(error) {
  if(stopped)return;
  console.error(error);
  const reason=String(error?.message||error);
  let detail=reason.slice(0,220);
  if(location.protocol==='file:')detail='请通过项目的本地服务器打开，直接双击网页无法加载游戏资源。';
  else if(reason.includes('WebGL'))detail='请启用浏览器硬件加速，或换用支持 WebGL 2 的浏览器重新打开。';
  else if(/WebAssembly|compile|CompileError/i.test(reason))detail='请升级浏览器或手机系统 WebView，当前环境无法运行此 WebAssembly 模块。';
  stop('游戏加载或运行失败',detail);
}
function updateSound() {
  audio.mute(prefs.muted);
  icon('sound',prefs.muted?'silent':'sound',prefs.muted?'开启声音':'静音');
  byId('sound').setAttribute('aria-pressed',String(prefs.muted));
}
function updateAuto() {
  const on=prefs.autoRun;
  byId('auto').setAttribute('aria-checked',String(on));
  byId('auto').title=on?'自动奔跑已开启，点按切换为手动奔跑':'点按开启自动奔跑';
  byId('run').querySelector('b').textContent=on?'动作':'奔跑';
  byId('run').setAttribute('aria-label',on?'动作，按下攻击，按住搬运':'奔跑、攻击或搬运');
  byId('runHelp').textContent=on?
    '按黄色「动作」键攻击，按住可搬运，松手放开物品。想步行时，关闭自动奔跑。':
    '按住黄色「奔跑」键加速。和键盘 X 键一样，它也能攻击或搬运。';
  byId('autoRun').checked=on;
}
function userGesture(){
  if(!audio.ctx || audio.ctx.state!=='running')audio.unlock();
}
function updateFull() {
  icon('full',fullscreen()?'exit':'full',fullscreen()?'退出全屏':'全屏');
  layout();
}
async function toggleFull() {
  try {
    const target=document.documentElement;
    if(fullscreen()) await (document.exitFullscreen||document.webkitExitFullscreen).call(document);
    else if(target.requestFullscreen||target.webkitRequestFullscreen)
      await (target.requestFullscreen||target.webkitRequestFullscreen).call(target);
    else {toast('当前浏览器不支持全屏，可用旋转键横向游玩');return;}
    updateFull();
  } catch(_) {toast('当前页面未开放全屏，可用旋转键横向游玩');}
}
function draw(now) {
  frameId=0;
  if(!active())return;
  const dt=previous===null?0:now-previous;
  previous=now;
  // A long decode, orientation switch or a resumed tab must never inject a
  // burst of catch-up moves. A high refresh display still advances at 16 ms.
  elapsed+=dt>90?STEP:clamp(dt,0,STEP*3);
  try {
    // One browser snapshot per display, including high-refresh callbacks
    // without a tick. Each engine update still consumes its own key edges.
    pad.pollGamepad();
    // A fresh control edge can meet the current display if the next 16 ms
    // tick is very close. Keep the negative remainder: repeated presses can
    // never accumulate a lead. Use the normal display spacing while repaying
    // it, avoiding a 25 ms gap after an early update on a 120 Hz display.
    const since=lastUpdate===null?0:now-lastUpdate;
    const early=!wait && elapsed+EPS>=STEP-INPUT_LEAD && elapsed+EPS<STEP &&
      (since+EPS>=STEP || (pad.changed && since+EPS>=Math.max(STEP/2,STEP-dt)));
    const batch=elapsed+EPS>=STEP*2+wait;
    if(batch)mod._k6_display_batch(1);
    try {
      let steps=0;
      while((elapsed+EPS>=STEP+wait || (!steps && early)) && steps<3 && active()) {
        elapsed-=STEP+wait;
        lastUpdate=now;
        wait=mod._k6_frame(pad.sample(mod.HEAPU8,heapKeys,
          pad.needsPlaying && mod._k6_playing()));
        ticks++;steps++;
        if(wait<0) {
          stop('游戏已结束','已保存的进度会在下次打开时读取。');
          return;
        }
      }
      if(steps===3 && elapsed>=STEP)elapsed%=STEP;
    } finally {
      if(batch && mod._k6_display_batch(0)<0)throw Error('WebGL frame submission failed');
    }
    if(active())frameId=requestAnimationFrame(draw);
  } catch(error){fail(error);}
}
function eventAction(code,handler) {
  byId(code).addEventListener('click',e=>{
    handler(e);
    if(e.currentTarget===document.activeElement)e.currentTarget.blur();
  });
}
store.readPrefs(prefs);
updateAuto();
updateSound();
layout();
store.onChange=(name,saved)=>{
  if(!saved)toast('浏览器未能保存，请在设置中导出存档',4000);
  else if(name!=='keyconfig.dat'){
    toast('已保存 · '+name[6],1300);
    SaveStore.sync?.saved(name,store);
  }
};
eventAction('rotate',()=>{pad.rotated=!pad.rotated;layout();});
eventAction('full',toggleFull);
eventAction('sound',()=>{prefs.muted=!prefs.muted;updateSound();store.savePrefs(prefs);});
eventAction('options',openSettings);
eventAction('auto',()=>{
  if(!active())return;
  prefs.autoRun=!prefs.autoRun;
  pad.virtual=true;
  updateAuto();
  store.savePrefs(prefs);
  touchPulse(10);
});
eventAction('welcome-start',startFromWelcome);
eventAction('close',dismiss);
eventAction('resume',dismiss);
byId('menuLanguage').addEventListener('change',e=>{
  prefs.menuLanguage=e.target.value;
  applyLanguage();
  store.savePrefs(prefs);
});
for(const name of ['gamepad','autoRun','strictDown','slide','crisp','vibrate','rumble','padStyle','padSize']){
  byId(name).addEventListener('input',e=>{
    prefs[name]=name==='padSize'?Number(e.target.value):name==='padStyle'?e.target.value:e.target.checked;
    byId('scaleValue').textContent=prefs.padSize+'%';
    if(name==='vibrate'){
      const denied=prefs.vibrate && !touchPulse(12);
      byId('vibrationHint').textContent=denied?'浏览器未允许振动':'按键或换向时手机轻振';
      if(denied)prefs.vibrate=e.target.checked=false;
    }
    store.savePrefs(prefs);
    if(name==='rumble' && prefs.rumble)motorPulse(attachedMotor());
    if(name==='autoRun')updateAuto();
    layout();
  });
}
eventAction('backup',()=>{
  try { store.backup();byId('note').textContent='已请求下载备份，请确认文件已保存。'; }
  catch(e) {byId('note').textContent=e.message;}
});
function backToSaves(){
  dismiss();
  openSettings();
  byId('restore').scrollIntoView({block:'center'});
}
function slotProgress(entry){
  return entry.score.toLocaleString('zh-CN')+' 分'+
    (entry.clearCount>=0?' · 已过 '+entry.clearCount+' 关':'');
}
async function previewDat(file){
  if(file.size>131076)throw Error('文件过大，请选择原版槽位存档。');
  const entry=await store.readSlot(store.encode(new Uint8Array(await file.arrayBuffer())));
  const files=store.snapshot(),names=store.names.slice(0,3),current={};
  for(const name of names)if(files[name]){
    try{current[name]=slotProgress(await store.readSlot(files[name],name));}
    catch(_){current[name]='已有存档，进度无法读取';}
  }
  if(settings.hidden)return;
  let target=entry.filename;
  const slots=byId('dat-slots'),accept=byId('accept'),cancel=byId('cancel');
  const status=byId('dat-target');
  message('选择导入槽位','原档 '+entry.slot+' · '+slotProgress(entry),'确认导入',async()=>{
    const name=target;
    accept.disabled=cancel.disabled=true;
    for(const b of slots.children)b.disabled=true;
    try{
      const text=await store.transfer(entry,name);
      if(stopped||byId('dat-import').hidden)return;
      store.importSlot(name,files[name],text);
      location.reload();
    }catch(error){
      message('导入失败',error instanceof DOMException?'无法写入存档，请检查浏览器的存储空间。':error.message,'返回设置',backToSaves);
    }
  },backToSaves);
  byId('dat-import').hidden=false;
  byId('dat-warning').textContent=SaveStore.sync?.autoSync?
    '导入后重载并同步云端，未保存的进度会丢失。':'导入后将重新载入，未保存的进度会丢失。';
  function select(name){
    target=name;
    for(const b of slots.children)b.setAttribute('aria-pressed',String(b.dataset.slot===target[6]));
    status.classList.toggle('overwrite',!!files[name]);
    status.textContent=files[name]?'将覆盖 '+name[6]+' 槽 · '+current[name]:'将写入空槽位 '+name[6];
    accept.textContent=files[name]?'确认覆盖 '+name[6]:'导入到 '+name[6];
  }
  for(const name of names){
    const button=document.createElement('button'),detail=document.createElement('small');
    button.dataset.slot=button.textContent=name[6];
    detail.textContent=files[name]?'已有存档':'空槽位';
    button.append(detail);
    button.onclick=()=>select(name);
    slots.append(button);
  }
  select(target);
}
eventAction('restore',()=>byId('upload').click());
byId('upload').addEventListener('change',async e=>{
  const file=e.target.files?.[0];
  if(!file)return;
  e.target.value='';
  byId('note').textContent='';
  if(/\.dat$/i.test(file.name)){
    try{await previewDat(file);}
    catch(error){
      byId('note').textContent=error.constructor===Error?error.message:'无法读取 DAT，请检查存档是否完整。';
      byId('note').scrollIntoView({block:'nearest'});
    }
    return;
  }
  try {
    const files=await store.parse(file);
    const before=store.rawSlots();
    const names=Object.keys(files).map(n=>n==='keyconfig.dat'?'按键设置':'存档 '+n[6]);
    if(settings.hidden)return;
    message('导入备份','将替换'+names.join('、')+'，随后重新载入游戏。未保存的游玩进度会丢失。','确认导入',()=>{
      try {store.restore(files,'json',before);location.reload();}
      catch(error){message('导入失败',error.message);}
    },backToSaves);
  } catch(_) {byId('note').textContent='文件无法读取，请选择此游戏导出的完整 JSON 备份。';}
});
for(const event of ['gamepadconnected','gamepaddisconnected']){
  addEventListener(event,()=>{if(!settings.hidden)showMotors();});
}
addEventListener('resize',layout);
addEventListener('orientationchange',()=>{pad.rotated=false;layout();});
for(const name of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(name,updateFull);
addEventListener('blur',()=>{pad.clear(true);previous=lastUpdate=null;});
document.addEventListener('contextmenu',e=>{if(layer.hidden)e.preventDefault();});
document.addEventListener('dragstart',e=>e.preventDefault());
for(const [event,phase] of [['pointerdown','down'],['pointermove','move'],['pointerup','up'],['pointercancel','cancel'],['lostpointercapture','cancel']]) {
  document.addEventListener(event,e=>{
    if(phase==='down')userGesture();
    if(active())pad.pointer(e,phase);
  },{passive:false});
}
document.addEventListener('keydown',e=>{
  if(!e.repeat)userGesture();
  if(!welcome.hidden){
    if(e.code==='Escape')e.preventDefault();
    const start=e.code==='KeyZ'||(e.target===welcome&&['Enter','NumpadEnter','Space'].includes(e.code));
    if(start&&!e.repeat&&!e.ctrlKey&&!e.altKey&&!e.metaKey){
      e.preventDefault();
      startFromWelcome();
    }
    return;
  }
  if(e.code==='Escape' && !e.repeat) {
    if(!dialog.hidden){if(!byId('cancel').hidden)byId('cancel').click();return;}
    e.preventDefault();
    if(editor.editing)editor.finish(false);
    else if(extras.view)extras.back();
    else if(!credits.panel.hidden)credits.back();
    else if(settings.hidden)openSettings();else dismiss();
    return;
  }
  if(!active()||e.target.closest?.('button,input,select'))return;
  if(e.code==='KeyF' && !e.repeat && !e.ctrlKey && !e.altKey && !e.metaKey){toggleFull();return;}
  pad.key(e,true);
});
document.addEventListener('keyup',e=>{if(active())pad.key(e,false);});

async function boot() {
  if(location.protocol==='file:')throw Error('file:');
  if(typeof WebAssembly==='undefined')throw Error('WebAssembly');
  if(typeof Kinoko!=='function')throw Error('无法加载 kinoko.js，请检查部署包。');
  mod=await Kinoko({
    canvas:byId('screen'),sound:audio,
    onTransfer(loaded,total,retrying) {
      const pct=Math.floor(100*loaded/total);
      const width=pct+'%';
      if(progress.style.width!==width)progress.style.width=width;
      const text=pct===100?'正在启动':(retrying?'正在重试 ':'正在加载 ')+width;
      if(label.textContent!==text)label.textContent=text;
    },
    waitForNetwork(done,total){
      return new Promise(resolve=>{
        const retry=()=>{
          removeEventListener('online',retry);
          byId('accept').onclick=null;
          dismiss();
          resolve();
        };
        const status=done?'已保留 '+done+' / '+total+' 个文件。':'请检查网络连接。';
        message('下载中断',status+'\n请保持页面打开，联网后自动继续。','继续下载',retry);
        addEventListener('online',retry);
      });
    },
    onMusicWait(){if(!prefs.muted)toast('音乐下载暂时中断，游戏可继续',3200);},
    setStatus(text) {
      const match=/\((\d+)\/(\d+)\)/.exec(text);
      if(match) {
        const pct=clamp(Math.floor(100*Number(match[1])/Number(match[2])),0,100);
        progress.style.width=pct+'%';
        label.textContent=pct===100?'正在启动':'正在加载 '+pct+'%';
      }
    },
    onMessage(error,title,body){ if(error)fail(Error(title+' · '+body));else message(title,body); },
    onSaved(path,fs){store.commit(path,fs);},
    onAbort:fail
  });
  audio.module=mod;
  applyLanguage();
  // A deployment may supply a save provider. Finish any restore before
  // the engine sees its first file, never in the middle of a running game.
  if(SaveStore.sync)await SaveStore.sync.prepare(store,toast,openSettings);
  store.mount(mod.FS);
  if(mod._k6_boot())throw Error('无法启动游戏引擎，请确认数据文件完整并启用 WebGL 2。');
  heapKeys=mod._k6_keys();
  if(mod._k6_input) {
    // Only development builds expose this readback hook.
    window.inspectGame=()=>({mod,audio,pad,ticks,store,layout:pad.screen,frozen});
  }
  ready=true;
  byId('boot').hidden=true;
  mod.startMusicDownloads?.();
  // Pause before scheduling the first frame. A failed boot or visiting the
  // credits must never mark the introductory message as acknowledged.
  if(layer.hidden&&!hasAcknowledged()){
    if(!store.persistent){
      byId('welcome-backup').textContent='浏览器限制了本地保存，退出前请从设置导出存档。';
    }
    layer.hidden=welcome.hidden=false;
    welcome.focus({preventScroll:true});
  }
  background.update();
  sync();
  if(layer.hidden)storageWarning();
}
boot().catch(fail);
})();
