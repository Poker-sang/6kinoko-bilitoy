// The editor and the running game use the same logical coordinates, even
// after manual rotation. Only explicit overrides are stored. Untouched keys
// still follow the original responsive layout and global size preference.
class LayoutEditor {
  constructor(settings,store){
    this.settings=settings;
    this.store=store;
    this.key='6kinoko.web.layout.v1';
    this.names=['stick','jump','run','item','pause'];
    this.view=byId('layout-editor');
    this.tools=byId('layout-tools');
    this.select=byId('layout-control');
    this.size=byId('layout-size');
    this.fade=byId('layout-fade');
    this.saved=this.read();
    this.editing=false;
    this.selected='stick';
    byId('edit-pad').onclick=()=>this.open();
    byId('layout-reset').onclick=()=>{
      this.draft[this.mode]={};
      this.update();
      this.hint('已重置当前方向，点保存生效');
    };
    byId('layout-cancel').onclick=()=>this.finish(false);
    byId('layout-save').onclick=()=>this.finish(true);
    byId('move-tools').onclick=()=>this.collapse(!this.tools.classList.contains('folded'));
    this.select.onchange=()=>{this.selected=this.select.value;this.update();};
    const change=()=>{
      this.edit({size:Number(this.size.value),fade:Number(this.fade.value)});
    };
    this.size.oninput=this.fade.oninput=change;
    this.view.onpointerdown=e=>this.down(e);
    this.view.onpointermove=e=>this.move(e);
    this.view.onpointerup=e=>this.end(e,false);
    this.view.onpointercancel=this.view.onlostpointercapture=e=>this.end(e,true);
    this.view.onkeydown=e=>{
      if(e.key==='Tab'&&this.tools.classList.contains('folded')){e.preventDefault();return;}
      if(e.key==='Tab'){
        const a=this.select,b=byId('layout-save');
        if(e.shiftKey?e.target===a:e.target===b){
          e.preventDefault();
          (e.shiftKey?b:a).focus();
        }
      }
      if(e.target.matches('input,select')||!e.key.startsWith('Arrow'))return;
      const dx=Number(e.key==='ArrowRight')-Number(e.key==='ArrowLeft');
      const dy=Number(e.key==='ArrowDown')-Number(e.key==='ArrowUp');
      const c=this.point(this.selected),step=e.shiftKey?8:1;
      e.preventDefault();
      this.place(c.x+dx*step,c.y+dy*step);
    };
  }
  read(){
    const result={portrait:{},landscape:{}};
    let saved;
    try{saved=JSON.parse(this.store.db?.getItem(this.key));}catch(_){}
    for(const mode of Object.keys(result))for(const name of this.names){
      const value=saved?.[mode]?.[name];
      if(!value||typeof value!=='object')continue;
      const item=result[mode][name]={};
      if(Number.isFinite(value.u)&&Number.isFinite(value.v)){
        item.u=clamp(value.u,0,1);
        item.v=clamp(value.v,0,1);
      }
      if(Number.isFinite(value.size))item.size=clamp(value.size,65,155);
      if(Number.isFinite(value.fade))item.fade=clamp(value.fade,0,75);
    }
    return result;
  }
  collapse(folded){
    this.tools.classList.toggle('folded',folded);
    const button=byId('move-tools');
    button.setAttribute('aria-expanded',String(!folded));
    button.title=folded?'展开面板':'收起面板';
    button.setAttribute('aria-label',button.title);
    button.focus({preventScroll:true});
  }
  open(){
    this.scroll=byId('scroll').scrollTop;
    this.settings.hidden=true;
    this.saved=this.read();
    this.draft=JSON.parse(JSON.stringify(this.saved));
    this.editing=true;
    this.selected='stick';
    this.view.hidden=false;
    this.collapse(false);
    shell.classList.add('editing');
    layout();
    byId('layout-cancel').focus({preventScroll:true});
  }
  finish(save,returnToSettings=true){
    if(!this.editing)return;
    if(save){
      try{
        if(!this.store.db)throw Error();
        this.store.db.setItem(this.key,JSON.stringify(this.draft));
      }catch(_){this.hint('无法保存布局，请检查本机存储空间');return;}
      this.saved=this.draft;
    }
    this.drag=null;
    this.editing=false;
    this.view.hidden=true;
    shell.classList.remove('editing');
    layout();
    if(returnToSettings){
      this.settings.hidden=false;
      byId('scroll').scrollTop=this.scroll;
      byId('edit-pad').focus({preventScroll:true});
    }
  }
  hint(text='拖动按键调整位置，横竖屏独立保存'){
    byId('layout-tip').textContent=text;
  }
  point(name){return name==='stick'?pad.anchor:pad[name];}
  bounds(el){
    const b=el.getBoundingClientRect();
    const center=pad.local({clientX:b.x+b.width/2,clientY:b.y+b.height/2});
    const [w,h]=pad.rotated?[b.height,b.width]:[b.width,b.height];
    return {...center,rx:w/2,ry:h/2,rect:true};
  }
  apply(area){
    this.drag=null;
    this.view.classList.remove('dragging');
    this.area=area;
    this.mode=area.landscape?'landscape':'portrait';
    this.base={};
    for(const name of this.names)this.base[name]={...this.point(name)};
    if(this.editing){
      byId('layout-mode').textContent=area.landscape?'横屏':'竖屏';
      this.select.options[0].textContent=prefs.padStyle==='cross'?'十字键':'摇杆';
      this.select.options[2].textContent=prefs.autoRun?'动作':'奔跑';
    }
    if(!this.editing&&!Object.keys(this.saved[this.mode]).length){
      for(const name of this.names)byId(name).style.removeProperty('opacity');
      shell.style.removeProperty('--pause-scale');
      return;
    }
    this.obstacles=[...shell.querySelectorAll('.system,#auto,.brand')]
      .map(el=>this.bounds(el)).filter(b=>b.rx&&b.ry);
    this.update();
  }
  edit(change){
    const map=this.draft[this.mode];
    map[this.selected]={...map[this.selected],...change};
    this.update();
  }
  place(x,y){
    const {l,t,W,H}=this.area;
    this.edit({u:clamp((x-l)/W,0,1),v:clamp((y-t)/H,0,1)});
  }
  down(e){
    if(this.drag||this.tools.contains(e.target)||e.button!==0)return;
    const {x,y}=pad.local(e);
    const name=this.names.find(name=>{
      const p=this.point(name),dx=Math.abs(x-p.x),dy=Math.abs(y-p.y);
      return name==='pause'?dx<42*p.scale&&dy<21*p.scale:Math.hypot(dx,dy)<=p.r+4;
    });
    if(!name)return;
    e.preventDefault();
    this.selected=name;
    const p=this.point(name);
    this.drag={id:e.pointerId,dx:p.x-x,dy:p.y-y,previous:this.draft[this.mode][name]};
    this.view.setPointerCapture(e.pointerId);
    this.update();
  }
  move(e){
    if(this.drag?.id!==e.pointerId)return;
    const p=pad.local(e);
    this.view.classList.add('dragging');
    this.place(p.x+this.drag.dx,p.y+this.drag.dy);
  }
  end(e,cancel){
    if(this.drag?.id!==e.pointerId)return;
    const {previous}=this.drag;
    this.drag=null;
    this.view.classList.remove('dragging');
    if(cancel){
      if(previous)this.draft[this.mode][this.selected]=previous;
      else delete this.draft[this.mode][this.selected];
      this.update();
    }
  }
  // Place fixed controls first. For a dragged or scaled key, choose the
  // nearest free centre in the safe area, keeping tool buttons reachable.
  overlaps(p,q){
    const x=Math.abs(p.x-q.x),y=Math.abs(p.y-q.y);
    if(!p.rect&&!q.rect)return Math.hypot(x,y)<p.rx+q.rx+1;
    if(p.rect&&q.rect)return x<p.rx+q.rx+1&&y<p.ry+q.ry+1;
    const box=p.rect?p:q,circle=p.rect?q:p;
    return Math.hypot(Math.max(0,x-box.rx),Math.max(0,y-box.ry))<circle.rx+1;
  }
  fit(target,placed){
    const {l,t,W,H}=this.area;
    const {rx,ry}=target;
    const x0=l+rx+2,x1=l+W-rx-2,y0=t+ry+2,y1=t+H-ry-2;
    if(x0>x1||y0>y1)return null;
    const x=clamp(target.x,x0,x1),y=clamp(target.y,y0,y1);
    const p={...target,x,y};
    const free=()=>!placed.some(q=>this.overlaps(p,q));
    if(free())return p;
    // Search outward in rings. Clamp points to the edges as well so narrow
    // rails still offer positions next to a screen cutout or a system bar.
    const step=Math.max(3,Math.min(W,H)/100);
    for(let d=step;d<=Math.hypot(W,H);d+=step){
      const n=Math.min(80,Math.max(12,Math.ceil(d*2*Math.PI/step)));
      for(let i=0;i<n;i++){
        const angle=i*2*Math.PI/n;
        p.x=clamp(x+Math.cos(angle)*d,x0,x1);
        p.y=clamp(y+Math.sin(angle)*d,y0,y1);
        if(free())return p;
      }
    }
    return null;
  }
  resolve(map){
    const {W,H,l,t}=this.area;
    const placed=this.obstacles.slice(),result={};
    const custom=name=>Number.isFinite(map[name]?.u)||(map[name]?.size??100)!==100;
    for(const name of this.names.slice().sort((a,b)=>Number(custom(a))-Number(custom(b)))){
      const value=map[name]||{},base=this.base[name];
      const rect=name==='pause';
      const scale=(value.size??100)/100;
      const rx=rect?38*scale:Math.max(Math.min(base.r,19),base.r*scale);
      const ry=rect?18*scale:rx;
      const target={x:value.u===undefined?base.x:l+value.u*W,y:value.v===undefined?base.y:t+value.v*H,
        rx,ry,rect,scale};
      const dest=custom(name)?this.fit(target,placed):target;
      if(!dest)return null;
      result[name]=dest;
      placed.push(dest);
    }
    return result;
  }
  update(){
    const map=(this.editing?this.draft:this.saved)[this.mode];
    const placed=this.resolve(map);
    const points=placed||this.resolve({});
    for(const name of this.names){
      const c=points[name];
      Object.assign(this.point(name),{x:c.x,y:c.y,r:c.rx,scale:c.scale});
      shell.style.setProperty('--'+name+'-x',c.x+'px');
      shell.style.setProperty('--'+name+'-y',c.y+'px');
      if(name==='pause')shell.style.setProperty('--pause-scale',c.scale);
      else shell.style.setProperty('--'+(name==='stick'?'pad':name),2*c.rx+'px');
      byId(name).style.opacity=String(1-(map[name]?.fade||0)/100);
    }
    if(!this.editing)return;
    const selected=points[this.selected],spec=map[this.selected]||{};
    this.select.value=this.selected;
    this.size.value=spec.size??100;
    this.fade.value=spec.fade??0;
    byId('size-label').textContent=this.size.value+'%';
    byId('fade-label').textContent=this.fade.value+'%';
    byId('layout-save').disabled=!placed;
    this.hint(placed?undefined:'空间不足，请缩小按键或重置');
    Object.assign(byId('layout-ring').style,{
      left:selected.x+'px',top:selected.y+'px',
      width:(selected.rx*2+8)+'px',height:(selected.ry*2+8)+'px'
    });
  }
}
