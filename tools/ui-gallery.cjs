// Keep the three WebGL captures intact. A fourth, optional art view applies
// the runtime patches to the original Japanese cards at native resolution.
// Capture cn-ui and cn-ui-tc first (see docs/汉化说明.md). The raw
// Japanese frame is identical in both sessions and is embedded only once.
const fs=require('node:fs'), path=require('node:path');
const src=path.resolve(__dirname,'..');
const captures=path.join(src,'test-results',process.env.K6_GALLERY_ZH||'cn-ui');
const traditional=path.join(src,'test-results',process.env.K6_GALLERY_HANT||'cn-ui-tc');
const screens=[
  ['main','主菜单','选择 A、B、C 三个存档中的一个，按跳跃开始游戏。'],
  ['counts','通关数','用 0、12、55 三组样例检查双位数、彩色槽位字母和中文之间的间距。'],
  ['erase','删除存档','光标默认停在“返回”。选中槽位再确认会立即删除对应存档。'],
  ['config','按键设置','方向、跳跃、奔跑、道具和暂停的按键映射沿用原版。'],
  ['world','世界地图','在世界地图按暂停，可查看存档次数、用时和收集进度。'],
  ['badges','统计与成就','这里用测试数据展示全部 11 项成就，含后期角色和通关信息。'],
  ['warning','返回确认','未保存的进度会丢失。可在各地的香霖堂顶起 SAVE 方块存档。'],
  ['cleared','已通关关卡','重玩已通关的关卡时，暂停菜单里多出“返回世界地图”。'],
  ['card-2HEAD','二头身','触屏默认自动奔跑。按住黄色动作键搬运，滑到跳跃可带着物品跳。','#efa962'],
  ['card-4HEAD','四头身','从下方顶碎图中的普通方块。','#69b3e8'],
  ['card-MIKO','巫女','按黄色键或键盘 X 键发射阴阳玉。','#efc459'],
  ['card-USA','兔耳','下落时再按一次跳跃，可以跳得更远。','#ef805c'],
  ['card-SUWA','青蛙','斜下可缓慢移动。在水中，向上浮起，向下潜水。','#c9dc59'],
  ['card-8HEAD','八头身','可以从侧面撞碎两种方块，也可以撞倒敌人。','#ee6a6a'],
  ['card-1HEAD','一头身','加速进入滚动状态，撞墙后会减速。','#9ed872'],
  ['card-TEN','要石','可以推动要石，按黄色键或键盘 X 键发射要石。','#eb8fdc'],
  ['card-UFO','飞碟','可在四个方向上移动。一段时间后飞碟会爆炸，魔理沙恢复二头身。','#91aced']
];
const png=file=>'data:image/png;base64,'+fs.readFileSync(file).toString('base64');
const patches=require('./bake-help.cjs').overlays();
if(screens.filter(row=>row[0].startsWith('card-')).length!==patches.length)throw Error('Missing help art');
const data=screens.map(([id,name,caption,color])=>{
  const ja=png(path.join(captures,id+'-ja.png'));
  if(ja!==png(path.join(traditional,id+'-ja.png')))throw Error('Mismatched Japanese frames for '+id);
  const zh=png(path.join(captures,id+'.png')),hant=png(path.join(traditional,id+'.png'));
  if(zh===hant || ja===zh || ja===hant)throw Error('Missing language switch at '+id);
  const patch=id.startsWith('card-')?'data:image/png;base64,'+patches.shift().toString('base64'):undefined;
  return {id,name,caption,color,zh,hant,ja,patch};
});
const html=fs.readFileSync(path.join(__dirname,'ui-gallery.html'),'utf8')
  .replace('@@TITLE_ART@@',png(path.join(src,'web/title.png'))).replace('@@FRAMES@@',JSON.stringify(data));
const out=path.join(src,'release','菜单与帮助对照.html');
fs.mkdirSync(path.dirname(out),{recursive:true});fs.writeFileSync(out,html);
console.log('Wrote',screens.length,'sets of three game frames to',out,fs.statSync(out).size);
