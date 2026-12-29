const lab=require('./lab.cjs');
const assert=require('node:assert/strict');
const input=process.argv.slice(2).join(' ') || '24:34 24:50 32:34 24:50 24:34 30:50 25:34 9:33 18:32';
lab(async({page,route,actors,vm,save,shot,step})=>{
  await route('180 2:16 150 3:16 180 25:2 40 3:16 196');
  assert.equal(await vm('return stageName;'),'w1-c01a.act');
  const calc=await vm('local n=casti2f(1065353216);return castf2i(n+casti2f(855638016))+" "+castf2i(cos(casti2f(1062670532)));');
  assert.equal(calc,'1065353217 1059772924','Modern VM upward sum and cos regression');
  const start=Number(process.env.K6_FROM)||0;
  const rows=[];
  for(const token of input.split(/\s+/)){
    const [n,m=0]=token.split(':').map(Number);
    const batch=await page.evaluate(([n,m])=>{
      const out=[],b=new ArrayBuffer(4),i=new Int32Array(b),f=new Float32Array(b);
      for(let k=0;k<n;k++){
        steps(1,m);
        const {x,y,count}=actors();
        const state=inspect('return castf2i(player.x)+" "+castf2i(player.y)+" "+castf2i(player.vx)+" "+castf2i(player.vy);');
        if(state.startsWith('ERROR')){out.push([m,null,null,null,null,x,y,count]);continue;}
        out.push([m,...state.split(' ').map(num=>{i[0]=Number(num);return f[0];}),x,y,count]);
      }
      return out;
    },[n,m]);
    rows.push(...batch);
    if(rows.length<start)continue;
    console.log(rows.length,token,batch.at(-1).slice(1,5).map(x=>x?.toFixed(2)).join(' '),await vm('return stageName+" "+life+" "+score;'));
    await shot('f'+rows.length);
  }
  save('player.json',rows);
  save('input.txt',input);
  console.log('end',await vm('return stageName+" "+life+" "+score;'));
}).catch(e=>{console.error(e);process.exitCode=1;});
