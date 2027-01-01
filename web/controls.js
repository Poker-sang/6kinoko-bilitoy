const byId=id=>document.getElementById(id);
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const shell=byId('shell');
const stick=byId('stick'),knob=stick.querySelector('.knob');
const rocker=new DpadView(stick);
const keys=[...document.querySelectorAll('[data-key]')];
const directions=[...['west','east','north','south'].map(d=>stick.querySelector('.'+d))];
const LEFT=1, RIGHT=2, UP=4, DOWN=8, JUMP=16, ACTION=32, ITEM=64, PAUSE=128;
// Bits 8 and 9 are Escape and Enter. The web host routes bit 10 directly
// to the Run action, independently of the legacy X button.
const AUTO_RUN=1<<10;
const scan={
  Escape:1,Digit1:2,Digit2:3,Digit3:4,Digit4:5,Digit5:6,Digit6:7,Digit7:8,Digit8:9,Digit9:10,Digit0:11,
  Minus:12,Equal:13,Backspace:14,Tab:15,KeyQ:16,KeyW:17,KeyE:18,KeyR:19,KeyT:20,KeyY:21,KeyU:22,
  KeyI:23,KeyO:24,KeyP:25,BracketLeft:26,BracketRight:27,Enter:28,ControlLeft:29,KeyA:30,KeyS:31,
  KeyD:32,KeyF:33,KeyG:34,KeyH:35,KeyJ:36,KeyK:37,KeyL:38,Semicolon:39,Quote:40,Backquote:41,
  ShiftLeft:42,Backslash:43,KeyZ:44,KeyX:45,KeyC:46,KeyV:47,KeyB:48,KeyN:49,KeyM:50,Comma:51,
  Period:52,Slash:53,ShiftRight:54,AltLeft:56,Space:57,CapsLock:58,Numpad7:71,Numpad8:72,Numpad9:73,
  Numpad4:75,Numpad5:76,Numpad6:77,Numpad1:79,Numpad2:80,Numpad3:81,Numpad0:82,NumpadEnter:156,
  ControlRight:157,AltRight:184,Home:199,ArrowUp:200,PageUp:201,ArrowLeft:203,ArrowRight:205,End:207,
  ArrowDown:208,PageDown:209,Insert:210,Delete:211
};
const hint={ArrowLeft:LEFT,ArrowRight:RIGHT,ArrowUp:UP,ArrowDown:DOWN,KeyZ:JUMP,KeyX:ACTION,KeyC:ITEM,KeyA:PAUSE};
const aliases={Space:JUMP,Enter:JUMP,NumpadEnter:JUMP};
const defaults={menuLanguage:'zh',autoRun:true,strictDown:true,slide:true,crisp:false,padStyle:'stick',padSize:100,gamepad:true,vibrate:false,rumble:false,muted:false};
const prefs={...defaults};
function layout() {
  const style=getComputedStyle(document.documentElement);
  let [t,r,b,l]=['t','r','b','l'].map(k=>parseFloat(style.getPropertyValue('--safe-'+k))||0);
  let w=innerWidth,h=innerHeight;
  if (pad.rotated) {
    [w,h]=[h,w];
    [t,r,b,l]=[r,b,l,t];
  }
  Object.assign(shell.style,{width:w+'px',height:h+'px',left:'0',top:'0',transformOrigin:'0 0',
    transform:pad.rotated?'translateX('+h+'px) rotate(90deg)':'none'});
  const W=w-l-r,H=h-t-b;
  const landscape=W>=H*1.205;
  const size=prefs.padSize/100;
  const showPad=prefs.gamepad||!!pad.editor?.editing;
  shell.classList.toggle('landscape',landscape);
  shell.classList.toggle('rotated',pad.rotated);
  shell.classList.toggle('portrait',!landscape);
  shell.classList.toggle('tiny',W<355);
  shell.classList.toggle('sharp',prefs.crisp);
  shell.classList.toggle('nopad',!showPad);
  shell.classList.remove('stack-tools');
  shell.classList.toggle('dpad',prefs.padStyle==='cross');
  stick.setAttribute('aria-label',prefs.padStyle==='cross'?'八方向十字键':'八方向摇杆');
  rocker.show(prefs.padStyle==='cross' && showPad);
  const css=(name,value)=>shell.style.setProperty('--'+name,value+'px');
  css('in-t',t);css('in-r',r);css('in-b',b);css('in-l',l);
  const set=(name,x,y,d)=>{
    css(name+'-x',x);css(name+'-y',y);
    if (d) css(name,d);
    return {x,y,r:(d||0)*.5};
  };
  const screen=(x,y,width,height)=>{
    css('screen-x',x);css('screen-y',y);css('screen-w',width);css('screen-h',height);
    pad.screen={x,y,w:width,h:height};
  };
  if (landscape) {
    // Reserve two thumb rails. A wide phone can use all of its height.
    const railMin=showPad?Math.min(W*.191,clamp(H*.323,98,174)):Math.min(56,W*.12);
    const u=Math.floor(Math.min(H/3,(W-2*railMin)/4));
    const rail=(W-4*u)/2;
    screen(l+rail,t+(H-3*u)/2,4*u,3*u);
    const left=l+rail/2, right=w-r-rail/2;
    const unit=clamp(Math.min(rail*.94,H*.44),72,192);
    const tools=clamp(Math.min(rail*.43,H*.127),32,48);
    // A 4:3 desktop window with touch controls off leaves only narrow side
    // margins. Keep all four tools outside the original game image.
    if(rail<2*tools+8)shell.classList.add('stack-tools');
    css('tools',tools);css('top-y',t+tools/2+Math.min(14,.026*H));
    css('tools-l',left);css('tools-r',right);
    const mid=t+H*.665;
    const reach=clamp((rail-10)/2,30,154);
    const dia=Math.min(unit*.92*size,2*reach);
    pad.anchor=set('stick',left,mid,dia);
    css('pad',dia);
    const jump=Math.min(rail*.72,H*.225*size,110*size);
    const run=jump*.88;
    const item=clamp(jump*.725,42,74);
    const dy=Math.min(H*.22,jump*.88);
    const dx=Math.max(0,Math.min(rail*.19,rail/2-jump*.5-4,54));
    pad.jump=set('jump',right+dx,mid+dy*.56,jump);
    pad.run=set('run',right-dx,mid-dy*.55,run);
    pad.item=set('item',right+dx,mid-dy*1.64,item);
    const toolBottom=t+tools+Math.min(14,.026*H);
    const pauseY=Math.min(mid-dia*.5-22,Math.max(toolBottom+70,mid-Math.max(dia*.78,dy*1.45)));
    pad.pause=set('pause',left,pauseY,74);
    css('auto-font',clamp((rail-48)/4,11,13));
    set('auto',left,(toolBottom+pauseY-18)/2);
  } else {
    const tools=clamp(W*.105,32,46);
    const top=Math.min(Math.max(tools+16,H*.078),82);
    css('top-y',t+top*.5);css('tools',tools);css('brand-x',l+Math.min(18,W*.035));
    css('tools-r',w-r-tools-8);css('tools-l',w-r-3*tools-12);
    const room=showPad ? clamp(H*.373,160,410) : 12;
    const u=Math.max(1,Math.floor(Math.min((W-4)/4,(H-top-room)/3)));
    const gameY=t+top+(showPad?0:Math.max(0,(H-top-3*u)/2));
    screen(l+(W-4*u)/2,gameY,u*4,u*3);
    const rest=H-top-3*u;
    const y0=t+top+3*u;
    const d=Math.min(W*.396*size,rest*.585,213*size,W*.473);
    const left=l+Math.min(W*.244,156);
    const mid=y0+rest*.565;
    pad.anchor=set('stick',left,mid,d);
    css('pad',d);
    const jump=Math.min(W*.219*size,rest*.307,115*size);
    const run=jump*.9;
    const item=Math.min(jump*.73,73);
    const right=w-r-Math.max(jump*.62,Math.min(W*.146,95));
    const dy=Math.min(jump*.87,rest*.215);
    const dx=Math.min(jump*.9,W*.195);
    pad.jump=set('jump',right,mid+dy*.35,jump);
    pad.run=set('run',right-dx,mid-dy*.46,run);
    pad.item=set('item',right,mid-dy*1.35,item);
    pad.pause=set('pause',left,Math.max(y0+26,mid-Math.max(d*.72,dy*1.35)),74);
    // Keep room for the four-character switch between the logo and toolbar.
    const autoX=w-r-4*tools-63;
    set('auto',autoX,t+top*.5);
    const brandWidth=autoX-l-Math.min(18,W*.035)-51;
    css('brand-size',Math.min(brandWidth,top*2.85));
    css('slot-y',y0+rest*.895);
  }
  pad.editor?.apply({l,t,W,H,landscape});
  pad.targets=[[JUMP,pad.jump],[ACTION,pad.run],[ITEM,pad.item],[PAUSE,pad.pause]];
  pad.clear();
}

