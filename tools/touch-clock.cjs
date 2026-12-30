// One real browser update per virtual 16 ms. Only DOM pointer inputs drive play.
module.exports=async page=>{
  await page.addInitScript(()=>{
    const raf=window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame=callback=>{
      if(callback.name!=='draw')return raf(callback);
      window.drawOnce=callback;
      return 10000001;
    };
    let ms=1000;
    window.tick=()=>{
      if(!window.drawOnce)throw Error('No frame available');
      const draw=window.drawOnce;window.drawOnce=null;
      window.timelineMs=ms+16-1000;
      draw(ms+=16);
    };
    window.readGame=expression=>{
      const {mod}=inspectGame();
      const ptr=mod._k6_scratch();
      mod.HEAPU8.set(new TextEncoder().encode('return ""+('+expression+');\0'),ptr);
      return mod.UTF8ToString(mod._k6_inspect());
    };
    let held=0;
    window.playRoute=sequence=>{
      const pad=inspectGame().pad;
      for(const item of sequence.split(/\s+/)){
        const [frames,mask=0]=item.split(':').map(Number);
        // Ignore the recording's X bit. Touch auto-run supplies only Run.
        // This route never presses the yellow action button.
        for(const up of [true,false]){
          for(const [key,id,dx,dy] of [[1,'stick',-.7,0],[2,'stick',.7,0],[4,'stick',0,-.7],[8,'stick',0,.7],[16,'jump',0,0],[128,'pause',0,0]]){
            if(!((held^mask)&key) || !!(mask&key)===up)continue;
            const box=document.getElementById(id),pt=id==='stick'?pad.anchor:pad[id];
            box.dispatchEvent(new PointerEvent(up?'pointerup':'pointerdown',{
              bubbles:true,cancelable:true,pointerType:'touch',pointerId:id==='jump'?2:id==='pause'?3:1,
              clientX:pt.x+pt.r*dx,clientY:pt.y+pt.r*dy}));
          }
        }
        held=mask;
        const end=inspectGame().ticks+frames;
        while(inspectGame().ticks<end)tick();
      }
      return [readGame('stageName'),readGame('life'),readGame('score'),readGame('star'),inspectGame().ticks];
    };
  });
};
