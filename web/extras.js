// Both panels share the host's pause layer. Navigating inside it never
// advances the engine, toggles automatic running or touches a real save.
class GameExtras {
  constructor(store,settings,message,dismiss,progress){
    this.store=store;
    this.settings=settings;
    this.message=message;
    this.progress=progress;
    this.epoch=0;
    for(const panel of document.querySelectorAll('.sheet')){
      panel.onkeydown=e=>{
        if(e.key!=='Tab')return;
        const buttons=[...panel.querySelectorAll('button:not(:disabled)')];
        const first=buttons[0],last=buttons[buttons.length-1];
        if(e.target===(e.shiftKey?first:last)){
          e.preventDefault();
          (e.shiftKey?last:first).focus();
        }
      };
    }
    for(const [trigger,panel] of [['show-guide','handbook'],['show-time','rewind']]){
      const view=byId(panel);
      byId(trigger).onclick=()=>this.open(view,byId(trigger));
      view.querySelector('.back').onclick=()=>this.back();
      view.querySelector('.resume').onclick=dismiss;
    }
    for(const b of document.querySelectorAll('[data-rewind]'))b.onclick=()=>this.render(b.dataset.rewind);
  }
  open(view,trigger,slot){
    this.view=view;
    this.trigger=trigger;
    this.scroll=byId('scroll').scrollTop;
    this.settings.hidden=true;
    view.hidden=false;
    view.querySelector('.sheet-scroll').scrollTop=0;
    view.querySelector('.back').focus({preventScroll:true});
    if(view===byId('rewind')){
      const names=this.store.names.slice(0,3);
      const first=names.find(k=>this.store.files[k]||this.store.timeline(k).length);
      this.render(slot||first?.[6]||'A');
    }else{
      byId('guide-down').textContent=prefs.strictDown?'左右移动，正下方更容易蹲下。':'左右移动，向下或斜下可蹲。';
      byId('guide-action').textContent=prefs.autoRun?'动作':'奔跑';
      byId('guide-slide').textContent=prefs.slide?'滑到红键，带着物品跳。':'滑动跳跃已关，另一指按红键跳。';
      byId('guide-run').textContent=prefs.autoRun?'移动即奔跑，点上方开关切回步行。':'按住黄键加速，点上方开关可常跑。';
    }
  }
  hide(){
    this.epoch++;
    if(this.view)this.view.hidden=true;
    this.view=null;
  }
  back(){
    this.hide();
    this.settings.hidden=false;
    byId('scroll').scrollTop=this.scroll;
    this.trigger.focus({preventScroll:true});
  }
  async render(slot){
    const token=++this.epoch;
    const list=byId('versions'),name='marisa'+slot+'.dat';
    for(const b of document.querySelectorAll('[data-rewind]'))
      b.setAttribute('aria-pressed',String(b.dataset.rewind===slot));
    list.replaceChildren();
    list.scrollTop=0;
    const store=new SaveStore();
    if(!store.persistent){
      list.textContent='此浏览器限制了本机存储，请从设置导出备份。';
      return;
    }
    let current;
    try{current=store.rawSlots()[name];}
    catch(_){list.textContent='本机存档记录无法读取，请检查浏览器存储。';return;}
    const past=store.timeline(name);
    const live=current!==undefined&&(past.find(row=>row.text===current)||{text:current});
    const rows=past.filter(row=>row.text!==current).slice(0,10);
    if(live)rows.unshift(live);
    if(!rows.length){
      list.textContent='槽位 '+slot+' 还没有存档。在香霖堂顶 SAVE 方块保存后，就能在这里找回之前的进度。';
      return;
    }
    const sourceNames={game:'游戏保存',kept:'覆盖前备份',dat:'DAT 导入',json:'JSON 导入',cloud:'云端恢复',rewind:'历史恢复'};
    let currentInfo='空槽位';
    const body=document.createDocumentFragment();
    for(const row of rows){
      const active=row===live;
      const card=document.createElement('div');
      card.className='save-version'+(active?' current':'');
      const info=document.createElement('div'),meta=document.createElement('small');
      const detail=document.createElement('strong');
      const date=row.at?this.date(row.at):'时间未知';
      const origin=Object.hasOwn(sourceNames,row.source)?sourceNames[row.source]:'本机存档';
      meta.textContent=date+' · '+origin;
      const action=document.createElement('button');
      action.disabled=true;
      try{
        const entry=await store.readSlot(row.text,name);
        if(this.epoch!==token)return;
        const progress=this.progress(entry);
        detail.textContent=progress;
        if(active){
          currentInfo=progress;
          action.textContent='当前';
        }else{
          action.disabled=false;
          action.textContent='恢复';
          action.setAttribute('aria-label','恢复 '+slot+' 槽 '+date+' 的进度');
          action.onclick=()=>this.confirm(name,current,currentInfo,row.text,progress,date);
        }
      }catch(_){
        if(this.epoch!==token)return;
        detail.textContent=typeof DecompressionStream==='function'?'存档损坏':'浏览器缺少解压支持';
        if(active)currentInfo=detail.textContent;
        action.textContent='不可用';
      }
      info.append(meta,detail);
      card.append(info,action);
      body.append(card);
    }
    if(rows.length===1&&live)body.append('下次保存或覆盖本槽后，可在这里找回这一版。');
    list.replaceChildren(body);
    if(this.restoreScroll){list.scrollTop=this.restoreScroll;this.restoreScroll=0;}
  }
  date(time){
    const d=new Date(time),two=n=>String(n).padStart(2,'0');
    return d.getFullYear()+'/'+two(d.getMonth()+1)+'/'+two(d.getDate())+' '+
      two(d.getHours())+':'+two(d.getMinutes())+':'+two(d.getSeconds());
  }
  confirm(name,current,summary,text,progress,date){
    const slot=name[6],top=byId('versions').scrollTop,scroll=this.scroll;
    const back=()=>{
      byId('message').hidden=true;
      this.open(byId('rewind'),byId('show-time'),slot);
      this.scroll=scroll;
      this.restoreScroll=top;
    };
    const note=SaveStore.sync?.autoSync?'恢复后重载并同步云端。':'恢复后重新载入游戏。';
    const backup=current&&this.store.valid(name,current)?'原档会留在时光机里。':'';
    this.message('恢复 '+slot+' 槽存档？','当前 · '+summary+'\n恢复至 · '+progress+'\n'+date+
      '\n\n'+backup+note+'未保存的进度会丢失。','确认恢复 '+slot,()=>{
      try{
        this.store.importSlot(name,current,text,'rewind');
        location.reload();
      }catch(error){
        this.message('恢复失败',error instanceof DOMException?'请检查本机存储空间。':error.message,'返回时光机',back);
      }
    },back);
    byId('message').classList.add('rewind-confirm');
  }
}
