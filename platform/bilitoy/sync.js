// This provider is installed by the optional ZIP only. The game owns the
// save points. Auto-replace only proven ancestors or an explicitly approved DAT.
const syncKey='6kinoko.toy.sync.v1',queueKey=syncKey+'.pending';
const slots=['marisaA.dat','marisaB.dat','marisaC.dat'];
let enabled=false,syncing=false,reschedule=false,conflict=false,denied=false;
let timer,prior={},notify=()=>{},pauseForReview,retryCount=0;
const changes={};
try {enabled=localStorage.getItem(syncKey)!=='off';}catch(_){enabled=false;}
element('auto').checked=enabled;
const sameFiles=(a,b)=>!!a&&!!b&&Object.keys(a).length===Object.keys(b).length&&
  Object.keys(a).every(k=>a[k]===b[k]);
const hasPending=()=>slots.some(k=>changes[k]);
function syncStatus(text,attention=false){
  put('sync',text);
  conflict=attention;
  element('resolve').hidden=!attention;
}
function saveQueue(){
  try{
    if(hasPending())localStorage.setItem(queueKey,JSON.stringify(changes));
    else localStorage.removeItem(queueKey);
  }catch(_){ /* The local game save takes priority over retry metadata. */ }
}
function forgetPending(files){
  for(const k of slots)if(files[k])delete changes[k];
  saveQueue();
}
function acknowledge(files){
  for(const k of slots){
    const entry=changes[k];
    if(!entry||!files[k])continue;
    if(files[k]===entry.after)delete changes[k];
    else entry.before=files[k]; // A second save finished while the first was in flight.
  }
  saveQueue();
}
function readRemote(active){
  return request('getCloudStorage',sdk=>sdk.getCloudStorage(cloudKeys),active).then(decodeCloud);
}
const changed=()=>cleanError('存档已变化，请重新核对。');
function assertLocal(files){
  if(!sameFiles(localBackup().files,files))throw changed();
}
async function checkRemote(before,active){
  cloud=undefined;
  const fresh=await readRemote(active);
  if(!active()||fresh?.meta.sha256!==before?.meta.sha256)throw changed();
  return fresh;
}
async function uploadFiles(local,files,before,active){
  const packet=await encodeCloud({id:local.id,files},before?.meta.count,before);
  const result=await decodeCloud(packet.values);
  await request('setCloudStorage',sdk=>{
    assertLocal(local.files);
    return sdk.setCloudStorage(packet.values);
  },active);
  cloud=undefined;
  return result;
}
function bounded(task,ms){
  let active=true,alarm;
  return Promise.race([task(()=>active),new Promise((_,reject)=>{
    alarm=setTimeout(()=>reject(cleanError('云端连接超时。')),ms);
  })]).finally(()=>{active=false;clearTimeout(alarm);});
}
function offline(){
  if(!navigator.onLine)throw cleanError('当前离线。');
}
function failure(e){
  const reason=describe(e);
  denied=['user_denied','user_cancelled','denied','not_logged_in','not_login','unsupported'].includes(e?.type);
  const waiting=hasPending()?'进度已留在本机。':'';
  syncStatus(waiting+reason,conflict);
  if(hasPending()){
    notify('已保存到本机 · 云端未同步',3200);
    if(!denied&&navigator.onLine&&retryAfter>Date.now()&&retryCount++<2)
      scheduleSync(retryAfter-Date.now()+150);
  }
}

