// Isolated dev-only UI regression. This creates artificial values in the
// in-memory test VM to get all cards, badges and two-digit counts on screen.
// No browser profile or saves from a player are loaded, written or exported.
const lab=require('./lab.cjs');
const assert=require('node:assert/strict');
const shapes=['2HEAD','4HEAD','MIKO','USA','SUWA','8HEAD','1HEAD','TEN','UFO'];
lab(async({page,step,route,vm,shot})=>{
  const down='3:8 12 ',up='3:4 12 ',ok='3:16 35 ',pause='3:128 40 ';
  const mode=async(name,n)=>assert.equal(await vm('return '+name+'.global.menuType;'),String(n),name);
  const clip=(x,y,width,height)=>page.screenshot({clip:{x,y,width,height}});
  const preferred=process.env.K6_HANT?2:1;
  const change=async ja=>{
    await page.evaluate(edition=>mod._k6_menu_language(edition),ja?0:preferred);
    await step(2);
  };
  const compare=async(name,box,keep)=>{
    const zh=await clip(...box), fixed=await clip(...keep);
    await change(true);
    const jp=await clip(...box);
    const tag=({title:'main',settings:'config',awards:'badges'})[name]||
      (shapes.includes(name)?'card-'+name:name);
    await shot(tag+'-ja');
    assert.ok(!zh.equals(jp),name+' words did not change');
    assert.ok(fixed.equals(await clip(...keep)),name+' artwork changed');
    await change(false);
    assert.ok(zh.equals(await clip(...box)),name+' did not revert');
  };
  const pair=async name=>{
    await shot(name);
    await change(true);await shot(name+'-ja');await change(false);
  };
  await change(false);
  await route('180 2:16 150');
  await mode('TitleMenu',0);
  await shot('main');
  await compare('title',[235,311,128,85],[34,38,572,149]);
  assert.equal(await vm('savedata[1].result.clearCount=12;savedata[2].result.clearCount=TOTAL_STAGE;return TOTAL_STAGE;'),'55');
  await step(5);await shot('counts');
  await compare('counts',[366,216,71,84],[306,217,29,83]);
  await route(down.repeat(3)+ok);
  await mode('TitleMenu',1);
  assert.equal(await vm('return TitleMenu.global.cursorPos[1];'),'3');
  await pair('erase');
  // Default cursor is "Back". Do not select any of the three other rows.
  await route(ok+down+ok);await mode('TitleMenu',2);
  await shot('config');
  await compare('settings',[176,314,95,114],[319,310,20,95]);
  await route(up+ok);await mode('TitleMenu',0);
  await route(up.repeat(4)+ok+'155');
  assert.equal(await vm('return stageName;'),'marisahouse');
  await route(pause);await mode('WorldPause',0);await pair('world');
  await route(down+ok);await mode('WorldPause',1);await shot('warning');
  await compare('warning',[171,65,176,54],[123,72,42,35]);
  await route(ok+up+ok);await step(25);
  for(const flag of ['w1clear','w2clear','w3clear','w4clear','w5clear','w6clear','w7clear','w8clear','redstar_complete','exclear']){
    assert.equal(await vm('currentSavedata.result.'+flag+'=true;return 1;'),'1');
  }
  await vm('local v=currentSavedata.result;v.savecount=22;v.itembuy=37;v.dead=124;v.startotal=99999;v.playtime=969600;v.clearCount=TOTAL_STAGE;score=456700;return 0;');
  await route(pause);await mode('WorldPause',0);await shot('badges');
  await compare('awards',[65,238,188,219],[32,238,30,219]);
  await route(ok+'25:2 40 3:16 196 '+pause);
  assert.equal(await vm('return stageName;'),'w1-c01a.act');
  await mode('StagePause',0);
  assert.equal(await vm('return StagePause.global.menuItemCount;'),'3');
  await shot('first');
  const card=new Set();
  for (const type of shapes) {
    const original=await vm('local a=player.user.type;player.user.type=TYPE_'+type+';StagePause.global.SetDocumentImage();player.user.type=a;return a;');
    assert.equal(original,await vm('return player.user.type;'));
    await step(3);
    await shot('card-'+type);
    await compare(type,[48,261,416,151],[49,232,413,28]);
    card.add((await clip(48,261,416,151)).toString('base64'));
  }
  assert.equal(card.size,9);
  await route(ok);
  await vm('currentStagedata.clear=1;return 1;');
  await route(pause);
  assert.equal(await vm('return StagePause.global.menuItemCount;'),'4');
  await pair('cleared');
  await route(up+ok);await mode('StagePause',2);await shot('hide');
  console.log('PASS title, 0/12/55, back, bindings, warning, statistics, 11 awards, 9 forms, 3/4 options, hide and JA/ZH round trips');
}).catch(e=>{console.error(e);process.exitCode=1;});