// A single contact, never a repeating pattern. Direction chatter should
// not cancel the stronger confirmation of a simultaneous action press.
function touchPulse(ms) {
  if(!prefs.vibrate || document.hidden)return false;
  try {return !!navigator.vibrate?.(ms);}
  catch(_) {return false;}
}
let retryGamepads=0;
const noPads=[];
function gamepads() {
  if(retryGamepads && performance.now()<retryGamepads)return noPads;
  try {
    retryGamepads=0;
    return navigator.getGamepads?.()||noPads;
  } catch(_) {
    // A Permissions Policy denial in an iframe must not throw every frame.
    retryGamepads=performance.now()+1000;
    return noPads;
  }
}
// Android may expose a working pad without a mapping label.
function usablePad(c) {
  return c?.connected && (c.mapping==='standard' ||
    (c.mapping==='' && c.buttons.length>=4 &&
      (c.axes.length>=2 || c.buttons.length>=16)));
}
const hatDirections=[UP,UP|RIGHT,RIGHT,RIGHT|DOWN,DOWN,DOWN|LEFT,LEFT,LEFT|UP];
function gamepadMotor(c) {
  if(!usablePad(c))return null;
  try {
    const m=c.vibrationActuator||c.hapticActuators?.[0];
    if(m?.playEffect && (!m.effects?.length||m.effects.includes('dual-rumble')))return m;
    if(m?.pulse)return m;
  } catch(_) {}
  return null;
}
function motorPulse(motor,light=false) {
  if(!motor || !prefs.rumble || document.hidden)return;
  // Never wait for a motor or let a permission/device failure interrupt input.
  const duration=light?20:32,weakMagnitude=light ? .20 : .38;
  try {
    const result=motor.playEffect?
      motor.playEffect('dual-rumble',{duration,startDelay:0,weakMagnitude,strongMagnitude:0}):
      motor.pulse(weakMagnitude,duration);
    result?.catch?.(()=>{});
  } catch(_) {}
}

