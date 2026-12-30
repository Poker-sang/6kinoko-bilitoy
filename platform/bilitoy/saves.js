// The host SaveStore remains responsible for validating and mounting DATs.
// Cloud values are UTF-8 strings of at most 1024 bytes. A backup is ASCII
// (fixed filenames + base64), so a slice of 1024 characters is also 1024 bytes.
const cloudIndex='k6_save_v1';
const partKeys=Array.from({length:48},(_,i)=>cloudIndex+'_'+i);
const cloudKeys=[cloudIndex,...partKeys];
const cleanError=text=>Object.assign(new Error(text),{display:text});
const noFile=()=>cleanError('还没有存档。请先在香霖堂保存进度。');
const broken=()=>cleanError('备份不完整或格式不正确，未改动本地存档。');
const slotNames=files=>Object.keys(files).sort().map(s=>s==='keyconfig.dat'?'按键设置':'槽位 '+s[6]).join('、');
async function checksum(data){
  const bytes=typeof data==='string'?new TextEncoder().encode(data):data;
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
function localBackup(){
  const store=new SaveStore();
  if(!store.persistent)throw cleanError('此浏览器不能持久保存进度，请先导出本地备份。');
  if(store.damaged)throw cleanError('本机存档读取异常，未改动云端。请先检查本地备份。');
  return store;
}
async function encodeCloud(store,previousCount=0,remote=null){
  if(!Object.keys(store.files).length)throw noFile();
  const history=await historyFor(store.files,remote);
  const raw=packHistory(store,history,partKeys.length*1024);
  const count=Math.ceil(raw.length/1024);
  const meta={version:1,count,size:raw.length,sha256:await checksum(raw),date:Date.now()};
  const values={[cloudIndex]:JSON.stringify(meta)};
  // Replace stale tails when a later backup is shorter. No per-part requests.
  for(let i=0;i<Math.max(count,previousCount);i++)values[partKeys[i]]=i<count?raw.slice(i*1024,(i+1)*1024):'-';
  return {values,meta};
}
async function decodeCloud(values){
  try {
    if(!values||typeof values!=='object'||Array.isArray(values))throw broken();
    if(!Object.hasOwn(values,cloudIndex)){
      if(partKeys.some(k=>Object.hasOwn(values,k)))throw broken();
      return null;
    }
    const meta=JSON.parse(values[cloudIndex]);
    if(meta.version!==1||!Number.isInteger(meta.count)||meta.count<1||meta.count>partKeys.length||
      !Number.isSafeInteger(meta.date)||meta.date<=0||meta.date>8640000000000000)throw broken();
    let raw='';
    for(const key of partKeys.slice(0,meta.count)){
      const part=values[key];
      if(typeof part!=='string'||!part.length||part.length>1024)throw broken();
      raw+=part;
    }
    if(raw.length!==meta.size||await checksum(raw)!==meta.sha256)throw broken();
    const store=new SaveStore();
    const files=await store.parse(new Blob([raw]));
    if(!files||typeof files!=='object'||Array.isArray(files))throw broken();
    // Refuse invalid compressed tables before enabling restore. This check is
    // local. No slot, file, key configuration or player name goes to the board.
    for(const [name,text] of Object.entries(files)){
      if(name!=='keyconfig.dat')await readSlot(store,name,text);
    }
    // Keep the v1 payload readable in old clients. Unknown or inconsistent
    // history is not evidence of ancestry, even when the DAT itself is valid.
    const history=await checkedHistory(files,JSON.parse(raw).history);
    return {meta,files,history};
  }catch(error){throw error.display?error:broken();}
}

// Read-only implementation of src/squirrel/table_serialization.cpp. Tags are
// the original 32-bit SQObjectType values, even on a 64-bit machine. Keep
// only the filename, score and progress counters. Do not materialize maps.
async function readSlot(store,name,text){
  if(typeof DecompressionStream!=='function')throw cleanError('当前浏览器缺少解压支持，仍可使用本地 JSON 备份。');
  if(!store.valid(name,text))throw broken();
  const raw=store.decode(text);
  const stream=new Blob([raw.subarray(4)]).stream().pipeThrough(new DecompressionStream('deflate'));
  const reader=stream.getReader(),bytes=new Uint8Array(131072);
  let size=0;
  for(;;){
    const {value,done}=await reader.read();
    if(done)break;
    if(size+value.length>bytes.length){await reader.cancel();throw broken();}
    bytes.set(value,size);
    size+=value.length;
  }
  const data=new DataView(bytes.buffer,0,size),decoder=new TextDecoder();
  const NIL=0x01000001,INT=0x05000002,FLOAT=0x05000004,BOOL=0x01000008;
  const STRING=0x08000010,TABLE=0x0a000020,ARRAY=0x08000040;
  let cursor=0,filename,score,saveCount,clearCount;
  function take(n){
    if(n<0||n>size-cursor)throw broken();
    const offset=cursor;cursor+=n;return offset;
  }
  function integer(){return data.getInt32(take(4),true);}
  function str(){
    const n=integer(),start=take(n);
    return decoder.decode(bytes.subarray(start,start+n));
  }
  function walk(depth,section,limit){
    if(depth>256)throw broken();
    for(;;){
      const type=integer();
      if(type===NIL)return;
      const keyType=integer();
      if(keyType!==INT&&keyType!==STRING)throw broken();
      const key=keyType===INT?integer():str();
      if(limit!==undefined&&(keyType!==INT||key<0||key>=limit))throw broken();
      if(type===INT){
        const value=integer();
        if(depth===2&&section==='status'&&key==='score')score=value;
        if(depth===2&&section==='result'&&key==='savecount')saveCount=value;
        if(depth===2&&section==='result'&&key==='clearCount')clearCount=value;
      }else if(type===BOOL)take(1);
      else if(type===FLOAT)take(4);
      else if(type===STRING){
        const value=str();
        if(depth===1&&key==='filename')filename=value;
      }else if(type===TABLE)walk(depth+1,key);
      else if(type===ARRAY){
        const count=integer();
        if(count<0||count>1048576)throw broken();
        walk(depth+1,key,count);
      }else throw broken();
    }
  }
  walk(1);
  if(cursor!==size||filename!==name||!Number.isInteger(score)||!Number.isInteger(saveCount))throw broken();
  return {score,saveCount,clearCount,slot:name[6]};
}
async function bestSaved(store){
  let best;
  for(const [name,text] of Object.entries(store.files)){
    if(name==='keyconfig.dat')continue;
    const entry=await readSlot(store,name,text);
    if(entry.saveCount>0&&(!best||entry.score>best.score))best=entry;
  }
  if(!best)throw noFile();
  if(best.score<0||best.score>16777215)throw cleanError('此分数超出排行榜范围，无法提交。');
  return best;
}
