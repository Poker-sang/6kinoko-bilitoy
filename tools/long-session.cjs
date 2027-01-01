// Development ZIP only. Use normal game input for clear, death and retry.
// No test in this file calls the collector or modifies player progress.
const assert=require('node:assert/strict');
const lab=require('./lab.cjs');
const sequence=require('./level-one.json');

lab(async({page,route,vm,step,save,browser,errors})=>{
  await page.evaluate(()=>sound.mute(true));
  const sample=()=>page.evaluate(()=>({
    stage:inspect('return stageName;'),
    life:+inspect('return life;'),
    score:+inspect('return score;'),
    stars:+inspect('return star;'),
    gc:mod._k6_gc_count(),slots:mod._k6_bgm_slots(),
    heap:mod.HEAPU8.byteLength,used:mod._k6_allocated(),
    voices:sound.voices.size,frame:mod._k6_frame_count()
  }));
  await route(sequence.enter);
  const start=await sample();
  assert.equal(start.stage,'w1-c01a.act');
  const rounds=[];
  for(let i=1;i<=20;i++) {
    if(i>1)await route('3:16 196');
    const entry=await sample();
    assert.equal(entry.stage,start.stage);
    await route(sequence.play);
    assert.equal((await sample()).gc,entry.gc,'collection while running or jumping');
    await step(901);
    const map=await sample();
    assert.equal(map.stage,'c01a');
    assert.equal(map.life,5);
    assert.equal(map.stars,i*9);
    assert.equal(map.score,i*3400);
    assert.equal(map.gc,entry.gc+1,'world transition');
    if(i>1)assert.equal(entry.gc,rounds.at(-1).gc+1,'stage transition');
    assert.equal(map.heap,start.heap);
    rounds.push(map);
  }
  const spread=(rows,key)=>Math.max(...rows.map(r=>r[key]))-Math.min(...rows.map(r=>r[key]));
  save('clears.json',rounds);
  // Allow allocator alignment and decoder/camera warm-up. A single missed
  // stage cycle used to retain about 44 KiB on every return to the map.
  const warm=rounds.slice(1);
  assert.ok(spread(warm,'used')<64*1024,'map memory keeps growing');
  assert.equal(spread(warm,'slots'),0);
  assert.equal(spread(warm,'voices'),0);
  console.log('PASS',browser.version(),'20 clears, allocated range',spread(warm,'used'),'bytes, music slots',warm[0].slots);

  // Run directly into the first enemy, then start the same level again.
  await route('3:16 196 155:34 540');
  const dead=await sample();
  assert.equal(dead.stage,'c01a');
  assert.equal(dead.life,4);
  await route('3:16 196');
  const retry=await sample();
  assert.equal(retry.stage,start.stage);
  assert.equal(retry.life,4);
  assert.equal(retry.gc,dead.gc+1);
  await route(sequence.play+' 901');
  const cleared=await sample();
  assert.equal(cleared.stage,'c01a');
  assert.equal(cleared.life,4);
  assert.ok(cleared.score>dead.score);
  save('retry.json',{dead,retry,cleared});
  console.log('PASS death, re-entry and clear',cleared.score,cleared.life);

  // Cross all 16-bit request indices without allocating a decoder per
  // request. Hold one asset, repeatedly supersede pending music through
  // the real bindings, then play a track that is always preloaded.
  await route('3:16 196');
  await vm('StopBgm();');
  await step(75);
  const music=await page.evaluate(()=>{
    const old=mod.musicReady;
    const burst=16,iterations=4097;
    const source='PlayBgm("data/bgm/wd8.ogg",0,0,true);'.repeat(burst)+'return "ok";';
    let requested=0;
    mod.musicReady=name=>{
      if(name==='data/bgm/wd8.ogg'){requested++;return false;}
      return old?.(name)??true;
    };
    let warm,high=0;
    try {
      for(let i=0;i<iterations;i++) {
        if(inspect(source)!=='ok')throw Error('BGM stress command failed');
        steps(1);
        if(i===2)warm=mod._k6_bgm_slots();
        high=Math.max(high,mod._k6_bgm_slots());
      }
      inspect('StopBgm();');
      steps(1);
    }finally{mod.musicReady=old;}
    inspect('PlayBgm("data/bgm/st1.ogg",0,0,true);');
    steps(6);
    const songs=[...sound.voices.values()].filter(v=>v.stream&&v.active&&v.queue[0]?.bytes>0);
    return {calls:iterations*burst,requested,warm,high,playing:songs.length,heap:mod.HEAPU8.byteLength};
  });
  save('music.json',music);
  assert.ok(music.requested>=music.calls);
  assert.equal(music.high,music.warm);
  assert.ok(music.high<=18);
  assert.equal(music.playing,1);
  assert.equal(music.heap,start.heap);
  assert.deepEqual(errors,[]);
  console.log('PASS superseded requests and subsequent Vorbis playback',JSON.stringify(music));
}).catch(e=>{console.error(e);process.exitCode=1;});
