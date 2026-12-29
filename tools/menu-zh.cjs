// Source of the Simplified Chinese menu labels. All coordinates are in the
// original sprite sheets. ACT still moves, clips and fades the sheets. Leave
// the digits, slot letters, stars, button symbols and cursor to the game.
const sheets = [];
const page = (id, w, h, mode='Clear') => {
  const words = [];
  sheets.push({id:'data/system/'+id+'.cv2', w, h, mode, words});
  // x is the leading edge of the first character. y is the ink centerline.
  return (x,y,text,style='menu',color='White')=>words.push({x,y,text,style,color});
};

for (const removing of [false,true]) {
  const put=page('title/title_menu'+(removing?2:1),256,removing?160:192,'Slots');
  for(const y of [16,48,80]) {
    put(42,y,'魔理沙','slot');
    // A two-digit clear count ends just before x=144.
    put(145,y,'关','slot');
    put(170,y,removing?'立即删除':'开始游戏','action');
  }
  const commands=removing?['返回']:['删除存档','按键设置','退出游戏'];
  commands.forEach((text,n)=>put(42,112+32*n,text));
}

const config=page('config/config_menu',512,256);
config(309,24,'键盘','option','Green');
config(403,24,'手柄','option','Rose');
['上','下','左','右','跳跃／确定','奔跑／取消','道具','暂停','返回'].forEach((s,i)=>
  config(176,48+i*24,s,'option',({4:'Yellow',5:'Red',6:'Sky'})[i]||'White'));
// These four labels share an atlas with the game's Latin key names.
const keys=page('config/config_moji1',512,512,'KeyNames');
for(const [x,y,t] of [[0,224,'假名'],[64,240,'转换'],[192,240,'无转换'],[256,288,'汉字']])
  keys(x+1,y+8,t,'smallKey','Key');

const world=page('pause/wp_menu',256,64);
world(18,16,'继续游戏');
world(18,48,'返回标题画面');
for (const short of [false,true]) {
  const stage=page('pause/gp_menu'+(short?2:1),320,128);
  stage(18,16,'继续游戏');
  if(!short)stage(18,48,'返回世界地图');
  stage(18,80,'返回标题画面');
  stage(18,112,'隐藏菜单');
}

const warn=page('pause/gp_yesno',320,160,'Warning');
warn(75,25,'未保存的进度将会丢失。','warning','Cream');
warn(75,43,'确定要返回标题画面吗？','warning','Cream');
warn(75,61,'可在各地的香霖堂存档。','warning','Cream');
warn(146,94,'是');
warn(146,126,'否');

const right=page('pause/wp_right',256,256,'Stats');
['存档次数','购买道具次数','死亡次数','获得数','游戏时间','得分'].forEach((s,i)=>
  right(i===3?35:18,24+i*32,s,'stat'));
const achievements=[
  '给爱丽丝上了一课',
  '从因幡帝手中收回蘑菇',
  '从帕秋莉手中收回蘑菇',
  '从妖梦手中收回蘑菇',
  '从阿空手中收回蘑菇',
  '从早苗手中收回蘑菇',
  '从鵺手中收回蘑菇',
  '从三月精手中收回全部蘑菇',
  '通关所有关卡',
  '收集所有关卡的红星',
  '通关所有额外关卡'
];
achievements.forEach((s,i)=>{
  const result=page('pause/wp_result['+String(i+1).padStart(2,'0')+']',256,20,'Award');
  result(65,10,s,'award');
});

// Keep the original block examples in the nine illustrated move cards.
const move=['左右','向左或向右移动。'];
const up=['上','向上攀爬、进门或钻进管道。'];
const down=['下','蹲下、向下攀爬、钻进管道或滑下斜坡。'];
const jump=['跳跃','跳起来。'];
const block=['跳跃','跳起来，可以从下方顶碎{block}。'];
const dash=['奔跑','加速奔跑。'];
const item=['道具','将储备的道具发射到魔理沙前方。'];
const noItem=['道具','无法使用道具。'];
const card=(index,id,rows)=>{
  const label=page('pause/gp'+index+'_'+id,448,224,'Help'+index);
  // Keep the original baselines: six 18px rows on most cards, with
  // extra space before notes and a half-line offset on longer variants.
  const centers=[
    null,[67,85,103,121,139,157],[67,85,103,121,139,157],
    [67,85,103,121,139,157],[59,77,95,113,131,149,167],
    [49,67,85,103,121,139,157,175],[55,73,91,109,127,145,172],
    [62,80,98,116,134,161],[67,85,103,121,139,157],[90,108,135]
  ][index];
  if(rows.length!==centers.length)throw Error('Mismatched help rows '+id);
  for(const [i,[key,tip]] of rows.entries()){
    const cy=centers[i];
    const left=19, textX=key==='※'?left:index===9?111:97;
    if(key && key!=='※')label(left,cy,key,'button','Brown');
    const s=(key==='※'?'※ ':'')+tip;
    const [part,tail]=s.split(/\{blocks?\}/);
    label(textX,cy,part,'help','Brown');
    if(tail){
      const blocks=s.includes('{blocks}');
      const x=textX+[...part].length*16+1;
      label(x,cy,blocks?'blocks':'block','original','Copy');
      label(x+(blocks?37:20),cy,tail,'help','Brown');
    }
  }
};
card(1,'2head',[move,up,down,jump,dash,item]);
card(2,'4head',[move,up,down,block,dash,item]);
card(3,'miko',[move,up,down,block,['奔跑','加速奔跑，同时射出阴阳玉。'],item]);
card(4,'usa',[move,up,down,block,['','下落时再按一次，可以跳得更远。'],dash,item]);
card(5,'suwa',[move,['斜下','向左或向右慢慢移动。'],
  ['上','向上攀爬、进门或钻进管道。在水中上浮。'],
  down,['','在水中下潜。'],block,dash,item]);
card(6,'8head',[
  ['左右','左右移动时，可以从侧面撞碎{blocks}。'],
  ['','还可以直接撞倒敌人。'],
  ['下','蹲下。'],
  ['跳跃','跳起来，可以从下方顶碎{blocks}。'],
  dash,noItem,['※','一段时间后会恢复原来的形态。']]);
card(7,'1head',[move,['下','沿斜坡滚动。撞到墙壁会减速。'],jump,
  ['奔跑','加速，达到一定速度后开始滚动。'],noItem,['※','滚动时能撞倒可以踩扁的敌人。']]);
card(8,'tenko',[['左右','向左或向右移动，还可以推动要石。'],up,down,block,
  ['奔跑','加速奔跑，同时发射要石。'],item]);
card(9,'ufo',[['上下左右','可向上下左右四个方向移动。'],noItem,
  ['※','一段时间后会爆炸，变回二头身。']]);
module.exports=sheets;
