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
  commit(path,fs) {
    const name=path.replace(/^\/+/,'');
    if(!this.names.includes(name))return;
    const encoded=this.encode(fs.readFile(path));
    this.files[name]=encoded;
    try {
      let all;
      try {all=JSON.parse(this.db.getItem(this.id)||'{}');}catch(_){}
      if(!all || typeof all!=='object' || Array.isArray(all))all={...this.files};
      all[name]=encoded;
      this.db.setItem(this.id,JSON.stringify(all));
      this.persistent=true;
    }catch(_) {this.persistent=false;}
    this.onChange?.(name,this.persistent);
  }
  backup() {
    if(!Object.keys(this.files).length)throw Error('还没有存档，游戏保存后即可导出。');
    const json=JSON.stringify({format:this.id,files:this.files});
    const url=URL.createObjectURL(new Blob([json],{type:'application/json'}));
    const a=document.createElement('a');
    a.href=url;a.download='6kinoko-'+new Date().toISOString().slice(0,10)+'.json';
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  async parse(file) {
    if(!file || file.size>730000)throw Error('请选择本游戏导出的存档文件。');
    const data=JSON.parse(await file.text());
    if(data?.format!==this.id || !data.files || !Object.keys(data.files).length)throw Error('无法识别这个存档。');
    for(const [name,text] of Object.entries(data.files)) {
      if(!this.valid(name,text))throw Error('存档格式错误，请使用完整的备份文件。');
      if(name==='keyconfig.dat') continue;
      if(typeof DecompressionStream==='function') {
        const reader=new Blob([this.decode(text).subarray(4)]).stream()
          .pipeThrough(new DecompressionStream('deflate')).getReader();
        let length=0;
        for(;;) {
          const {done,value}=await reader.read();
          if(done)break;
          length+=value.length;
          if(length>131072){await reader.cancel();throw Error('存档过大。');}
        }
        if(!length)throw Error('存档内容为空。');
      }
    }
    return data.files;
  }
  restore(files) {
    if(!this.persistent)throw Error('此浏览器禁止保存，无法导入。');
    this.db.setItem(this.id,JSON.stringify({...this.files,...files}));
  }
}
