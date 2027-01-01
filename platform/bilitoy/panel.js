// This file runs only in the optional Toy ZIP. Never infer a platform from
// the referrer or a query string. Startup can always fall back to local saves.
if(location.protocol!=='https:'||!/(^|\.)(bilibilitoy|bilibili)\.com$/i.test(location.hostname))return;
const settings=document.getElementById('prefs'),scroll=document.getElementById('scroll');
if(!settings||!scroll||typeof SaveStore!=='function')return;
const ui=document.createElement('details');
ui.id='toy-services';
ui.innerHTML=`
<summary><span>B 站服务</span><small>云存档 · 排行榜</small></summary>
<div class="toy-tabs">
  <button id="toy-cloud" aria-pressed="true">云存档</button>
  <button id="toy-rank" aria-pressed="false">总分榜</button>
</div>
<section id="toy-cloud-pane">
  <label class="toy-switch"><span>自动同步存档</span><input id="toy-auto" type="checkbox" role="switch" aria-describedby="toy-consent"></label>
  <p id="toy-consent">开启后，游戏存档和按键配置会同步到当前 B 站账号，用于跨设备继续游玩。可随时关闭。</p>
  <p id="toy-sync" role="status"></p>
  <button id="toy-resolve" class="primary" hidden>对比存档</button>
  <p id="toy-local"></p>
  <p id="toy-remote" hidden></p>
  <div class="actions"><button id="toy-upload">上传备份</button><button id="toy-download">从云端恢复</button></div>
</section>
<section id="toy-rank-pane" hidden>
  <p id="toy-score"></p>
  <p>按存档最高分排名，含导入进度。仅供娱乐。</p>
  <div class="actions"><button id="toy-list">查看总榜</button><button id="toy-mine">我的排名</button><button id="toy-submit">提交分数</button></div>
  <p id="toy-personal" hidden></p>
  <ol id="toy-entries" aria-label="总分前十名" hidden></ol>
</section>
<p id="toy-status" role="status" hidden></p>
<div id="toy-confirm" hidden>
  <p id="toy-review"></p>
  <div class="actions"><button id="toy-cancel">取消</button><button class="primary" id="toy-accept"></button></div>
</div>`;
scroll.prepend(ui);
const element=id=>ui.querySelector('#toy-'+id);
const put=(id,text)=>{const node=element(id);node.textContent=text;node.hidden=!text;};
const note=text=>put('status',text);
const fmt=n=>n.toLocaleString('zh-CN');
const names=files=>slotNames(files)||'暂无存档';
const date=t=>new Date(t).toLocaleString('zh-CN',{hour12:false});
const supported=()=>ui.open&&!settings.hidden;
let sdkPromise;
function loadSdk(){
  if(window.toy)return Promise.resolve(window.toy);
  if(!sdkPromise){
    sdkPromise=new Promise((resolve,reject)=>{
      const tag=document.createElement('script');
      tag.src='https://s1.hdslb.com/bfs/seed/toy/app/sdk/toy-sdk.js';
      tag.async=true;
      const timer=setTimeout(fail,10000);
      function fail(){
        clearTimeout(timer);
        tag.remove();
        sdkPromise=null;
        reject(cleanError('B 站服务暂时不可用，可继续游玩或导出本地存档。'));
      }
      tag.onerror=fail;
      tag.onload=()=>{
        if(!window.toy){fail();return;}
        clearTimeout(timer);
        resolve(window.toy);
      };
      document.head.appendChild(tag);
    });
  }
  return sdkPromise;
}
// The app's capsule and bottom interaction bar are not exposed by CSS env().
// Apply SDK insets in CSS pixels. The host layout maps all four sides through
// its own rotation and keeps the original 640 x 480 render target unchanged.
async function followContainer() {
  const sdk=await loadSdk();
  if(typeof sdk.getContainerState!=='function')return;
  const root=document.documentElement.style;
  let last='',revision=0;
  function apply(state) {
    const area=state?.safeArea;
    if(!area)return;
    const values=[area.top,area.right,area.bottom,area.left];
    if(!values.every(n=>Number.isFinite(n)&&n>=0)||
       area.top+area.bottom>=innerHeight||area.left+area.right>=innerWidth)return;
    revision++;
    const signature=values.join(',');
    if(signature===last)return;
    last=signature;
    ['t','r','b','l'].forEach((side,i)=>root.setProperty('--safe-'+side,values[i]+'px'));
    layout();
  }
  // A late initial response must not undo a newer rotation event.
  const update=async()=>{
    const id=++revision;
    try{
      const current=await sdk.getContainerState();
      if(id===revision)apply(current);
    }catch(_){ /* A normal browser has no Toy container. */ }
  };
  update();
  if(typeof sdk.onContainerChange==='function'){
    try{sdk.onContainerChange(apply);return;}catch(_){ /* Older host. */ }
  }
  let timer;
  window.addEventListener('resize',()=>{
    clearTimeout(timer);
    timer=setTimeout(update,120);
  });
}
followContainer().catch(()=>{}); // Local play remains available without the SDK.

