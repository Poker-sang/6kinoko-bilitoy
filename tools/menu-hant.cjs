// Keep the translated meanings, script anchors and block icons in sync
// with the Simplified Chinese atlas. Context-specific wording overrides
// precede the one-to-one substitutions.
const from='关开戏删档键设盘跃确跑暂转换无汉继续标画题图隐单进丢吗购买获时间给爱丽丝课蘑帕卡红额动门钻储备发顶阴阳远侧还敌复态滚墙减达踩变头从会将后个梦数来游潜';
const to='關開戲刪檔鍵設盤躍確跑暫轉換無漢繼續標畫題圖隱單進丟嗎購買獲時間給愛麗絲課蘑帕卡紅額動門鑽儲備發頂陰陽遠側還敵復態滾牆減達踩變頭從會將後個夢數來遊潛';
if(from.length!==to.length || new Set(from).size!==from.length)throw Error('Misaligned Hant mapping');
const letters=new Map([...from].map((ch,i)=>[ch,to[i]]));
const phrases={
  '按键设置':'按鍵設定',
  '退出游戏':'離開遊戲',
  '隐藏菜单':'隱藏選單',
  '未保存的进度将会丢失。':'尚未儲存的進度將會遺失。',
  '确定要返回标题画面吗？':'是否要返回標題畫面？',
  '立即删除':'立即刪除'
};
const translate=text=>phrases[text]||[...text].map(c=>letters.get(c)||c).join('');
module.exports=require('./menu-zh.cjs').map(sheet=>({
  ...sheet,words:sheet.words.map(word=>({...word,text:translate(word.text)}))
}));