class Controller {
  constructor() {
    this.points=new Map();
    this.physical=new Set();
    this.rawPulses=new Set();
    this.rotated=false;
    this.raw=new Uint8Array(256);
    this.copyKeys=true;this.keyEdge=false;this.sampled=0;
    this.contacts=new Map();
    this.nextDirectionPulse=0;
    this.last=0;this.pending=0;this.held=0;this.published=-1;this.gamepad=0;
    this.taps=0;this.digital=0;
    this.stickId=null;
    this.virtual=false;
  }
  local(e) {
    return this.rotated?{x:e.clientY,y:innerWidth-e.clientX}:{x:e.clientX,y:e.clientY};
  }
  hit(x,y,grow=0) {
    let best=Infinity,hit=0;
    for(const [mask,c] of this.targets) {
      if(mask===PAUSE && Math.abs(x-c.x)<42*(c.scale||1) && Math.abs(y-c.y)<21*(c.scale||1))return PAUSE;
      if(mask===PAUSE) continue;
      const d=Math.hypot(x-c.x,y-c.y);
      if(d<c.r+grow && d/c.r<best){hit=mask;best=d/c.r;}
    }
    return hit;
  }
  betweenButtons(x,y) {
    // A wide landscape layout can leave a gap even between the padded
    // release zones. Limit the bridge to the span of the two key centres.
    const a=this.run,b=this.jump,dx=b.x-a.x,dy=b.y-a.y;
    const px=x-a.x,py=y-a.y;
    const t=(px*dx+py*dy)/(dx*dx+dy*dy);
    return t>0 && t<1 && Math.hypot(px-t*dx,py-t*dy)<=Math.min(a.r,b.r)+12;
  }
  direction(p,x,y) {
    const radius=this.anchor.r;
    const dx=x-p.ox,dy=y-p.oy,dist=Math.hypot(dx,dy);
    const shift=Math.min(1,radius*.38/Math.max(.1,dist));
    this.moveStick(dx*shift,dy*shift);
    if(dist<radius*(p.mask ? .125 : .186)) return 0;
    // Angles measured from horizontal. Down enters at 50° and exits
    // at 40°. Still allow diagonals to crouch on slopes. Require a real
    // vertical throw so a small wobble through neutral cannot crouch.
    const xx=Math.abs(dx),yy=Math.abs(dy);
    const horizontal=xx>=yy*((p.mask&3) ? .37 : .47);
    let result=horizontal ? (dx<0 ? LEFT : RIGHT) : 0;
    if(dy>0 && prefs.strictDown) {
      const held=!!(p.mask&DOWN);
      if(dy>=Math.max(xx*(held ? .8391 : 1.19175),radius*(held ? .18 : .29)))result|=DOWN;
    } else if(yy>=xx*((p.mask&(dy<0 ? UP : DOWN)) ? .51 : .69)) {
      result|=dy<0 ? UP : DOWN;
    }
    return result;
  }
  moveStick(x,y) {
    if(prefs.padStyle==='cross')return;
    knob.style.transform='translate3d('+x+'px,'+y+'px,0)';
  }
  pointer(e,phase) {
    if(e.pointerType==='mouse' && phase==='down' && e.button!==0) return;
    const {x,y}=this.local(e);
    const id=e.pointerId;
    let p=this.points.get(id);
    const before=p?.mask||0;
    if(phase==='down'){
      if (!prefs.gamepad || p || e.target.closest('.system,#layer,#auto')) return;
      const a=this.anchor;
      let key=this.hit(x,y,8);
      if(!key && Math.hypot(x-a.x,y-a.y)<=a.r+14 && this.stickId===null) {
        this.stickId=id;
        const free=prefs.padStyle==='stick' && Math.hypot(x-a.x,y-a.y)<a.r*.29;
        p={ox:free?x:a.x,oy:free?y:a.y,stick:true,mask:0};
        p.mask=this.direction(p,x,y);
      } else if(key) p={start:key,mask:key};
      else return;
      this.virtual=true;
      // Keep unconsumed presses with their contact until a real release.
      // A cancelled slide can discard its own edges without erasing a tap
      // from another finger that touched the same button.
      p.pulses=p.mask;
      this.points.set(id,p);
      if(e.target.setPointerCapture) {
        try { e.target.setPointerCapture(id); } catch(_) {}
      }
    } else if (!p) return;
    else if(phase==='move'){
      if(p.stick) {
        p.mask=this.direction(p,x,y);
        // Do not latch a fleeting diagonal from an earlier pointermove.
        // A press lifted between frames is still delivered by pending.
        p.pulses&=p.mask;
      }
      else if(p.start===JUMP || p.start===ACTION) {
        const m=this.hit(x,y,12);
        // Continue an existing yellow-key hold only. After a deliberate
        // slide out, returning via Jump must not press the action key again.
        const carry=p.start===ACTION && prefs.slide && (before&ACTION);
        if(m===JUMP || m===ACTION) {
          p.mask=m | (carry ? ACTION : 0);
        } else if(Math.hypot(x-this.jump.x,y-this.jump.y)>this.jump.r+22 &&
                  Math.hypot(x-this.run.x,y-this.run.y)>this.run.r+22) {
          // In edited layouts another key may lie on this path. It keeps
          // its own touch target, but cannot take over an existing slide.
          p.mask=carry && this.betweenButtons(x,y) ? ACTION : 0;
        }
      } else if(p.start===ITEM || p.start===PAUSE) p.mask=this.hit(x,y,18)===p.start?p.start:0;
    } else {
      this.points.delete(id);
      if(p.stick) { this.stickId=null;this.moveStick(0,0); }
      if(phase==='up')this.taps|=p.pulses;
      else if(!this.points.size)this.virtual=false;
    }
    if(e.cancelable)e.preventDefault();
    if(phase==='move') {
      if(p.mask===before)return;
      p.pulses|=p.mask&~before;
    }
    // Publish the key before invoking any optional hardware service.
    this.refresh();
    if(prefs.vibrate && (phase==='down'||phase==='move') && p.mask && p.mask!==before) {
      const now=performance.now();
      if(p.stick) {
        if(now<this.nextDirectionPulse)return;
        touchPulse(prefs.padStyle==='cross'?(before?7:12):(before?5:7));
      } else if(p.mask&~before)touchPulse(before?8:10);
      else return;
      this.nextDirectionPulse=now+45;
    }
  }
  key(e,down) {
    if(!(e.code in scan) || (down && (e.ctrlKey || e.metaKey || e.altKey))) return;
    e.preventDefault();
    if(down) {
      if(e.repeat) return;
      this.virtual=false;
      this.physical.add(e.code);
      if(!aliases[e.code])this.rawPulses.add(scan[e.code]);
    } else if(!this.physical.delete(e.code))return;
    if(!aliases[e.code]){
      this.raw[scan[e.code]]=down?128:0;
      this.copyKeys=this.keyEdge=true;
    }
    this.refresh();
  }
  refresh() {
    let mask=this.gamepad, lights=0;
    for(const code of this.physical) {
      if(aliases[code])mask|=aliases[code];
      lights|=hint[code]||0;
    }
    this.taps|=mask&~this.digital;
    this.digital=mask;
    this.pending=this.taps;
    for(const p of this.points.values()){
      mask|=p.mask;
      this.pending|=p.pulses;
    }
    this.held=mask;
    lights|=mask;
    if(lights===this.published)return;
    this.published=lights;
    for(const key of keys)key.classList.toggle('active',!!(key.dataset.key&lights));
    directions.forEach((d,i)=>d.classList.toggle('active',!!(lights&(1<<i))));
    const x=Number(!!(lights&RIGHT))-Number(!!(lights&LEFT));
    const y=Number(!!(lights&DOWN))-Number(!!(lights&UP));
    if(prefs.padStyle==='cross'){
      rocker.move(x,y);
    } else if(this.stickId===null && this.anchor) {
      const s=this.anchor.r*.36;
      this.moveStick(x*s,y*s);
    }
  }
  pollGamepad() {
    let mask=0;
    const devices=gamepads();
    for(const c of devices) {
      if(!usablePad(c))continue;
      const raw=c.mapping==='',n=c.buttons.length,a=c.axes;
      const linux=raw && n===11 && a.length===8;
      const sony=raw && n>=12 && n<=14 && a.length===10 &&
        /054c|dualshock|dualsense/i.test(c.id);
      const digital=!raw || n>=16;
      const btn=i=>c.buttons[i]?.pressed;
      let current=0;
      if(c.axes[0]<-.45||(digital && btn(14)))current|=LEFT;
      if(c.axes[0]>.45||(digital && btn(15)))current|=RIGHT;
      if(c.axes[1]<-.5||(digital && btn(12)))current|=UP;
      if(c.axes[1]>.5||(digital && btn(13)))current|=DOWN;
      // DirectInput POV hats encode eight positions. Ignore centered
      // values (zero or outside [-1,1]) and intermediate analog values.
      if(raw && a.length===10) {
        const step=(a[9]+1)*3.5;
        if(step>=0 && step<=7 && Math.abs(step-Math.round(step))<.04)
          current|=hatDirections[Math.round(step)];
      }
      if(linux) {
        if(a[6]===-1)current|=LEFT;
        if(a[6]===1)current|=RIGHT;
        if(a[7]===-1)current|=UP;
        if(a[7]===1)current|=DOWN;
      }
      if(btn(sony?1:0))current|=JUMP;
      if(btn(sony?0:1)||btn(2)||btn(5))current|=ACTION;
      if(btn(3))current|=ITEM;
      if(btn(linux || (raw && n===8)?7:9))current|=PAUSE;
      mask|=current;
      if(prefs.rumble) {
        const prev=this.contacts.get(c.index);
        if(prev && current!==prev.mask && current){
          const action=current&~prev.mask&~15;
          const now=performance.now();
          if(action || ((current&15)!==(prev.mask&15) && (current&15) && now>=prev.next)) {
            motorPulse(gamepadMotor(c),!action);
            prev.next=now+55;
          }
        }
        if(prev)prev.mask=current;
        else this.contacts.set(c.index,{mask:current,next:0});
      }
    }
    for(const index of this.contacts.keys()) {
      if(!devices[index]?.connected)this.contacts.delete(index);
    }
    if(mask!==this.gamepad){
      if(mask)this.virtual=false;
      this.gamepad=mask;this.refresh();
    }
  }
  get changed() {
    return this.keyEdge || this.sampled!==this.held || this.pending!==0;
  }
  get needsPlaying() {
    return this.virtual && (prefs.autoRun || (this.pending&JUMP) || this.confirmTicks>0);
  }
  sample(heap,offset,playing) {
    // The host only reads the keyboard array. Touch-only play can leave
    // these 256 bytes alone. Clear a sub-tick keyboard pulse on the next tick.
    if(this.copyKeys) {
      heap.set(this.raw,offset);
      this.copyKeys=this.keyEdge=false;
      for(const s of this.rawPulses){
        heap[offset+s]=128;
        if(!this.raw[s])this.copyKeys=true;
      }
      this.rawPulses.clear();
    }
    this.sampled=this.held;
    // A touch beginning and ending between updates still lasts one game
    // tick. Opposing directions always resolve from the live thumb position.
    let bits=this.held|this.pending;
    if(this.held&3)bits=(bits&~3)|(this.held&3);
    if(this.held&12)bits=(bits&~12)|(this.held&12);
    // Some menus sample confirm over two ticks. An instantaneous tap can
    // be shorter than a tick on a touchscreen. Do not extend actual jumps.
    if(!playing && this.virtual && (this.pending&JUMP))this.confirmTicks=2;
    if(playing || !this.virtual)this.confirmTicks=0;
    if(this.confirmTicks>0){bits|=JUMP;this.confirmTicks--;}
    if(this.pending){
      this.pending=this.taps=0;
      for(const p of this.points.values())p.pulses=0;
    }
    // Never synthesize an X press or invert a real press. Only the yellow
    // key supplies attack/carry, including one-tick taps and release edges.
    if(playing && prefs.gamepad && prefs.autoRun && this.virtual &&
       !this.gamepad && !this.physical.size)bits|=AUTO_RUN;
    this.last=bits;
    return bits;
  }
  clear(disarm=false) {
    if(disarm || !prefs.gamepad)this.virtual=false;
    this.points.clear();this.physical.clear();this.rawPulses.clear();
    this.contacts.clear();this.nextDirectionPulse=0;
    this.raw.fill(0);this.copyKeys=true;this.keyEdge=false;this.sampled=0;
    this.stickId=null;this.gamepad=0;this.confirmTicks=0;this.last=this.held=this.pending=0;
    this.taps=this.digital=0;
    this.published=-1;this.refresh();
  }
}
const pad=new Controller();

