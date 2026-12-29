// Small greyscale rasterizer for cel shading. Coordinates refer to the
// original 448 x 224 texture. Paths accept absolute M/L/Q/C/Z commands.
'use strict';
const W=448,H=224,S=6,sw=W*S,sh=H*S,clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
function pathPoints(path) {
 const a=path.match(/[MLQCZ]|-?[\d.]+/g),points=[];
 let i=0,cmd='M';
 while(i<a.length){
  if(!Number.isFinite(+a[i]))cmd=a[i++];
  if(cmd==='M'||cmd==='L'){points.push([+a[i++]*S,+a[i++]*S]);cmd='L';continue}
  if(cmd==='Z'){points.push(points[0]);continue}
  if(cmd!=='C'&&cmd!=='Q')throw Error('Unknown curve '+path);
  const [x,y]=points.at(-1);
  const ax=+a[i++]*S,ay=+a[i++]*S,bx=+a[i++]*S,by=+a[i++]*S;
  const cx=cmd==='C'?+a[i++]*S:bx,cy=cmd==='C'?+a[i++]*S:by;
  const count=Math.ceil(Math.max(3,(Math.hypot(ax-x,ay-y)+Math.hypot(bx-ax,by-ay)+Math.hypot(cx-bx,cy-by))/(1.5*S)));
  for(let j=1;j<=count;j++){
   const t=j/count,s=1-t,bezier=(u,a,b,c)=>cmd==='C'?s*s*s*u+3*s*s*t*a+3*s*t*t*b+t*t*t*c:s*s*u+2*s*t*a+t*t*b;
   points.push([bezier(x,ax,bx,cx),bezier(y,ay,by,cy)]);
  }
 }
 if(points.flat().some(v=>!isFinite(v)))throw Error('Bad curve '+path);
 return points;
}
function brush(base){
 const canvas=new Float32Array(sw*sh);
 const {guess,need}=base;
 for(let j=0;j<sh;j++){
   const y=Math.floor(j/S);
   for(let x=0;x<W;x++)canvas.fill(guess[y*W+x],j*sw+x*S,j*sw+x*S+S);
 }
 function writer(ink,alpha){
   let value;
   if(typeof ink==='number')value=()=>ink;
   else{
     const [x0,y0,c,x1,y1,d]=ink,dx=x1-x0,dy=y1-y0,scale=1/(dx*dx+dy*dy);
     value=(x,y)=>c+(d-c)*clamp(((x-x0)*dx+(y-y0)*dy)*scale,0,1);
   }
   return (x,y)=>{
     const i=y*sw+x;
     canvas[i]+=(value((x+.5)/S,(y+.5)/S)-canvas[i])*alpha;
   };
 }
 function fill(ink,path,alpha=1){
   const p=pathPoints(path),write=writer(ink,alpha),lines=new Map();
   for(let i=0;i<p.length;i++){
     const [x0,y0]=p[i],[x1,y1]=p[(i+1)%p.length];
     if(y0===y1)continue;
     const lo=Math.max(0,Math.ceil(Math.min(y0,y1)-.5)),hi=Math.min(sh,Math.ceil(Math.max(y0,y1)-.5));
     for(let y=lo;y<hi;y++){
       if(!lines.has(y))lines.set(y,[]);
       lines.get(y).push(x0+(x1-x0)*(y+.5-y0)/(y1-y0));
     }
   }
   for(const [y,cuts] of lines){
     cuts.sort((a,b)=>a-b);
     for(let i=1;i<cuts.length;i+=2){
       const x1=Math.min(sw,Math.ceil(cuts[i]-.5));
       for(let x=Math.max(0,Math.ceil(cuts[i-1]-.5));x<x1;x++)write(x,y);
     }
   }
 }
 const rectangle=(ink,x0,y0,x1,y1,alpha=1)=>fill(ink,'M'+x0+' '+y0+' '+x1+' '+y0+' '+x1+' '+y1+' '+x0+' '+y1,alpha);
 function stroke(ink,weight,path) {
   const p=pathPoints(path),write=writer(ink,1);
   let progress=[0];
   for(let i=1;i<p.length;i++)progress.push(progress.at(-1)+Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]));
   const width=t=>(typeof weight==='number'?weight:weight[0]+(weight[1]-weight[0])*t)*S/2;
   const radius=Math.max(width(0),width(1));
   for(let i=1;i<p.length;i++){
      const [x0,y0]=p[i-1],[x1,y1]=p[i],dx=x1-x0,dy=y1-y0,dd=dx*dx+dy*dy;
      if(!dd)continue;
      const left=Math.max(0,Math.floor(Math.min(x0,x1)-radius)),top=Math.max(0,Math.floor(Math.min(y0,y1)-radius));
      const right=Math.min(sw,Math.ceil(Math.max(x0,x1)+radius)),bottom=Math.min(sh,Math.ceil(Math.max(y0,y1)+radius));
      const r0=width(progress[i-1]/progress.at(-1)),dr=width(progress[i]/progress.at(-1))-r0;
      for(let y=top;y<bottom;y++)for(let x=left;x<right;x++){
        const u=x+.5-x0,v=y+.5-y0,t=clamp((u*dx+v*dy)/dd,0,1);
        if((u-t*dx)**2+(v-t*dy)**2<=(r0+dr*t)**2)write(x,y);
      }
   }
 }
 // Soft shoulders like the original downsampled art. The game still uses
 // native pixels. Only samples inside the original type mask are replaced.
 const result=()=>{
   const out=Float32Array.from(guess);
   const draft=new Float32Array(out.length),adjust=new Float32Array(out.length),edges=[];
   const offsets=[-1,1,-W,W];
   const filter=[.06,.21,.40,.61,.82,.93,.93,.82,.61,.40,.21,.06],sum=filter.reduce((a,b)=>a+b)**2;
   const pick=(x,y)=>{
     let v=0;
     for(let dy=-3;dy<S+3;dy++)for(let dx=-3;dx<S+3;dx++){
       v+=filter[dx+3]*filter[dy+3]*canvas[(y+dy)*sw+x+dx];
     }
     return v/sum;
   };
   const anchors=[];
   for(let i=W;i<W*(H-1);i++){
     const x=i%W,y=Math.floor(i/W);
     if(x<3||x>W-4||y<27||y>196)continue;
     draft[i]=pick(x*S,y*S);
     if(need[i]) {
       edges.push(i);
     }else if(need[i-1]||need[i+1]||need[i-W]||need[i+W])anchors.push(i);
   }
   // Fit each stroke to the surviving art just beyond the printed area.
   // A two-pixel local search finds the offset at each endpoint. Smooth
   // the field before resampling the supersampled layer exactly once.
   const field=()=>new Float32Array(W*H);
   const vx=field(),vy=field(),sx=field(),sy=field(),wt=field();
   for(const i of anchors){
     let best=Infinity,bx=0,by=0,identity;
     for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
       const q=dx+dy*W;
       let cost=320*(dx*dx+dy*dy);
       for(let y=-2;y<=2;y++)for(let x=-2;x<=2;x++){
         const j=i+x+y*W;
         if(need[j])continue;
         const d=guess[j]-draft[j+q];
         cost+=Math.min(6000,d*d)/(1+.5*(x*x+y*y));
       }
       if(cost<best){best=cost;bx=dx;by=dy;}
       if(!q)identity=cost;
     }
     wt[i]=clamp((identity-best)/(1600+.1*best),.35,4);
     sx[i]=bx*wt[i];sy[i]=by*wt[i];
   }
   const active=anchors.concat(edges);
   for(let pass=0;pass<30;pass++)for(let j=0;j<active.length;j++){
     const i=active[pass%2?active.length-1-j:j];
     const count=wt[i]+(need[i]?4.05:offsets.reduce((t,d)=>t+Boolean(need[i+d]||wt[i+d]),.05));
     vx[i]=(sx[i]+vx[i+1]+vx[i-1]+vx[i+W]+vx[i-W])/count;
     vy[i]=(sy[i]+vy[i+1]+vy[i-1]+vy[i+W]+vy[i-W])/count;
   }
   for(const i of active){
     const dx=Math.round(vx[i]*S),dy=Math.round(vy[i]*S);
     if(dx||dy)draft[i]=pick((i%W)*S+dx,Math.floor(i/W)*S+dy);
     if(!need[i])adjust[i]=clamp(guess[i]-draft[i],-90,90);
   }
   // Interpolate the difference in light at the boundary of each repair.
   // Keep the high-frequency detail in the draft and stop at ink edges.
   for(let k=0;k<18;k++)for(let j=0;j<edges.length;j++){
     const i=edges[k%2?edges.length-1-j:j];
     let w=.11,v=0;
     for(const d of offsets){
       const a=1/(1+((draft[i]-draft[i+d])/38)**2);
       v+=a*adjust[i+d];w+=a;
     }
     adjust[i]=v/w;
   }
   for(const i of edges)out[i]=draft[i]+adjust[i];
   return out;
 };
 return {F:fill,L:stroke,R:rectangle,result};
}
module.exports=brush;