let retryAfter=0,failures=0;
function waitText(){
  const n=Math.ceil((retryAfter-Date.now())/1000);
  return '请求较多，请在 '+Math.max(1,n)+' 秒后重试。';
}
async function request(method,call,active){
  const ticket=view;
  active??=()=>ticket===view&&supported();
  if(Date.now()<retryAfter)throw cleanError(waitText());
  const sdk=await loadSdk();
  if(typeof sdk[method]!=='function'||(typeof sdk.isSupport==='function'&&!await sdk.isSupport(method)))
    throw cleanError('当前 B 站环境不支持此功能。游戏与本地存档仍可用。');
  if(!active())throw cleanError('操作已取消。');
  const value=await call(sdk);
  failures=retryAfter=0;
  return value;
}
function describe(e){
  if(e?.code===307044||e?.type==='rate_limited'){
    retryAfter=Date.now()+Math.min(60000,2000*2**failures++);
    return waitText();
  }
  if(e?.type==='not_logged_in'||e?.type==='not_login')return '请先登录 B 站账号。';
  if(['user_denied','user_cancelled','denied'].includes(e?.type))return '已取消授权，未改动本地存档。';
  if(e?.type==='unsupported')return '此环境不支持 B 站服务。可继续使用本地存档。';
  return e?.display||'操作未完成，请检查连接后再试。';
}
let pending=null,busy=false,view=0,bestSent=-1,cloud,cloudRead=0;
const actions=['upload','download','list','mine','submit','accept','cancel','rank','cloud'];
function clearConfirm(){
  pending=null;
  element('confirm').hidden=true;
  element('review').textContent='';
}
function dismissServices(){
  view++;
  ui.open=false;
  clearConfirm();
  note('');
  // Don't leave player-specific information in a closed dialog.
  cloud=undefined;
  cloudRead=0;
  element('entries').replaceChildren();
  element('entries').hidden=true;
  element('list').textContent='查看总榜';
  put('personal','');
  put('remote','');
}
async function execute(task){
  if(busy||!supported())return;
  if(syncing){note('正在核对云存档，请稍后再试。');return;}
  const ticket=view;
  busy=true;
  for(const id of actions)element(id).disabled=true;
  element('auto').disabled=element('resolve').disabled=true;
  clearConfirm();
  note('正在处理…');
  let timer;
  try {
    const value=await Promise.race([
      task(()=>ticket===view&&supported()),
      new Promise((_,reject)=>{timer=setTimeout(()=>{
        if(ticket===view&&supported()){
          view++;clearConfirm();cloud=undefined;
          note('等待超时，请先查看云端或榜单状态。');
        }
        reject(cleanError('等待超时。'));
      },30000);})
    ]);
    if(ticket===view&&supported()){
      note(value||'');
      if(pending){
        element('confirm').hidden=false;
        element('confirm').scrollIntoView({block:'nearest'});
      }else if(value)element('status').scrollIntoView({block:'nearest'});
    }
  }catch(error){
    if(ticket===view&&supported()){
      note(describe(error));
      element('status').scrollIntoView({block:'nearest'});
    }
  }finally{
    clearTimeout(timer);
    busy=false;
    for(const id of actions)element(id).disabled=false;
    element('auto').disabled=element('resolve').disabled=false;
    if(reschedule) scheduleSync();
    if(ticket!==view&&supported()&&element('rank-pane').hidden)put('local','本机 · '+names(new SaveStore().files));
  }
}
// A phone can rotate after the confirmation has been rendered. Keep both
// decisions visible in the new viewport and let the player cancel safely.
function revealDecision(){
  if(pending&&supported())element('confirm').scrollIntoView({block:'nearest'});
}
window.addEventListener('resize',()=>{if(pending)requestAnimationFrame(revealDecision);});
function confirmAction(text,action,fn){
  put('review',text);
  element('accept').textContent=action;
  pending=fn;
}
function handle(id,task){element(id).onclick=()=>execute(task);}
element('accept').onclick=()=>{if(pending)execute(pending);};
element('cancel').onclick=()=>{clearConfirm();note('已取消。');};
async function showTab(rank){
  if(!supported()||busy)return;
  const ticket=++view;
  clearConfirm();note('');
  element('rank-pane').hidden=!rank;
  element('cloud-pane').hidden=rank;
  element('cloud').setAttribute('aria-pressed',String(!rank));
  element('rank').setAttribute('aria-pressed',String(rank));
  try {
    const store=localBackup();
    if(!rank){put('local','本机 · '+names(store.files));return;}
    put('score','正在读取已保存的分数…');
    const best=await bestSaved(store);
    if(view===ticket)put('score','本机最高 · '+fmt(best.score)+' 分（槽位 '+best.slot+'）');
  }catch(error){if(view===ticket)put(rank?'score':'local',describe(error));}
}
ui.addEventListener('toggle',()=>{
  if(ui.open)showTab(false);
  else dismissServices();
});
element('cloud').onclick=()=>showTab(false);
element('rank').onclick=()=>showTab(true);
new MutationObserver(()=>{if(settings.hidden&&ui.open)dismissServices();})
  .observe(settings,{attributes:true,attributeFilter:['hidden']});

