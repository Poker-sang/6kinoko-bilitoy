// Bake small, per-card repairs for the Chinese help sheets. Normal builds
// use the checked-in bundle. No game textures or fonts are needed at runtime
// beyond those in the existing archive and the two localization bundles.
'use strict';
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib');
const paint=require('./help-paths.cjs');
const {render,rows}=require('./help-art.cjs');
const root=path.resolve(__dirname,'..');
const bin=path.join(root,'assets/help-zh.bin'),inc=path.join(root,'src/web/help_layout.inc');
const cards=['2head','4head','miko','usa','suwa','8head','1head','tenko','ufo'];
const hashes=[0x515b30ae,0x6dbf53ed,0x6c73fdf4,0xbc04d654,0xb45d50cc,0xe3c7341b,0x9984daa9,0x7b8705b7,0x1e811da8];
const faces=[0x397ea1ec,0x8434a59b,0x78146f2e];
const width=448,height=224,paletteBytes=256*3;

function cv2(dir,name,w,h,crc) {
  const src=fs.readFileSync(path.join(dir,name+'.cv2'));
  if(src.length!==17+4*w*h || src[0]!==32 || src.readUInt32LE(1)!==w ||
     src.readUInt32LE(5)!==h || src.readUInt32LE(9)!==w ||
     src.readUInt32LE(13)!==0 || z.crc32(src)!==crc){
    throw Error('Unexpected original CV2 data for '+name);
  }
  const p=Uint32Array.from({length:w*h},(_,i)=>src.readUInt32LE(17+i*4));
  return {w,h,p};
}

// The palette is specific to each tint. Index zero leaves the source pixel
// exactly as it was, including the rounded, translucent corners.
function pack(before,after,mask,top,bottom) {
  const raw=Buffer.alloc(paletteBytes+width*(bottom-top));
  const colors=new Map();
  for(let i=0;i<after.length;i++){
    const c=after[i];
    if(c===before[i])continue;
    if(!mask[i] || i<top*width || i>=bottom*width || (c>>>24)!==255 || (before[i]>>>24)!==255)
      throw Error('Invalid repair at pixel '+i);
    if(!colors.has(c)){
      const index=colors.size+1;
      if(index>255)throw Error('Palette overflow');
      colors.set(c,index);
      raw.writeUIntBE(c&0xffffff,index*3,3);
    }
    raw[paletteBytes+i-top*width]=colors.get(c);
  }
  return raw;
}

function overlay(data,[top,bottom,offset,length,crc]) {
  if(top<0 || top>=bottom || bottom>height || offset+length>data.length)throw Error('Invalid help range');
  const size=paletteBytes+width*(bottom-top);
  const raw=z.inflateSync(data.subarray(offset,offset+length),{maxOutputLength:size});
  if(raw.length!==size || z.crc32(raw)!==crc)throw Error('Invalid help data');
  const p=new Uint32Array(width*height);
  for(let i=paletteBytes;i<size;i++){
    if(raw[i])p[top*width+i-paletteBytes]=0xff000000|raw.readUIntBE(3*raw[i],3);
  }
  return p;
}

// RGBA output is for art inspection and the standalone comparison booklet.
// Nothing in the deployed game uses a PNG decoder for these patches.
function png(pixels) {
  const int=value=>{const a=Buffer.alloc(4);a.writeUInt32BE(value);return a};
  const chunk=(id,body)=>{
    const bytes=Buffer.concat([Buffer.from(id),body]);
    return Buffer.concat([int(body.length),bytes,int(z.crc32(bytes))]);
  };
  const scan=Buffer.alloc((width*4+1)*height);
  let i=0;
  for(let y=0;y<height;y++){
    i++;
    for(let x=0;x<width;x++){
      const c=pixels[y*width+x];
      scan[i++]=c>>>16;scan[i++]=c>>>8;scan[i++]=c;scan[i++]=c>>>24;
    }
  }
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),
    chunk('IHDR',Buffer.concat([int(width),int(height),Buffer.from([8,6,0,0,0])])),
    chunk('IDAT',z.deflateSync(scan,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}
function overlays() {
  const data=fs.readFileSync(bin);
  const lines=fs.readFileSync(inc,'utf8').matchAll(/{(\d+), (\d+), (\d+), (\d+), (\d+)u}/g);
  const out=Array.from(lines,m=>png(overlay(data,m.slice(1).map(Number))));
  if(out.length!==cards.length)throw Error('Incomplete help index');
  return out;
}

function bake(dir,out) {
  if(!dir)throw Error('Usage: node tools/bake-help.cjs <original-cv2-directory> [png-directory]');
  const atlases=faces.map((crc,i)=>cv2(dir,'face'+(i+1),512,512,crc));
  const parts=[],entries=[],images=[];
  let offset=0,changed=0;
  for(const [index,suffix] of cards.entries()){
    const n=index+1,[top,bottom]=rows[n],name='gp'+n+'_'+suffix;
    const src=cv2(dir,name,width,height,hashes[index]);
    const patch=paint(n,src,atlases[Math.floor(index/3)]);
    const pixels=render(src,patch),raw=pack(src.p,pixels,patch.mask,top,bottom);
    const bytes=z.deflateSync(raw,{level:9}),crc=z.crc32(raw);
    const check=overlay(bytes,[top,bottom,0,bytes.length,crc]);
    let count=0;
    for(let i=0;i<pixels.length;i++){
      if((check[i]||src.p[i])!==pixels[i])throw Error('Round trip failed on '+name);
      if(check[i])count++;
    }
    parts.push(bytes);
    entries.push('    {'+[top,bottom,offset,bytes.length,crc].join(', ')+'u},');
    if(out)images.push([name,png(pixels)]);
    changed+=count;
    offset+=bytes.length;
    console.log(name,count,'pixels,',raw.length,'->',bytes.length,'bytes');
  }
  const code=['// Generated by tools/bake-help.cjs. Offsets are relative to help-zh.bin.',
    'constexpr HelpPatch help_patches[]={',...entries,'};',''].join('\n');
  if(out){
    fs.mkdirSync(out,{recursive:true});
    for(const [name,bytes] of images)fs.writeFileSync(path.join(out,name+'.png'),bytes);
  }
  fs.writeFileSync(bin,Buffer.concat(parts));
  fs.writeFileSync(inc,code);
  console.log(changed,'pixels in',parts.length,'patches,',offset,'bytes');
}
if(require.main===module)bake(process.argv[2],process.argv[3]);
module.exports={overlays};
