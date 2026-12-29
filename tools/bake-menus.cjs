// Optional authoring tool. Produces glyph coverage only, no game artwork.
// Runtime builds consume the two checked-in results, no browser or CJK font
// needed at build time. Run from the repo root with playwright-core available.
const {chromium}=require('playwright-core');
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..');
const simplified=require('./menu-zh.cjs'),traditional=require('./menu-hant.cjs');
const pages=[...simplified,...traditional];
const stride=simplified.reduce((n,s)=>n+s.words.length,0);
assert.deepEqual(traditional.map(s=>[s.id,s.words.length]),simplified.map(s=>[s.id,s.words.length]));
// Use the native shapes of Take Std B. Angled strokes are already part of
// the typeface. Each entry gives the size, cell advance and outline radius.
const styles={
  menu:[20,21,1.05],
  slot:[17,17.45,1],
  action:[19,20,1.05],
  option:[16,17,1],
  stat:[16,16.5,1],
  award:[14.5,15.2,.98],
  warning:[15.4,16,1],
  button:[15.2,16,.98],
  help:[15.2,16,.96],
  smallKey:[13,14,.4]
};
async function main(){
  const source=process.argv[2]||process.env.K6_TAKE;
  if(!source)throw Error("Pass the supplemented K6 Take Menu OTF file or set K6_TAKE. See docs/汉化说明.md.");
  const ttf=fs.readFileSync(source);
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.K6_EDGE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'});
  try{
    const p=await browser.newPage({locale:'zh-CN'});
    await p.route('**/*',r=>r.abort());
    const lines=[];
    const unique=new Map();
    for(const page of pages){
      for(const line of page.words){
        if(line.style==='original')continue;
        const tag=line.style+'/'+line.text;
        if(!unique.has(tag)){
          unique.set(tag,lines.length);
          lines.push({text:line.text,params:styles[line.style],style:line.style});
        }
        line.tile=unique.get(tag);
      }
    }
    // Check actual code points, rather than accepting the browser's fallback.
    const characters=[...new Set(lines.map(l=>l.text).join(''))].join('');
    const check=require('node:child_process').execFileSync(
      process.env.K6_PYTHON||'python',['-B','-X','utf8',path.join(__dirname,'check-take.py'),source],
      {input:characters,windowsHide:true,encoding:'utf8'});
    console.log(check.trim());
    // Supersample the letters to resolve diagonal strokes even on 14px help.
    // Split area coverage into ink and outer edge. The game supplies colors.
    const masks=await p.evaluate(async({lines,ttf})=>{
      const face=new FontFace('KinokoLabel','url(data:font/otf;base64,'+ttf+')',{weight:'700'});
      document.fonts.add(await face.load());
      const scale=8,pad=4;
      const canvas=document.createElement('canvas');
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      return lines.map(({text,params,style})=>{
        const [size,advance,edge]=params;
        const letters=[...text];
        const w=Math.ceil(advance*letters.length)+2*pad;
        const h=Math.ceil(size/2)*2+2*pad;
        canvas.width=w*scale;canvas.height=h*scale;
        ctx.save();ctx.scale(scale,scale);
        ctx.font='700 '+size+'px KinokoLabel';
        ctx.textAlign='center';ctx.textBaseline='alphabetic';ctx.lineJoin='round';
        // Take uses a 1000-unit em and a horizontal baseline at 880.
        const base=size*.38;
        let cursor=pad;
        const cells=letters.map(ch=>{
          const width=ch===' '?advance*.45:advance;
          const x=cursor+width/2;cursor+=width;
          return {x,ch};
        });
        for(const layer of [0,1,2]){
          if(layer===0 && (style==='help' || style==='button' || style==='smallKey'))continue;
          ctx.lineWidth=edge*2;ctx.fillStyle='#fff';
          ctx.strokeStyle=layer===0?'rgba(0,0,0,.56)':'#000';
          for(const {x,ch} of cells){
            if(ch===' ')continue;
            const y=h/2+base+(layer===0?.74:0);
            if(layer===2)ctx.fillText(ch,x,y);
            else ctx.strokeText(ch,x,y);
          }
        }
        ctx.restore();
        const data=ctx.getImageData(0,0,w*scale,h*scale).data;
        let minX=w,maxX=0,minY=h,maxY=0;
        const out=new Uint8Array(w*h);
        for(let y=0;y<h;y++)for(let x=0;x<w;x++){
          let ink=0,all=0;
          for(let sy=0;sy<scale;sy++){
            let i=((y*scale+sy)*w*scale+x*scale)*4;
            for(let sx=0;sx<scale;sx++,i+=4){
              const a=data[i+3];all+=a;ink+=a*data[i]/255;
            }
          }
          const quant=v=>Math.min(15,Math.round(v*15/(scale*scale*255)));
          const total=quant(all);
          if(!total)continue;
          out[y*w+x]=(total<<4)|quant(ink);
          minX=Math.min(x,minX);minY=Math.min(y,minY);maxX=Math.max(x,maxX);maxY=Math.max(y,maxY);
        }
        const width=maxX-minX+1,height=maxY-minY+1;
        let s='';
        for(let y=minY;y<=maxY;y++)s+=String.fromCharCode(...out.subarray(y*w+minX,y*w+maxX+1));
        if(!s.length||minX===0||minY===0||maxX===w-1||maxY===h-1)throw Error('Clipped: '+text);
        return {dx:minX-pad,dy:minY-h/2,width,height,mask:btoa(s)};
      });
    },{ttf:ttf.toString('base64'),lines});
    const tiles=[];
    let bytes=0;
    for(const t of masks){
      const buf=Buffer.from(t.mask,'base64');
      assert.equal(buf.length,t.width*t.height);
      t.offset=bytes;tiles.push(buf);bytes+=buf.length;
    }
    const packed=zlib.deflateSync(Buffer.concat(tiles),{level:9});
    const rows=[],sheets=[];
    for(const page of pages){
      const first=rows.length;
      for(const line of page.words){
        const t=line.style==='original'?{dx:0,dy:-9,width:line.text==='block'?18:35,height:18,offset:0}:masks[line.tile];
        const x=line.x+t.dx,y=line.y+t.dy;
        if(x<0||y<0||x+t.width>page.w||y+t.height>page.h)
          throw Error('Out of bounds: '+JSON.stringify([page.id,line,x,y,t.width,t.height]));
        rows.push('    {'+[x,y,t.width,t.height,t.offset,'Color::'+line.color].join(', ')+'},');
      }
      if(first<stride)sheets.push('    {"'+page.id+'", '+[page.w,page.h,'Kind::'+page.mode,first,rows.length-first].join(', ')+'},');
    }
    const cpp=['// Generated by tools/bake-menus.cjs from the two Chinese menu files. Do not hand edit.',
      'constexpr size_t run_stride='+stride+';',
      'constexpr size_t mask_bytes='+bytes+';',
      'constexpr size_t packed_bytes='+packed.length+';',
      'constexpr uint32_t mask_crc='+zlib.crc32(Buffer.concat(tiles))+'u;',
      'constexpr Run runs[]={',...rows,'};','constexpr Sheet sheets[]={',...sheets,'};',''].join('\n');
    const write=(file,buf)=>{
      const dest=path.join(root,file);
      if(!fs.existsSync(dest)||!fs.readFileSync(dest).equals(Buffer.from(buf)))fs.writeFileSync(dest,buf);
    };
    write('assets/menus-zh.bin',packed);
    write('src/web/menu_layout.inc',cpp);
    console.log(simplified.length,'sheets,',rows.length,'runs,',tiles.length,'unique runs,',bytes,'bytes,',packed.length,'compressed');
  }finally{await browser.close();}
}
main().catch(err=>{console.error(err);process.exitCode=1;});