function savedAt(line){
  const t=line?.[0]?.date;
  if(!t)return '';
  const d=new Date(t),two=n=>String(n).padStart(2,'0');
  return d.getFullYear()+'/'+two(d.getMonth()+1)+'/'+two(d.getDate())+' '+two(d.getHours())+':'+two(d.getMinutes())+':'+two(d.getSeconds());
}
async function choose(local,remote,keys,atBoot){
  const popup=document.createElement('dialog');
  popup.id='toy-choice';
  popup.setAttribute('aria-labelledby','toy-choice-title');
  popup.innerHTML=`
    <h2 id="toy-choice-title">选择要保留的进度</h2>
    <p>无法确认哪份是后续进度，请逐项选择。其他槽位会保留。</p>
    <div class="toy-choices"></div>
    <p class="toy-choice-info"></p>
    <div class="actions"><button id="toy-later">稍后处理</button>
      <button id="toy-apply" class="primary" disabled>确认同步</button></div>`;
  const selected={};
  for(const key of keys){
    const row=document.createElement('fieldset');
    const legend=document.createElement('legend');
    legend.textContent='槽位 '+key[6];
    row.appendChild(legend);
    for(const [label,files] of [['本机',local.files],['云端',remote.files]]){
      const entry=await readSlot(local,key,files[key]);
      const button=document.createElement('button');
      button.type='button';
      button.dataset.source=label==='本机'?'local':'cloud';
      button.setAttribute('aria-pressed','false');
      const progress=entry.clearCount>=0?'已过 '+fmt(entry.clearCount)+' 关':'';
      const stamp=savedAt((files===local.files?localHistory:remote.history)?.[key]);
      for(const text of [label,fmt(entry.score)+' 分',progress,'存档 '+fmt(entry.saveCount)+' 次',stamp].filter(Boolean)){
        const part=document.createElement('span');
        if(text===stamp)part.className='toy-time';
        part.textContent=text;
        button.appendChild(part);
      }
      button.onclick=()=>{
        for(const b of row.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b===button));
        selected[key]=files[key];
        popup.querySelector('#toy-apply').disabled=!keys.every(k=>selected[k]);
      };
      row.appendChild(button);
    }
    popup.querySelector('.toy-choices').appendChild(row);
  }
  popup.querySelector('.toy-choice-info').textContent='云备份于 '+date(remote.meta.date)+
    '。确认后将用所选进度覆盖另一份。'+(atBoot?'':'使用云端进度会重载，未保存的进度会丢失。');
  if(!atBoot&&!supported())return null;
  document.body.appendChild(popup);
  // The game has not mounted its DATs yet, or is paused in settings.
  // Escape and the back gesture must never double as an overwrite.
  popup.onkeydown=e=>e.stopPropagation();
  try{
    const result=new Promise(resolve=>{
      popup.oncancel=e=>{e.preventDefault();resolve(null);};
      popup.querySelector('#toy-later').onclick=()=>resolve(null);
      popup.querySelector('#toy-apply').onclick=()=>resolve(selected);
    });
    popup.showModal();
    popup.querySelector('#toy-later').focus({preventScroll:true});
    return await result;
  }finally{popup.remove();}
}

function restore(local,files,host){
  assertLocal(local.files);
  local.restore(files,'cloud');
  if(host)host.files={...files};
}
async function reconcile(local,remote,host,review){
  let here=local.files,there=remote?.files||{};
  const {up,down,conflicts:keys}=await compareSlots(here,remote);
  assertLocal(here);
  const incoming=Object.keys(down),outgoing=Object.keys(up);
  // Apply proven changes per slot. An unresolved B must not block a safe A.
  // Only mount downloads during boot. A running VM keeps its original branch
  // until reload, so a later local save is never attributed to an unseen DAT.
  if(host&&incoming.length){
    const merged={...here,...down};
    if(!here['keyconfig.dat']&&there['keyconfig.dat'])merged['keyconfig.dat']=there['keyconfig.dat'];
    restore(local,merged,host);
    adoptHistory(merged,remote,here);
    local=localBackup();
    here=local.files;
  }else adoptHistory(here,remote,here);
  for(const k of slots)if(here[k]===there[k]||down[k])delete changes[k];
  saveQueue();
  if(outgoing.length){
    const merged={...there,...up};
    if(here['keyconfig.dat']&&!there['keyconfig.dat'])merged['keyconfig.dat']=here['keyconfig.dat'];
    remote=await bounded(async active=>{
      // Startup uses a prefetch from before Wasm initialization. Recheck
      // before replacing it in case another device saved during loading.
      const fresh=host?await checkRemote(remote,active):remote;
      return uploadFiles(local,merged,fresh,active);
    },host?3500:9000);
    there=remote.files;
    acknowledge(up);
  }
  if(keys.length){
    syncStatus('本机与云端有不同进度，已暂停覆盖。',true);
    if(!host&&!review){
      // Reuse the host pause, including its input release and audio handling.
      // Never replace an open import, welcome screen or background prompt.
      if(!document.hidden&&document.getElementById('layer').hidden&&
         document.getElementById('intermission').hidden){
        pauseForReview();
        if(!settings.hidden)ui.open=true;
      }
      if(!supported()){
        notify('存档有冲突 · 请在设置中对比进度',4200);
        return;
      }
    }
    const selected=await choose(local,remote,keys,!!host);
    if(!selected)return;
    const merged={...there,...here,...down,...selected};
    // After a choice keep the game paused until the write completes. A
    // player who resumes during the network check must not be reloaded.
    const ticket=view;
    await bounded(async active=>{
      const current=()=>active()&&(host||ticket===view&&supported());
      const fresh=await checkRemote(remote,current);
      assertLocal(here);
      if(!sameFiles(merged,there))await uploadFiles(local,merged,fresh,current);
      if(!current())return;
      const reload=!sameFiles(merged,here);
      if(reload){
        restore(local,merged,host);
        adoptHistory(merged,remote,here);
      }
      forgetPending(merged);
      syncStatus('所选进度已同步。');
      if(!host&&reload)location.reload();
    },9000);
    return;
  }
  if(incoming.length){
    const labels=incoming.map(k=>k[6]).join('、');
    syncStatus(host?'已从云端同步槽位 '+labels+'。':'云端槽位 '+labels+' 有后续进度，下次启动时自动读取。');
    if(!host)notify('云端有新进度，下次启动时读取',3000);
  }else if(outgoing.length||!host){
    syncStatus('已同步到云端。');
    if(!host)notify('已保存 · 云端已同步',1800);
  }else syncStatus(remote?'已核对云端存档。':'下次在游戏内存档后将自动上传。');
}

