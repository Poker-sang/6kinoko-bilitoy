// Visibility, page caching and the WebGL context are independent lifetimes.
// A single pause gate owns them. The app still owns the original game clock.
class BackgroundPause {
  constructor(host) {
    this.host=host;
    this.panel=byId('intermission');
    this.play=byId('continue-play');
    this.reload=byId('hold-reload');
    this.title=byId('hold-title');
    this.detail=byId('hold-detail');
    this.pageOut=this.frozen=this.lost=this.pending=this.manual=false;
    this.failed=this.late=this.confirm=false;
    this.timer=0;
    this.focus=null;
    this.play.addEventListener('click',()=>this.proceed());
    this.reload.addEventListener('click',()=>{
      if(this.confirm){location.reload();return;}
      this.confirm=true;
      this.paint();
    });
    const listen=(target,event,fn)=>target.addEventListener(event,e=>{
      if(fn)fn(e);
      this.update();
    });
    listen(document,'visibilitychange');
    listen(window,'pagehide',()=>this.pageOut=true);
    listen(window,'pageshow',()=>this.pageOut=this.frozen=false);
    listen(document,'freeze',()=>this.frozen=true);
    listen(document,'resume',()=>this.frozen=false);
    const canvas=byId('screen');
    listen(canvas,'webglcontextlost',e=>{
      e.preventDefault();
      this.lost=true;
      this.failed=this.late=this.confirm=false;
    });
    listen(canvas,'webglcontextrestored',()=>{
      this.lost=this.late=this.confirm=false;
    });
    window.addEventListener('keydown',e=>{
      if(this.panel.hidden)return;
      if(e.code==='Tab'){
        e.preventDefault();
        const next=this.reload.hidden||document.activeElement===this.reload?this.play:this.reload;
        if(!next.hidden)next.focus({preventScroll:true});
      } else if(!e.repeat && ['Enter','Space','KeyZ','Escape','NumpadEnter'].includes(e.code)) {
        e.preventDefault();
        if(document.activeElement===this.reload && e.code!=='Escape')this.reload.click();
        else this.proceed();
      }
      e.stopImmediatePropagation();
    },true);
  }
  get away(){return document.hidden||this.pageOut||this.frozen;}
  get blocked(){return this.away||this.pending||this.lost||this.manual||this.failed;}
  update() {
    const h=this.host;
    if(!h.ready())return;
    if(this.away||this.lost) {
      if(!this.pending && h.shouldPause())this.manual=true;
      h.sync();
      if(!this.pending||this.lost)h.sleep(this.lost);
      this.pending=true;
    } else if(this.pending) {
      // A restored event may occur in the background. Wait until visible
      // before touching the GPU or expanding the first frame's textures.
      const result=h.wake();
      this.lost=result>0;
      this.failed=result<0;
      this.pending=this.lost;
      h.sync();
    }
    this.paint();
  }
  paint() {
    const visible=!this.away && (this.lost||this.manual||this.failed);
    byId('shell').classList.toggle('on-hold',visible);
    clearTimeout(this.timer);
    if(!visible){
      if(!this.panel.hidden){
        this.panel.hidden=true;
        this.focus?.focus?.({preventScroll:true});
        this.focus=null;
      }
      return;
    }
    const waiting=this.lost&&!this.late;
    const error=this.failed||this.late;
    this.panel.classList.toggle('can-resume',!error&&!waiting);
    if(waiting)this.timer=setTimeout(()=>{this.late=true;this.paint();},12000);
    this.title.textContent=this.confirm?'重新载入游戏？':this.failed?'画面恢复失败':
      this.lost?'正在恢复画面':'游戏已暂停';
    this.detail.textContent=this.confirm?'未存档的进度会丢失。':this.failed?'已写入的存档会保留。':
      this.late?'浏览器还未恢复图形设备，可以继续等待。':'';
    this.detail.hidden=!this.detail.textContent;
    this.play.hidden=waiting||this.failed&&!this.confirm;
    this.reload.hidden=!error;
    this.reload.textContent=this.confirm?'确认载入':'重新载入';
    this.play.lastChild.nodeValue=this.confirm?'取消':this.late?'继续等待':'继续游戏';
    if(this.panel.hidden)this.focus=document.activeElement;
    this.panel.hidden=false;
    if(!this.play.hidden)this.play.focus({preventScroll:true});
    else if(!this.reload.hidden)this.reload.focus({preventScroll:true});
  }
  proceed() {
    if(this.away||this.panel.hidden)return;
    if(this.confirm||this.late) {
      if(!this.confirm)this.late=false;
      this.confirm=false;
      this.paint();
      return;
    }
    if(this.lost||this.pending||this.failed)return;
    this.manual=false;
    this.paint();
    this.host.sync();
  }
}
