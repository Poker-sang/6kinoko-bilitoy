// Optional check used by stages.cjs. Measure the real final blit, then
// exercise the same C++ suspend/resume entry points as the browser host.
module.exports=async function verifyRestoration(page){
  await page.evaluate(()=>{
    const canvas=document.querySelector('#screen'),gl=canvas.getContext('webgl2');
    const blit=gl.blitFramebuffer.bind(gl);
    let capture=null;
    gl.blitFramebuffer=(...args)=>{
      blit(...args);
      if(!capture)return;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER,null);
      gl.readPixels(0,0,640,480,gl.RGBA,gl.UNSIGNED_BYTE,capture);
      capture=null;
    };
    const from=new Uint8Array(640*480*4),to=new Uint8Array(from.length);
    function wait(name,fn){
      return new Promise((resolve,reject)=>{
        const id=setTimeout(()=>reject(Error('Timeout waiting for '+name)),6000);
        canvas.addEventListener(name,e=>{e.preventDefault();clearTimeout(id);resolve();},{once:true});
        fn();
      });
    }
    window.restoreSample=async({batch,checkLoss})=>{
      capture=from;steps(batch?3:1);
      if(capture)throw Error('No sample frame');
      const pixels=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',from)),
        v=>v.toString(16).padStart(2,'0')).join('');
      if(!checkLoss)return {pixels};
      const start=mod._k6_frame_count(),before=mod._k6_allocated();
      const top=()=>mod.HEAPU8.buffer.byteLength;
      sound.pause(true);

      const ext=gl.getExtension('WEBGL_lose_context');
      await wait('webglcontextlost',()=>ext.loseContext());
      mod._k6_gpu_suspend(1);
      await new Promise(r=>setTimeout(r,120));
      await wait('webglcontextrestored',()=>ext.restoreContext());
      const asleep=mod._k6_allocated();
      capture=to;
      const t0=performance.now();
      const code=mod._k6_gpu_resume();
      const ms=Math.round(performance.now()-t0);
      if(code!==0||capture)throw Error('No restored frame, status '+code);
      if(mod._k6_frame_count()!==start)throw Error('Clock moved during restoration');
      let delta=0;
      for(let i=0;i<from.length;i++)if(from[i]!==to[i])delta++;
      const brk=new Uint32Array(mod.HEAPU8.buffer,mod._k6_memory(),5)[0];
      const awake=mod._k6_allocated();
      sound.pause(false);
      return {pixels,delta,before,asleep,awake,ms,brk,heap:top()};
    };
  });
  return async name=>{
    const result=await page.evaluate(config=>window.restoreSample(config),
      {batch:!!process.env.K6_BATCH,checkLoss:!!process.env.K6_RESTORE});
    if(result.delta)throw Error(name+' changed pixels after restore '+result.delta);
    return result;
  };
};