// The page stays portrait when the player rotates the game. Some WebViews
// cannot pan a transformed scrollport on the physical X axis. Keep native
// scrolling everywhere else, including when the OS itself turns landscape.
function installPanelScroll(layer) {
  let drag,frame;
  const areas='#scroll,.welcome-body,.sheet-scroll,#credit-scroll,#license-view,#layout-tools,#msg-body,#message,.hold-card';
  function stop(){
    drag=null;
    cancelAnimationFrame(frame);
  }
  // Native range gestures may also lock to the unrotated screen axis.
  function slide(range,clientY){
    const rect=range.getBoundingClientRect(),before=range.value;
    const pos=clamp((clientY-rect.top)/rect.height,0,1);
    range.valueAsNumber=Number(range.min)+pos*(range.max-range.min);
    if(range.value!==before)range.dispatchEvent(new Event('input',{bubbles:true}));
  }
  layer.addEventListener('touchstart',e=>{
    stop();
    if(!pad.rotated||e.touches.length!==1)return;
    const range=e.target.closest('input[type=range]:enabled');
    let box=e.target.closest(areas);
    while(box&&box.scrollHeight<=box.clientHeight)box=box.parentElement?.closest(areas);
    if(!box&&!range)return;
    if(range&&e.cancelable)e.preventDefault();
    const {x,y}=pad.local(e.touches[0]);
    drag={box,range,x,y,time:e.timeStamp,speed:0,axis:null};
  },{passive:false});
  layer.addEventListener('touchmove',e=>{
    if(!drag)return;
    if(!pad.rotated||e.touches.length!==1){stop();return;}
    const {x,y}=pad.local(e.touches[0]);
    const dy=drag.y-y;
    if(!drag.axis){
      const dx=Math.abs(x-drag.x);
      if(Math.max(dx,Math.abs(dy))<6)return;
      drag.axis=dx>Math.abs(dy)?'x':'y';
    }
    if(e.cancelable)e.preventDefault();
    if(drag.axis==='x'){
      if(drag.range)slide(drag.range,x);
      return;
    }
    if(!drag.box)return;
    const dt=Math.max(8,e.timeStamp-drag.time);
    drag.speed=clamp(dy/dt,-2.5,2.5);
    drag.time=e.timeStamp;
    drag.y=y;
    drag.box.scrollTop+=dy;
  },{passive:false});
  layer.addEventListener('touchend',e=>{
    const last=drag;
    drag=null;
    if(!last)return;
    if(last.range&&last.axis!=='y'){
      slide(last.range,e.changedTouches[0].clientY);
      return;
    }
    if(last.axis!=='y'||!last.box)return;
    // A swipe beginning on a tool, disclosure or switch must not tap it.
    if(e.cancelable)e.preventDefault();
    if(e.timeStamp-last.time>80||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const {box}=last;
    let speed=last.speed,time=performance.now(),top=box.scrollTop;
    function coast(now){
      if(!pad.rotated||!box.clientHeight||Math.abs(speed)<.04)return;
      const dt=clamp(now-time,0,40);
      time=now;
      top+=speed*dt;
      box.scrollTop=top;
      speed*=Math.exp(-dt/155);
      if(top>0&&top<box.scrollHeight-box.clientHeight)frame=requestAnimationFrame(coast);
    }
    frame=requestAnimationFrame(coast);
  },{passive:false});
  layer.addEventListener('touchcancel',stop,{passive:true});
  window.addEventListener('resize',stop);
  window.addEventListener('blur',stop);
}
installPanelScroll(byId('layer'));
installPanelScroll(byId('intermission'));
