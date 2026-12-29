// Build a standalone, offline preview from the actual controller. No engine,
// browser storage, game logic or network requests.
const fs=require('node:fs'), path=require('node:path');
const root=path.resolve(__dirname,'..');
const web=name=>path.join(root,'web',name);
const read=file=>fs.readFileSync(web(file),'utf8');
const uri=(file,type)=>'data:image/'+type+';base64,'+fs.readFileSync(web(file)).toString('base64');
const source=read('index.html');
const stick=source.slice(source.indexOf('    <div id="stick"'),source.indexOf('    <button class="key jump"'))
 .replace('八方向摇杆','八方向十字键').replace('./dpad.webp',uri('dpad.webp','webp'));
const css=read('shell.css').replaceAll('./leaves.svg',uri('leaves.svg','svg+xml')).replaceAll('./title.png','none');
const app=String.raw`(()=>{
 const readout=byId('state'),demo=byId('demo');
 const arrows=['回正','左','右','回正','上','左上','右上','上','下','左下','右下','下'];
 const print=()=>{readout.textContent=arrows[pad.published&15]||'回正';};
 prefs.padStyle='cross';
 const buzz=byId('buzz');
 buzz.hidden=typeof navigator.vibrate!=='function';
 buzz.onclick=()=>{
   prefs.vibrate=!prefs.vibrate;
   if(prefs.vibrate&&!touchPulse(12)){
     prefs.vibrate=false;
     buzz.textContent='浏览器未允许振动';
   } else buzz.textContent=prefs.vibrate?'触摸振动 · 开':'触摸振动 · 关';
   buzz.setAttribute('aria-pressed',String(prefs.vibrate));
 };
 pad.targets=[];
 rocker.show(true);
 function resize(){
   const b=stick.getBoundingClientRect();
   pad.anchor={x:b.x+b.width/2,y:b.y+b.height/2,r:b.width/2};
   pad.clear();print();
 }
 let timer=0;
 function stop(){
   clearTimeout(timer);timer=0;
   demo.textContent='播放演示';pad.clear();print();
 }
 function start(){
   stop();
   const seq=[0,2,0,1,0,4,0,8,0,2,6,4,5,1,9,8,10,2,0];
   demo.textContent='停止演示';
   function next(){
     const m=seq.shift();
     pad.gamepad=m;pad.refresh();print();
     if(seq.length)timer=setTimeout(next,m?340:210);else stop();
   }
   next();
 }
 demo.onclick=()=>timer?stop():start();
 for(const [event,phase] of [['pointerdown','down'],['pointermove','move'],['pointerup','up'],['pointercancel','cancel'],['lostpointercapture','cancel']]){
   document.addEventListener(event,e=>{
     if(e.target.closest('button'))return;
     if(phase==='down'&&timer)stop();
     pad.pointer(e,phase);print();
   },{passive:false});
 }
 for(const name of ['keydown','keyup'])addEventListener(name,e=>{
   if(!e.code.startsWith('Arrow'))return;
   if(timer)stop();
   pad.key(e,name==='keydown');print();
 });
 addEventListener('resize',resize);
 addEventListener('blur',stop);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
 document.addEventListener('contextmenu',e=>e.preventDefault());
 new ResizeObserver(resize).observe(stick);
 resize();
})();`;
const html=`<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>十字键试按 · 魔理沙と6つのキノコ</title>
<style>${css}
#shell{inset:0;display:grid;place-items:center;padding:12px max(12px,env(safe-area-inset-right)) 12px max(12px,env(safe-area-inset-left))}
main{display:flex;flex-direction:column;align-items:center;gap:clamp(14px,4vh,32px)}
#stick{position:relative;left:auto;top:auto;--pad:min(310px,78vw,51vh);touch-action:none}
#stick>*{pointer-events:none}
#state{font-size:18px;letter-spacing:.1em;font-weight:700}
#demo{background:linear-gradient(#496c5b,#2d5045);border-radius:99px;box-shadow:inset 0 1px 0 #dcffdc66,0 3px 0 1px #0b2421;padding:12px 24px;font-size:15px;font-weight:700}
#buzz{color:#c9dcbc;border:1px solid #bfd6bc69;border-radius:99px;padding:8px 16px;font-size:14px}
#buzz[aria-pressed=true]{background:#ffcf77;color:#193631;border-color:#ffcf77}
#demo:active,#buzz:active{transform:translateY(2px)}
section{display:flex;flex-direction:column;align-items:center;gap:14px}
p{font-size:14px;color:#dae4c8;margin:0}
@media(max-height:450px) and (min-aspect-ratio: 13/10){main{flex-direction:row;gap:7vw}#stick{--pad:min(270px,39vw,78vh)}}
@media(max-height:420px) and (max-width:490px){main,section{gap:10px}#stick{--pad:min(45vw,50vh)}p{font-size:12px}}
</style>
<div id="shell" class="dpad">
<div class="engraving"></div>
<main>${stick}
<section><output id="state">回正</output><p>按住滑动，或按键盘方向键</p><button type="button" id="demo">播放演示</button><button type="button" id="buzz" aria-pressed="false" hidden>触摸振动 · 关</button></section>
</main></div>
<script>${read('dpad.js')}
${read('controls.js')}
${app}</script></html>`;
const out=path.join(root,'release','十字键试按.html');
fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,html);
console.log(out,fs.statSync(out).size);
