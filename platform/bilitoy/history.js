// The DAT is the identity of a save, independent of device and wall clock.
// A compact first-parent chain: entry i+1 is the parent of i. The final
// entry has no known parent. A common ancestor alone never selects a side.
const historyKey='6kinoko.toy.sync.v1.history',maxVersions=128;
let localHistory={},historyReady=Promise.resolve();
const fingerprint=text=>checksum(Uint8Array.from(atob(text),c=>c.charCodeAt(0)));
const unknownVersion=sha256=>({sha256,date:0});
const validImport=id=>typeof id==='string'&&/^[0-9a-f]{32}$/.test(id);

async function checkedHistory(files,raw){
  const result={};
  for(const k of slots){
    const line=raw?.[k];
    if(!files[k]||!Array.isArray(line)||!line.length||line.length>maxVersions)continue;
    const seen=new Set();
    if(!line.every(v=>{
      if(typeof v?.sha256!=='string'||!/^[0-9a-f]{64}$/.test(v.sha256)||seen.has(v.sha256)||
         !Number.isSafeInteger(v.date)||v.date<0||v.date>8640000000000000)return false;
      if(v.importId!==undefined&&!validImport(v.importId))return false;
      seen.add(v.sha256);
      return true;
    }))continue;
    if(line[0].sha256!==await fingerprint(files[k]))continue;
    result[k]=line.map(({sha256,date,importId})=>importId?{sha256,date,importId}:{sha256,date});
  }
  return result;
}
function persistHistory(){
  try{localStorage.setItem(historyKey,JSON.stringify(localHistory));}
  catch(_){ /* A missing sidecar must never prevent a DAT from being saved. */ }
}
function extend(line,head,parent,date){
  const base=line?.[0]?.sha256===parent?line:[unknownVersion(parent)];
  // A byte-for-byte return to an earlier snapshot must not create a cycle.
  const repeat=base.findIndex(v=>v.sha256===head);
  if(repeat>=0)return base.slice(repeat);
  return [{sha256:head,date},...base.slice(0,maxVersions-1)];
}
async function versionAfter(line,k,before,after,date){
  const head=await fingerprint(after);
  if(before){
    // A new game can reuse the same filename. A reset counter vetoes a
    // link, but an increasing counter can never establish one on its own.
    const store=new SaveStore();
    const old=await readSlot(store,k,before),next=await readSlot(store,k,after);
    if(next.saveCount>old.saveCount)return extend(line,head,await fingerprint(before),date);
  }
  return [{sha256:head,date}];
}
async function initHistory(files){
  let stored;
  try{stored=JSON.parse(localStorage.getItem(historyKey)||'{}');}catch(_){}
  localHistory=await checkedHistory(files,stored);
  // The previous release kept exact before/after bytes for pending uploads.
  // They also bridge a tab closed between a local write and its async hash.
  for(const k of slots){
    const pending=changes[k];
    if(!pending||pending.after!==files[k])continue;
    const date=Number.isSafeInteger(pending.date)&&pending.date>0?pending.date:0;
    // An import is an independent snapshot, even with a higher save counter.
    // Keep any subsequent ordinary saves that already have a verified chain.
    if(validImport(pending.importId)){
      if(!localHistory[k])localHistory[k]=[{sha256:await fingerprint(files[k]),date,importId:pending.importId}];
      continue;
    }
    if(!pending.before||localHistory[k])continue;
    try{
      const last=await checkedHistory({[k]:pending.before},stored);
      localHistory[k]=await versionAfter(last[k],k,pending.before,files[k],date);
    }catch(_){ /* Unreadable legacy metadata cannot establish a parent. */ }
  }
}
function recordVersion(k,before,after,date){
  // Preserve write order even if digest promises complete out of order.
  historyReady=historyReady.then(async()=>{
    localHistory[k]=await versionAfter(localHistory[k],k,before,after,date);
    persistHistory();
  }).catch(()=>{delete localHistory[k];});
}
function matchingLine(a,b,head){
  const left=a?.[0]?.sha256===head?a:null;
  const right=b?.[0]?.sha256===head?b:null;
  if(!left||!right)return left||right||[unknownVersion(head)];
  // When the DATs match, retain a known import boundary over an old branch.
  if(right[0].importId||left[0].importId)return right[0].importId?right:left;
  // Never splice incompatible histories just because the current bytes match.
  const longer=left.length>=right.length?left:right,shorter=longer===left?right:left;
  const fork=shorter.findIndex((v,i)=>v.sha256!==longer[i].sha256||v.importId!==longer[i].importId);
  return fork<0?longer:longer.slice(0,fork);
}
async function historyFor(files,remote){
  await historyReady;
  const result={};
  for(const k of slots)if(files[k]){
    const head=await fingerprint(files[k]);
    result[k]=matchingLine(localHistory[k],remote?.history?.[k],head);
  }
  return result;
}
function adoptHistory(files,remote,previous){
  for(const k of slots){
    if(!files[k]||files[k]!==remote?.files[k])continue;
    const line=remote.history?.[k];
    if(line)localHistory[k]=matchingLine(localHistory[k],line,line[0].sha256);
    else if(files[k]!==previous[k])delete localHistory[k];
  }
  persistHistory();
}
function packHistory(store,history,budget){
  const base={format:store.id,files:store.files};
  const bare=JSON.stringify(base);
  if(bare.length>budget)throw cleanError('备份超过 48 KiB，请使用设置中的导出功能。');
  // Trim oldest parents fairly across slots before sacrificing any DAT.
  const lines=Object.entries(history);
  if(!lines.length)return bare;
  let best=bare,lo=1,hi=Math.max(...lines.map(([,v])=>v.length));
  while(lo<=hi){
    const depth=(lo+hi)>>1;
    const partial=Object.fromEntries(lines.map(([k,v])=>[k,v.slice(0,depth)]));
    const raw=JSON.stringify({...base,history:partial});
    if(raw.length<=budget){best=raw;lo=depth+1;}else hi=depth-1;
  }
  return best;
}
function descends(line,head,other,ancestor){
  if(line?.[0]?.sha256!==head)return false;
  const at=line.findIndex(v=>v.sha256===ancestor);
  if(at<1)return false;
  // When both devices know the older history their overlapping parents
  // must agree. A contradictory chain is not safe to fast-forward.
  if(other?.[0]?.sha256===ancestor){
    // The same bytes may have been deliberately imported again. A device
    // still on the pre-import branch must not silently reverse a rollback.
    for(let i=0;i<other.length&&at+i<line.length;i++){
      const version=other[i],parent=line[at+i];
      if(version.sha256!==parent.sha256||version.importId&&version.importId!==parent.importId)return false;
    }
  }
  return true;
}
async function compareSlots(here,remote){
  const there=remote?.files||{},up={},down={},conflicts=[];
  await historyReady;
  for(const k of slots){
    if(here[k]===there[k])continue;
    if(!here[k]){down[k]=there[k];continue;}
    if(!there[k]){
      if(changes[k]?.after===here[k])up[k]=here[k];
      continue;
    }
    // A local overwrite only authorizes replacing those exact old bytes.
    // In particular, a deliberate rollback must not be undone at next boot.
    const pending=changes[k];
    if(validImport(pending?.importId)&&pending.after===here[k]){
      if(pending.before===there[k])up[k]=here[k];
      else conflicts.push(k);
      continue;
    }
    const a=await fingerprint(here[k]),b=await fingerprint(there[k]);
    const left=localHistory[k],right=remote.history?.[k];
    const localLater=descends(left,a,right,b);
    const cloudLater=descends(right,b,left,a);
    if(a===b)continue;
    if(localLater===cloudLater)conflicts.push(k);
    else if(localLater)up[k]=here[k];
    else down[k]=there[k];
  }
  return {up,down,conflicts};
}
