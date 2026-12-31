// The game still writes and reads its original byte streams. Only completed
// atomic renames are mirrored, and only inside this title's private slot set.
class SaveStore {
  constructor() {
    this.id='6kinoko.web.save.v1';
    this.prefId='6kinoko.web.settings.v1';
    this.names=['marisaA.dat','marisaB.dat','marisaC.dat','keyconfig.dat'];
    this.files={};
    this.persistent=true;
    try {
      this.db=localStorage;
      this.db.setItem(this.id+'.check','1');
      this.db.removeItem(this.id+'.check');
    } catch (_) { this.persistent=false; }
    try {
      const stored=JSON.parse(this.db?.getItem(this.id)||'{}');
      if(!stored || typeof stored!=='object' || Array.isArray(stored))throw Error('Invalid saves');
      for(const name of this.names) {
        if(!Object.hasOwnProperty.call(stored,name))continue;
        if(this.valid(name,stored[name]))this.files[name]=stored[name];
        else this.damaged=true;
      }
    } catch(_) { this.damaged=true; }
  }
  readPrefs(initial) {
    try {
      const saved=JSON.parse(this.db?.getItem(this.prefId)||'{}');
      for(const key in initial) {
        if(typeof saved[key]===typeof initial[key])initial[key]=saved[key];
      }
      initial.padSize=Math.max(80,Math.min(120,initial.padSize));
      if(!['stick','cross'].includes(initial.padStyle))initial.padStyle='stick';
      if(saved?.japanese===true && !saved.menuLanguage)initial.menuLanguage='ja';
      if(!['zh','hant','ja'].includes(initial.menuLanguage))initial.menuLanguage='zh';
    }catch(_){}
  }
  savePrefs(value) {
    try {this.db?.setItem(this.prefId,JSON.stringify(value));}catch(_){}
  }
  encode(data) {
    let s='';
    for(let i=0;i<data.length;i+=8192)s+=String.fromCharCode(...data.subarray(i,i+8192));
    return btoa(s);
  }
  decode(text) {return Uint8Array.from(atob(text),c=>c.charCodeAt(0));}
  valid(name,text) {
    if(!this.names.includes(name) || typeof text!=='string' || text.length>180000) return false;
    let bytes;
    try {bytes=this.decode(text);}catch(_){return false;}
    const size=bytes.length;
    if(!size || size>131076)return false;
    const data=new DataView(bytes.buffer);
    if(name==='keyconfig.dat')return (size===68 || size===136) && (bytes[0]===255);
    return size>10 && data.getUint32(0,true)===size-4 && bytes[4]===120;
  }
  mount(fs) {
    for(const [name,text] of Object.entries(this.files)) fs.writeFile('/'+name,this.decode(text));
  }
  // Local full snapshots are independent of the provider's hash-only ancestry.
  // One current copy plus ten distinct earlier versions, bounded per slot.
  timeline(name){
    if(!this.names.slice(0,3).includes(name))return [];
    try{
      const raw=JSON.parse(this.db.getItem(this.id+'.timeline.'+name[6])||'[]');
      if(!Array.isArray(raw))return [];
      return raw.slice(0,11).filter(v=>v&&Number.isSafeInteger(v.at)&&v.at>0&&
        v.at<=8640000000000000&&this.valid(name,v.text));
    }catch(_){return [];}
  }
  remember(name,text,source){
    if(!this.names.slice(0,3).includes(name)||!this.valid(name,text))return false;
    const previous=this.timeline(name);
    if(previous[0]?.text===text)return true;
    const rows=[{text,at:Date.now(),source},...previous.filter(v=>v.text!==text).slice(0,10)];
    // Drop the oldest copy first on quota exhaustion. Never discard the
    // immediately preceding save just to duplicate the current one.
    while(rows.length){
      try{
        this.db.setItem(this.id+'.timeline.'+name[6],JSON.stringify(rows));
        return true;
      }catch(_){
        if(rows.length<=2)break;
        rows.pop();
      }
    }
    return false;
  }
  keepBefore(files,replacements){
    for(const name of this.names.slice(0,3)){
      const old=files[name];
      if(!old||!replacements[name]||old===replacements[name]||!this.valid(name,old))continue;
      if(!this.remember(name,old,'kept'))throw Error('无法备份原存档，请检查本机存储空间。');
    }
  }
  commit(path,fs) {
    const name=path.replace(/^\/+/,'');
    if(!this.names.includes(name))return;
    const encoded=this.encode(fs.readFile(path));
    this.files[name]=encoded;
    try {
      let all;
      try {all=JSON.parse(this.db.getItem(this.id)||'{}');}catch(_){}
      if(!all || typeof all!=='object' || Array.isArray(all))all={...this.files};
      const old=all[name];
      all[name]=encoded;
      this.db.setItem(this.id,JSON.stringify(all));
      this.persistent=true;
      // A normal game save takes priority if storage is almost full.
      if(name!=='keyconfig.dat'&&old!==encoded){
        if(old)this.remember(name,old,'kept');
        this.remember(name,encoded,'game');
      }
    }catch(_) {this.persistent=false;}
    this.onChange?.(name,this.persistent);
  }
  backup() {
    if(!Object.keys(this.files).length)throw Error('还没有存档，游戏保存后即可导出。');
    const json=JSON.stringify({format:this.id,files:this.files});
    this.download('6kinoko-'+new Date().toISOString().slice(0,10)+'.json',json,'application/json');
  }
  download(name,data,type='application/octet-stream'){
    const url=URL.createObjectURL(new Blob([data],{type}));
    const a=document.createElement('a');
    a.href=url;a.download=name;
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  // Read the original 32-bit Squirrel tags (src/squirrel/table_serialization.cpp).
  // Keep the offset of the root filename for a transfer to a different slot.
  async readSlot(text,name){
    const broken=()=>Error('无法识别存档，请选择完整的 marisaA、B 或 C 的 DAT 文件。');
    if(!this.valid(name||this.names[0],text))throw broken();
    if(typeof DecompressionStream!=='function')throw Error('此浏览器不支持解压 DAT，请更新浏览器或使用 JSON 备份。');
    const raw=this.decode(text);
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
    const data=new DataView(bytes.buffer,0,size),decoder=new TextDecoder("utf-8",{ignoreBOM:true});
    const NIL=0x01000001,INT=0x05000002,FLOAT=0x05000004,BOOL=0x01000008;
    const STRING=0x08000010,TABLE=0x0a000020,ARRAY=0x08000040;
    let cursor=0,slotOffset,filename,score,saveCount,clearCount;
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
      const seen=new Set();
      for(;;){
        const type=integer();
        if(type===NIL)return;
        const keyType=integer();
        if(keyType!==INT&&keyType!==STRING)throw broken();
        const key=keyType===INT?integer():str();
        if(seen.has(key))throw broken();
        seen.add(key);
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
          if(depth===1&&key==='filename'){
            if(!/^marisa[ABC]\.dat$/.test(value))throw broken();
            filename=value;
            slotOffset=cursor-value.length+6;
          }
        }else if(type===TABLE)walk(depth+1,key);
        else if(type===ARRAY){
          const count=integer();
          if(count<0||count>1048576)throw broken();
          walk(depth+1,key,count);
        }else throw broken();
      }
    }
    walk(1);
    if(cursor!==size||!filename||(name&&filename!==name)||!Number.isInteger(score)||!Number.isInteger(saveCount))throw broken();
    return {score,saveCount,clearCount,slot:filename[6],filename,slotOffset,bytes:bytes.subarray(0,size),text};
  }
  async transfer(entry,name){
    if(name===entry.filename)return entry.text;
    if(!this.names.slice(0,3).includes(name))throw Error('槽位无效。');
    if(typeof CompressionStream!=='function')throw Error('此浏览器不支持更换槽位，请导入到原槽位。');
    const bytes=entry.bytes.slice();
    bytes[entry.slotOffset]=name.charCodeAt(6);
    const stream=new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
    const compressed=new Uint8Array(await new Response(stream).arrayBuffer());
    const raw=new Uint8Array(compressed.length+4);
    new DataView(raw.buffer).setUint32(0,compressed.length,true);
    raw.set(compressed,4);
    const text=this.encode(raw);
    await this.readSlot(text,name);
    return text;
  }
  snapshot(){
    const latest=new SaveStore();
    if(!this.persistent||!latest.persistent)throw Error('此浏览器无法保存，不能导入存档。');
    if(latest.damaged)throw Error('本机存档读取异常，请先备份并检查存档。');
    return latest.files;
  }
  rawSlots(){
    if(!this.persistent)throw Error('此浏览器无法保存，请先检查存储空间。');
    const files=JSON.parse(this.db.getItem(this.id)||'{}');
    if(!files||typeof files!=='object'||Array.isArray(files))throw Error('本机存档记录无法读取。');
    return files;
  }
  importSlot(name,before,after,source='dat'){
    // Re-read after the confirmation, retaining other tabs' slots and bindings.
    // A verified historical copy may repair a truncated current slot. Keep
    // the untouched slots verbatim, including any that cannot be mounted.
    const files=source==='rewind'?this.rawSlots():this.snapshot();
    if(files[name]!==before)throw Error('槽位 '+name[6]+' 已有变化，请重新选择文件并核对。');
    this.keepBefore(files,{[name]:after});
    const previous=this.db.getItem(this.id);
    this.db.setItem(this.id,JSON.stringify({...files,[name]:after}));
    try{
      SaveStore.sync?.imported(name,this.valid(name,before)?before:undefined,after);
    }catch(error){
      // Do not reload with a replacement that could not be queued.
      if(previous===null)this.db.removeItem(this.id);
      else this.db.setItem(this.id,previous);
      throw error;
    }
    this.remember(name,after,source);
  }
  async parse(file) {
    if(!file || file.size>730000)throw Error('请选择本游戏导出的存档文件。');
    const data=JSON.parse(await file.text());
    if(data?.format!==this.id || !data.files || !Object.keys(data.files).length)throw Error('无法识别这个存档。');
    for(const [name,text] of Object.entries(data.files)) {
      if(!this.valid(name,text))throw Error('存档格式错误，请使用完整的备份文件。');
      if(name==='keyconfig.dat') continue;
      if(typeof DecompressionStream==='function')await this.readSlot(text,name);
    }
    return data.files;
  }
  restore(files,source='json',expected=this.files) {
    if(!this.persistent)throw Error('此浏览器禁止保存，无法导入。');
    const current=this.rawSlots();
    for(const name of Object.keys(files)){
      if(current[name]!==expected[name])throw Error('本机存档已有变化，请重新核对。');
    }
    this.keepBefore(current,files);
    this.db.setItem(this.id,JSON.stringify({...current,...files}));
    for(const name of this.names.slice(0,3)){
      if(files[name]&&files[name]!==current[name])this.remember(name,files[name],source);
    }
  }
}