function scheduleSync(delay=240){
  clearTimeout(timer);
  reschedule=false;
  if(!enabled||denied||conflict||!hasPending())return;
  timer=setTimeout(()=>syncNow(false),delay);
}
async function syncNow(review){
  if(!enabled||(!review&&(denied||conflict||!hasPending())))return;
  if(syncing||busy||pending){reschedule=true;return;}
  reschedule=false;
  syncing=true;
  element('auto').disabled=true;
  element('resolve').disabled=true;
  try{
    offline();
    const local=localBackup();
    for(const k of slots){
      if(changes[k]&&local.files[k]!==changes[k].after)throw changed();
    }
    const remote=await bounded(readRemote,6500);
    assertLocal(local.files);
    if(review&&!supported())return;
    await reconcile(local,remote,null,review);
  }catch(e){failure(e);}
  finally{
    syncing=false;
    element('auto').disabled=false;
    element('resolve').disabled=false;
    if(reschedule)scheduleSync();
  }
}

const disabledText='仅使用本机存档，仍可手动上传或恢复。';
element('auto').onchange=()=>{
  enabled=element('auto').checked;
  denied=false;
  try{localStorage.setItem(syncKey,enabled?'on':'off');}catch(_){}
  if(!enabled){
    clearTimeout(timer);
    for(const k of slots)delete changes[k];
    saveQueue();
    syncStatus(disabledText);
  }else{
    syncStatus('游戏内存档后自动上传，下次启动时检查云端。');
  }
};
element('resolve').onclick=()=>syncNow(true);
window.addEventListener('online',()=>scheduleSync(100));
element('cancel').addEventListener('click',()=>{if(reschedule)scheduleSync();});
ui.addEventListener('toggle',()=>{if(!ui.open&&reschedule)scheduleSync();});

// Overlap the SDK read with WebAssembly loading. A slow response can only
// produce a value, never a late restore after the startup deadline.
function startRead(){
  if(!enabled)return null;
  try{
    localBackup();
    offline();
    return bounded(readRemote,10000).then(remote=>({remote}),error=>({error}));
  }catch(error){return Promise.resolve({error});}
}
const firstRead=startRead();
SaveStore.sync={
  async prepare(store,toast,openSettings){
    notify=toast;
    pauseForReview=openSettings;
    try{
      const local=localBackup();
      if(!sameFiles(local.files,store.files))throw changed();
      try{
        const saved=enabled?JSON.parse(localStorage.getItem(queueKey)||'{}'):{};
        for(const k of slots)if(saved[k]?.after&&saved[k].after===local.files[k])changes[k]=saved[k];
      }catch(_){ /* A missing queue cannot authorize an overwrite. */ }
      await initHistory(local.files);
      if(!enabled){syncStatus(disabledText);return;}
      document.getElementById('loading').textContent='正在检查云存档…';
      const result=await bounded(()=>firstRead,3500);
      if(result.error)throw result.error;
      assertLocal(local.files);
      await reconcile(local,result.remote,store,false);
    }catch(e){failure(e);}
    finally{
      prior={...store.files};
      if(store.persistent)document.getElementById('welcome-backup').textContent=enabled
        ?'存档后自动同步到 B 站。离线时请留好本机备份。'
        :'看到「已保存」再退出。可在设置的「B 站服务」里开启云存档。';
    }
  },
  get autoSync(){return enabled;},
  imported(name,before,after){
    if(!enabled)return;
    if(syncing||busy)throw cleanError('正在同步，请稍后再导入。');
    // Persist synchronously before reload. Retain other slots' pending writes,
    // including saves made in another tab while the picker was open.
    const queue=JSON.parse(localStorage.getItem(queueKey)||'{}');
    if(!queue||typeof queue!=='object'||Array.isArray(queue))throw cleanError('无法读取同步记录。');
    const importId=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
    queue[name]={before,after,date:Date.now(),importId};
    localStorage.setItem(queueKey,JSON.stringify(queue));
  },
  saved(name,store){
    if(!slots.includes(name))return;
    const before=prior[name],after=store.files[name];
    prior[name]=after;
    if(!after||before===after)return;
    const date=Date.now();
    recordVersion(name,before,after,date);
    if(!enabled)return;
    if(!changes[name])changes[name]={before,after,date};
    else Object.assign(changes[name],{after,date});
    saveQueue();
    retryCount=0;
    if(conflict){notify('本机已保存 · 请在设置中对比云存档',3800);return;}
    if(denied){notify('本机已保存 · B 站服务不可用',3200);return;}
    syncStatus('已保存到本机，等待上传。');
    scheduleSync();
  }
};
