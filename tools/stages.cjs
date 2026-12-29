// Exercise real ACT files through their original stage loader. This checks
// initialization and first frames, not playthrough, scoring, or exits.
const lab=require('./lab.cjs');
const assert=require('node:assert/strict');
const ids=[
  's01','01 02 03 04 05 06 07 10 s01','01 02 03 04 05 06 07 10 s01',
  '01 02 03 04 05 06 07 08 10 s01','01 02 03 04 05 06 07 08 09 10 s01',
  '01 02 03 04 05 06 07 10 s01','01 02 03 04 05 06 07 08 10 s01',
  '01 02 03 04 05 06 07 08 10 s01','01 02 10 11'
];
const defaults=ids.flatMap((s,w)=>s.split(' ').map(id=>'w'+w+'-'+(id.startsWith('s')?'':'c')+id+'a.act'));
const stages=process.argv[2]==='--all' ? defaults.concat(require('./rooms.json')).sort() :
  process.argv.length>2 ? process.argv.slice(2) : defaults;
lab(async({page,route,actors,vm,shot,save,step,errors,browser})=>{
  await route('180 2:16 150 3:16 180 25:2 40 3:16 196');
  assert.equal(await vm('return stageName;'),'w1-c01a.act');
  const results=[],bad=[];
  const restore=process.env.K6_RESTORE||process.env.K6_PIXELS?await require('./verify-restoration.cjs')(page):null;
  const frames=restore&&process.env.K6_BATCH?180:182;
  let high=0;
  for(const name of stages){
    if(!/^w\d-[csb]\d{2}[a-z]?\.act$/.test(name))throw Error('Invalid test stage '+name);
    const before=errors.length;
    // These rooms need the previous room's lettered warp to select the
    // right starting point or to preserve the START_JUMP state.
    const letter={'w1-c04b.act':65,'w1-c04c.act':66,'w6-c07b.act':65,
      'w6-c08b.act':65,'w7-c01b.act':65,'w7-c02b.act':65,
      'w7-c02c.act':67,'w7-c10b.act':65,'w7-c10c.act':66}[name];
    const load=letter&&process.argv[2]==='--all'
      ? await vm('stageWarpTarget='+letter+';warp[stageWarpTarget].call(getroottable());LoadStage(stageNameNext);return stageName;')
      : await vm('InitStage("'+name+'");return stageName;');
    const error=load.startsWith('ERROR');
    if(!error) {
      // The W7 drop has alternating spikes. Steer through the shaft with
      // ordinary right / left / right input so the sample is a live player.
      if(name==='w7-c01b.act' && process.argv[2]==='--all'){
        await route('38:2 22 33:1 11 40:2 '+(frames-144));
      } else await step(frames);
    }
    // Read the state at the sampled image, always tick 183 whether the
    // final display contained one or three updates.
    const restored=restore&&!error?await restore(name):null;
    const state=await vm('return stageName+" "+stageBgm+" "+(typeof player)+" "+time;');
    const p=await vm('return player.x+" "+player.y;');
    const [playing,memory,allocated]=await page.evaluate(()=>[!!mod._k6_playing(),mod.HEAPU8.byteLength,mod._k6_allocated()]);
    const {x,y,count}=await actors();
    high=Math.max(high,memory);
    const valid=!error && state.startsWith(name+' ') && !p.startsWith('ERROR') && count>0 && errors.length===before
      && (process.argv[2]!=='--all' || playing);
    const result={name,load,state,p,playing,x,y,count,memory,allocated,valid,errors:[...new Set(errors.slice(before))]};
    if(!valid)bad.push(name);
    if(restored)result.restore=restored;
    results.push(result);save('stages.json',results);
    if(!valid || results.length%20===0)console.log(results.length,name,state,p,count,playing?'play':'other',valid?'ok':'CHECK '+load);
    await shot(name.slice(0,-4));
  }
  console.log('SUMMARY',browser.version(),results.length,'checked',results.filter(r=>r.playing).length,'play, max heap',high,'review',bad.join(', '));
  assert.deepEqual(bad,[]);
}).catch(e=>{console.error(e);process.exitCode=1;});
