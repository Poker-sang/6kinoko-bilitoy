// This panel stays inside the host's pause layer. No game state or network
// access is needed to read it, copy a link or return to settings.
class Credits {
  constructor(settings,dismiss) {
    this.settings=settings;
    this.panel=byId('credits');
    this.opener=byId('show-credits');
    this.welcome=byId('welcome');
    this.reader=byId('license-view');
    this.backButton=byId('credits-back');
    this.licenses=byId('show-licenses');
    this.feedback=byId('credit-feedback');
    this.url=byId('credit-url');
    this.generation=0;
    this.opener.addEventListener('click',()=>this.open());
    byId('welcome-about').addEventListener('click',()=>this.open(true));
    this.licenses.addEventListener('click',()=>this.readLicenses());
    this.backButton.addEventListener('click',()=>this.back());
    byId('credits-resume').addEventListener('click',dismiss);
    byId('credit-clear').addEventListener('click',()=>this.clear(true));
    this.panel.querySelectorAll('.copy-url').forEach(button=>{
      button.addEventListener('click',()=>this.copy(button));
    });
    for(const container of [this.welcome,this.panel])container.addEventListener('keydown',e=>{
      if(e.key!=='Tab')return;
      const items=[...container.querySelectorAll('button,a,input,[tabindex="0"]')].filter(el=>el.getClientRects().length);
      const first=items[0],last=items[items.length-1];
      if(e.shiftKey?(e.target===first||e.target===container):e.target===last){
        e.preventDefault();
        (e.shiftKey?last:first).focus();
      }
    });
  }
  open(fromWelcome=false){
    const parent=fromWelcome?this.welcome:this.settings;
    if(parent.hidden)return;
    this.fromWelcome=fromWelcome;
    this.returnScroll=fromWelcome?parent.querySelector('.welcome-body'):byId('scroll');
    this.offset=this.returnScroll.scrollTop;
    parent.hidden=true;
    this.panel.hidden=false;
    byId('credits-resume').hidden=fromWelcome;
    this.heading(false);
    byId('credit-scroll').scrollTop=0;
    this.backButton.focus({preventScroll:true});
  }
  heading(reading){
    byId('credits-title').textContent=reading?'开源与第三方声明':'制作与致谢';
    byId('credit-scroll').hidden=reading;
    this.reader.hidden=!reading;
    this.backButton.querySelector('span').textContent=reading||this.fromWelcome?'返回':'设置';
    this.backButton.setAttribute('aria-label',reading?'返回制作与致谢':this.fromWelcome?'返回游玩须知':'返回设置');
  }
  async readLicenses(){
    this.clear();
    this.creditOffset=byId('credit-scroll').scrollTop;
    this.heading(true);
    this.reader.scrollTop=0;
    this.reader.focus({preventScroll:true});
    const text=byId('license-text');
    if(this.notice){text.textContent=this.notice;return;}
    text.textContent='正在读取许可…';
    try {
      const inline=byId('notice');
      if(inline)this.notice=inline.textContent;
      else {
        const response=await fetch(this.licenses.dataset.notice);
        if(!response.ok)throw Error('Missing NOTICE');
        this.notice=await response.text();
      }
      text.textContent=this.notice;
    } catch(_){
      text.textContent='无法读取随包说明，请查看项目源码中的 LICENSE 和 pack/THIRD_PARTY.txt。';
    }
  }
  hide(){
    this.clear();
    this.panel.hidden=true;
  }
  back(){
    if(!this.feedback.hidden&&!this.url.hidden){this.clear(true);return;}
    if(!this.reader.hidden){
      this.heading(false);
      byId('credit-scroll').scrollTop=this.creditOffset;
      this.licenses.focus({preventScroll:true});
      return;
    }
    this.hide();
    const parent=this.fromWelcome?this.welcome:this.settings;
    parent.hidden=false;
    this.returnScroll.scrollTop=this.offset;
    (this.fromWelcome?byId('welcome-about'):this.opener).focus({preventScroll:true});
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
