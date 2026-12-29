// Recover only the area under the original Japanese labels. All coordinates
// refer to the original CV2 texture. This module runs only when baking the art.
'use strict';
const w=448,h=224;
// One-based indices match the GP sheets, the atlas strips and Kind::Help1..9.
const tint=[0,0xe3a25c,0x4a8ec7,0xc6a447,0xe46948,0xabc63d,0xc53838,0x99cf71,0xc759c6,0x4c659c];
const rows=[[],[57,166],[57,166],[57,166],[49,176],[39,184],[44,181],[52,170],[57,166],[80,144]];
const tiles=[[],[],[[234,112]],[[234,112]],[[234,104]],[[234,130]],[[238,46],[218,100]],[],[[234,112]],[]];
const lum=c=>.30*(c>>>16&255)+.59*(c>>>8&255)+.11*(c&255);
const color=(r,g,b)=>(0xff000000|(r<<16)|(g<<8)|b)>>>0;
const dist=(c,d)=>Math.max(...[0,8,16].map(s=>Math.abs((c>>>s&255)-(d>>>s&255))));
function mix(a,b,t) {
  const f=s=>Math.round((a>>s&255)*(1-t)+(b>>s&255)*t);
  return color(f(16),f(8),f(0));
}

// Reference point on the 136 px wide portrait, matching point on the card,
// scale and clockwise rotation in degrees. The last portrait is too small
// to resample cleanly and has been traced at native size in help-paths.cjs.
const poses=[null,
  [42,235,244.54,85.73,5/6,0],
  [51,148,233.76,65.25,20/23,30],
  [50,143,93.13,77.58,25/24,-30],
  [68,220,216.63,152.69,1,-105],
  [95,122,291.08,-10.86,.8,0],
  [82,115,350.74,74.15,.8,30],
  [52,349,197.25,180.09,.8,0],
  [50,105,272.31,42.90,1,30]
];
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b));
function chroma(n,v){
  const col=tint[n],range=[col>>16,(col>>8)&255,col&255],l=lum(col),c=clamp(v,0,255);
  const scale=Math.min(1,c/(l-Math.min(...range)),(255-c)/(Math.max(...range)-l));
  return color(...range.map(b=>Math.round((b+c+(b-l)*scale)*.5)));
}

// The plate averages a solid tint and a colorized layer. First learn the
// actual color ramp from unobscured parts of the texture. Interpolate
// missing tones and reject outliers using the expected blend.
function palette(n,p) {
  const [top,bottom]=rows[n],base=lum(tint[n]);
  const values=Array.from({length:256},()=>new Map());
  const index=c=>clamp(Math.round(2*lum(c)-base),0,255);
  for(let y=6;y<h-6;y++){
    if(y>=top && y<bottom)continue;
    for(let x=26;x<w-26;x++){
      const c=p[y*w+x],m=values[index(c)];
      m.set(c,1+(m.get(c)||0));
    }
  }
  const ramp=values.map(m=>Array.from(m).sort((a,b)=>b[1]-a[1])[0]?.[0]);
  for(let i=0;i<256;i++){
    if(ramp[i])continue;
    let hi=i+1;
    while(hi<256&&!ramp[hi])hi++;
    if(!i)ramp[i]=ramp[hi];
    else if(hi>=256)ramp[i]=ramp[i-1];
    else ramp[i]=mix(ramp[i-1],ramp[hi],1/(hi-i+1));
  }
  return ramp;
}

// Fully covered ink lies on the line between #392315 and white. Test
// off-palette pixels only at the outline to spare highlights in the art.
function lettering(n,p,ramp) {
  const [top,bottom]=rows[n],base=lum(tint[n]);
  const mask=new Uint8Array(w*h),core=new Uint8Array(w*h);
  for(let y=top;y<bottom;y++)for(let x=16;x<432;x++){
    const i=y*w+x,c=p[i],r=c>>16&255,g=c>>8&255,b=c&255;
    core[i]=Math.abs(9*(r-g)-(255-r))<=14 && Math.abs(14*(g-b)-(255-r))<=22;
  }
  function grow(d) {
    const r=new Uint8Array(w*h);
    for(let i=top*w;i<bottom*w;i++)if(d[i]){
      for(let o=-w;o<=w;o+=w)r[i+o-1]=r[i+o]=r[i+o+1]=1;
    }
    return r;
  }
  const near=grow(core),edge=grow(near);
  for(let y=top;y<bottom;y++)for(let x=16;x<432;x++){
    const i=y*w+x;
    const tile=tiles[n].some(([l,t])=>x>=l&&x<l+(n===6?35:18)&&y>=t&&y<t+18);
    if(tile || near[i])mask[i]=1;
    else if(edge[i]){
      const c=p[i],v=2*lum(c)-base,u=clamp(Math.round(v),0,255);
      const d=Math.min(dist(c,ramp[u]),dist(c,ramp[Math.min(255,u+1)]),dist(c,ramp[Math.max(0,u-1)]));
      mask[i]=d>3 || dist(c,chroma(n,v))>1.8;
    }
  }
  return mask;
}

// Inverse map pixel centers through the fitted transform and bicubically
// sample the portrait luminance. Avoid sampling the adjacent atlas strip.
function place(n,atlas){
 const [cx,cy,tx,ty,k,a]=poses[n],si=Math.sin(a*Math.PI/180)/k,co=Math.cos(a*Math.PI/180)/k;
 const layer=new Float32Array(w*h).fill(-1);
 const off=136*((n-1)%3);
 const lut=Float32Array.from(atlas.p,lum);
 const filter=(t,a,b,c,d)=>b+t*.5*(c-a+t*(2*a-5*b+4*c-d+t*(-a+3*b-3*c+d)));
 const row=(dx,l)=>filter(dx,lut[l-1],lut[l],lut[l+1],lut[l+2]);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const u=cx-.5+(x+.5-tx)*co+(y+.5-ty)*si,v=cy-.5+(y+.5-ty)*co-(x+.5-tx)*si;
   if(u<1||u>=134||v<1||v>=510)continue;
   const l=Math.floor(u),r=Math.floor(v),i=512*r+l+off;
   if((atlas.p[i-513]>>>24)!==255||(atlas.p[i+1023]>>>24)!==255||(atlas.p[i-1]>>>24)!==255||(atlas.p[i+511]>>>24)!==255)continue;
   const sx=u-l,sy=v-r;
   layer[w*y+x]=clamp(filter(sy,row(sx,i-512),row(sx,i),row(sx,i+512),row(sx,i+1024)),0,255);
 }
 return layer;
}

function prepare(n,image,atlas) {
  const ramp=palette(n,image.p),mask=lettering(n,image.p,ramp);
  for(let i=0;i<256;i++)if(dist(ramp[i],chroma(n,i))>2.1)ramp[i]=chroma(n,i);
  const need=new Uint8Array(mask),guess=Float32Array.from(image.p,c=>2*lum(c)-lum(tint[n]));
  if(poses[n]){
    const ref=place(n,atlas);
    for(let i=0;i<w*h;i++)if(mask[i]&&ref[i]>=0){
      guess[i]=ref[i];
      need[i]=0;
    }
  }
  return {mask,guess,need,ramp};
}
function render(image,{guess,mask,ramp}) {
  return Uint32Array.from(image.p,(c,i)=>{
    if(!mask[i])return c;
    if(!Number.isFinite(guess[i]))throw Error('Missing tone at '+i);
    return ramp[clamp(Math.round(guess[i]),0,255)];
  });
}
module.exports={prepare,render,rows,tint,lum};