function showCloud(entry){
  cloud=entry;cloudRead=Date.now();
  put('remote',entry?'云端 · '+names(entry.files)+' · '+date(entry.meta.date):'当前账号暂无云备份。');
}
async function fetchCloud(active){
  if(cloud!==undefined&&Date.now()-cloudRead<10000)return cloud;
  const data=await readRemote(active);
  if(active())showCloud(data);
  return data;
}
handle('upload',async active=>{
  const store=localBackup();
  if(!Object.keys(store.files).length)throw noFile();
  const before=await fetchCloud(active);
  if(!active())return;
  const packet=await encodeCloud(store,before?.meta.count,before);
  await decodeCloud(packet.values);
  if(!active())return;
  if(sameFiles(store.files,before?.files))return '本机和云端备份相同，无需上传。';
  const warning=before?'将整份覆盖 '+date(before.meta.date)+' 的云备份（'+names(before.files)+'）。':'';
  confirmAction('将'+names(store.files)+'备份到当前 B 站账号。'+warning,'确认上传',async stillOpen=>{
    if(JSON.stringify(localBackup().files)!==JSON.stringify(store.files))return '本机存档已变化，请重新选择。';
    const fresh=await checkRemote(before,stillOpen);
    const result=await uploadFiles(store,store.files,fresh,stillOpen);
    if(stillOpen())showCloud(result);
    acknowledge(store.files);
    denied=false;
    syncStatus(enabled?'已备份到云端。':disabledText);
    return '已备份到云端。';
  });
});
handle('download',async active=>{
  const local=localBackup();
  const backup=await fetchCloud(active);
  if(!active())return;
  if(!backup)return '尚无备份可恢复。';
  if(Object.entries(backup.files).every(([n,v])=>local.files[n]===v))return '对应的本地存档与云端相同。';
  confirmAction('使用 '+date(backup.meta.date)+' 的云备份替换本机'+names(backup.files)+'，保留其他槽位。将重新载入，未保存的进度会丢失。','确认恢复',async stillOpen=>{
    await checkRemote(backup,stillOpen);
    const current=localBackup();
    if(!stillOpen())return;
    if(JSON.stringify(current.files)!==JSON.stringify(local.files))return '本机存档已变化，请重新确认。';
    current.restore(backup.files,'cloud');
    adoptHistory(backup.files,backup,current.files);
    forgetPending(backup.files);
    location.reload();
  });
});
handle('list',async active=>{
  const list=await request('getRankList',sdk=>sdk.getRankList({board:1,period:'all',limit:10}));
  if(!active())return;
  if(!Array.isArray(list))throw cleanError('未能读取总榜，稍后可再试。');
  const listing=list.slice(0,10);
  const rows=element('entries');
  rows.replaceChildren();
  for(const item of listing){
    if(!Number.isInteger(item?.rank)||!Number.isInteger(item.score))continue;
    const li=document.createElement('li');
    for(const text of [String(item.rank),item.nickname||'玩家',fmt(item.score)]){
      const span=document.createElement('span');span.textContent=text;li.appendChild(span);
    }
    rows.appendChild(li);
  }
  rows.hidden=!rows.childElementCount;
  element('list').textContent='刷新总榜';
  if(rows.hidden)return '还没有上榜的分数。';
  rows.firstElementChild.scrollIntoView({block:'nearest'});
});
handle('mine',async active=>{
  const mine=await request('getMyRank',sdk=>sdk.getMyRank({board:1,period:'all'}));
  if(!active())return;
  if(typeof mine?.ranked!=='boolean')throw cleanError('无法读取个人排名。');
  if(mine.ranked)bestSent=Math.max(bestSent,mine.score);
  put('personal',mine.ranked?'我的总榜名次 · 第 '+mine.rank+' 名，'+fmt(mine.score)+' 分':'我还没有上榜。');
  element('personal').scrollIntoView({block:'nearest'});
});
handle('submit',async active=>{
  const best=await bestSaved(localBackup());
  if(!active())return;
  if(best.score<=bestSent)return '已记录不低于此分数的成绩，无需重复提交。';
  confirmAction('将槽位 '+best.slot+' 的 '+fmt(best.score)+' 分提交至 B 站总榜。榜上将显示你的 B 站昵称。只提交分数，不上传存档。','确认提交',async stillOpen=>{
    const current=await bestSaved(localBackup());
    if(!stillOpen())return;
    if(current.score!==best.score||current.slot!==best.slot)return '本地成绩已变化，请重新选择。';
    const result=await request('submitScore',sdk=>sdk.submitScore({board:1,score:current.score}));
    if(!Number.isInteger(result?.score))throw cleanError('未收到分数确认，请查询我的排名。');
    bestSent=Math.max(result.score,bestSent);
    if(stillOpen())put('personal','我的最高分 · '+fmt(result.score));
    return '已提交。榜单更新可能需要几秒。';
  });
});
