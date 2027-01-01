// Move the Web Audio playback clock without sleeping. Exercise the actual
// decoder, circular buffer, queue and loop markers with a slow level load.
const lab=require('./lab.cjs');
const assert=require('node:assert/strict');
const sequence=require('./level-one.json');
lab(async({page,route,vm,step,save})=>{
  await page.evaluate(()=>sound.mute(true));
  await route(sequence.enter);
  await vm('StopBgm();');
  await step(75);
  const result=await page.evaluate(async()=>{
    const ctx=sound.ctx;
    await ctx.suspend();
    let now=ctx.currentTime;
    Object.defineProperty(ctx,'currentTime',{configurable:true,get:()=>now});
    const gapStart=sound.gaps,blocks=[];
    const original=sound.schedule.bind(sound);
    sound.schedule=(voice,offset,size)=>{
      if(voice.stream&&size)blocks.push({offset,size,pcm:mod.HEAPU8.slice(voice.ptr+offset,voice.ptr+offset+size)});
      original(voice,offset,size);
    };
    const song=()=>[...sound.voices.values()].find(v=>v.active&&v.stream);
    const command=s=>{
      const res=inspect(s+';return "ok";');
      if(res!=='ok')throw Error(res);
    };
    const tick=sec=>{now+=sec;steps(1);};
    command('PlayBgm("data/bgm/wd1.ogg",0,0,true)');
    let maxQueue=0;
    const stalls=[];
    // 32 blocks fill the 1 MiB ring. Force stalls on both sides of wraps.
    const delayed=[10,361,773,1177];
    for(let i=0;i<1470;i++){
      const stall=delayed.includes(i);
      if(stall)stalls.push(Math.round(1000*(song().queue.at(-1).end-now)));
      tick(stall ? .425 : .016);
      const voice=song();
      if(!voice)throw Error('Lost music at '+i);
      maxQueue=Math.max(maxQueue,voice.queue.length);
    }
    let wrapped=0;
    for(let i=0;i<blocks.length;i++){
      const b=blocks[i];
      if(b.size!==32768||b.offset!==(i*32768)%1048576)throw Error('Discontinuous PCM block '+i);
      if(i&&b.offset===0)wrapped++;
    }
    const pcm=new Uint8Array(128*32768);
    for(let i=0;i<128;i++)pcm.set(blocks[i].pcm,i*32768);
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pcm)),v=>v.toString(16).padStart(2,'0')).join('');
    const gaps=sound.gaps-gapStart;
    const pos=song().queue[0],cut=(pos.offset+Math.floor(Math.max(0,now-pos.start)*song().rate)*song().frame)%song().size;
    // Test the output voice directly. The game scripts replace PauseBgm.
    const id=[...sound.voices].find(([,v])=>v===song())[0];
    sound.control(id,2,0);
    if(song())throw Error('Music still playing after pause');
    tick(1);
    sound.control(id,1,1);
    if(!song()||song().queue[0].offset!==cut)throw Error('Pause lost playback position');
    command('StopBgm()');tick(.016);
    if(song())throw Error('Stop failed');
    // Finite cues must retain the original end-of-stream timing.
    command('PlayBgm("data/bgm/dead.ogg",0,0,false)');
    let cueTicks=0,maximum=0;
    do{tick(.016);cueTicks++;maximum=Math.max(maximum,song()?.queue.length||0);}while(song()&&cueTicks<1000);
    return {digest,stalls,maxQueue,gaps,wrapped,cut,cueTicks,maximum};
  });
  save('audio.json',result);console.log('Playback clock',JSON.stringify(result));
  assert.ok(result.wrapped>=4);
  assert.equal(result.gaps,0);
  assert.ok(result.maxQueue<=4);
  assert.ok(result.stalls.every(ms=>ms>=425));
  assert.ok(result.cueTicks>1&&result.cueTicks<1000);
  assert.ok(result.maximum<=2);
}).catch(e=>{console.error(e);process.exitCode=1;});
