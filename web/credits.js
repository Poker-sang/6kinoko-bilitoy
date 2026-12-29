// This panel stays inside the host's pause layer. No game state or network
// access is needed to read it, copy a link or return to settings.
class Credits {
  constructor(settings,dismiss) {
    this.settings=settings;
    this.panel=byId('credits');
    this.opener=byId('show-credits');
    this.feedback=byId('credit-feedback');
    this.url=byId('credit-url');
    this.generation=0;
    this.opener.addEventListener('click',()=>this.open());
    byId('credits-back').addEventListener('click',()=>this.back());
    byId('credits-resume').addEventListener('click',dismiss);
    byId('credit-clear').addEventListener('click',()=>this.clear(true));
    this.panel.querySelectorAll('.copy-url').forEach(button=>{
      button.addEventListener('click',()=>this.copy(button));
    });
    this.panel.addEventListener('keydown',e=>{
      if(e.key!=='Tab')return;
      const items=[...this.panel.querySelectorAll('button,a,input')].filter(el=>el.getClientRects().length);
      const first=items[0],last=items[items.length-1];
      if(e.shiftKey?e.target===first:e.target===last){
        e.preventDefault();
        (e.shiftKey?last:first).focus();
      }
    });
  }
  open(){
    if(this.settings.hidden)return;
    this.offset=byId('scroll').scrollTop;
    this.settings.hidden=true;
    this.panel.hidden=false;
    byId('credit-scroll').scrollTop=0;
    byId('credits-back').focus({preventScroll:true});
  }
  hide(){
    this.clear();
    this.panel.hidden=true;
  }
  back(){
    if(!this.feedback.hidden&&!this.url.hidden){this.clear(true);return;}
    this.hide();
    this.settings.hidden=false;
    byId('scroll').scrollTop=this.offset;
    this.opener.focus({preventScroll:true});
  }
  clear(restore=false){
    clearTimeout(this.timer);
    this.generation++;
    this.feedback.hidden=this.url.hidden=true;
    this.url.value='';
    byId('credit-status').textContent='';
    if(restore)this.last?.focus({preventScroll:true});
    this.last=null;
  }
  async copy(button){
    this.clear();
    this.last=button;
    const id=this.generation,url=button.previousElementSibling.href;
    let copied=false;
    try {
      await navigator.clipboard.writeText(url);
      copied=true;
    } catch (_) { /* Embedded browsers may forbid clipboard writes. */ }
    if(id!==this.generation||this.panel.hidden)return;
    this.feedback.hidden=false;
    byId('credit-status').textContent=copied?'已复制链接':'长按或按 Ctrl+C 复制网址';
    if(copied){
      this.timer=setTimeout(()=>this.clear(document.activeElement===byId('credit-clear')),1800);
    } else {
      this.url.hidden=false;
      this.url.value=url;
      this.url.focus({preventScroll:true});
      this.url.select();
    }
  }
}
