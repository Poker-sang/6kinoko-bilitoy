// Frames come from tools/dpad-render.cpp. Lighting and housing stay in
// world space. The pad alone pivots, with no image rotation or shearing.
class DpadView {
  constructor(root) {
    this.root=root;
    this.canvas=root.querySelector('.rocker');
    this.reduced=matchMedia('(prefers-reduced-motion: reduce)');
    this.active=false;
    this.suspended=false;
    this.loading=false;
    this.encoded=null;
    this.x=this.y=this.tx=this.ty=0;
    this.frame=-1;
    this.raf=0;
    this.animate=this.animate.bind(this);
  }
  show(active) {
    this.active=active;
    if(this.raf)cancelAnimationFrame(this.raf);
    this.raf=0;
    this.x=this.y=this.tx=this.ty=0;
    if(!active||this.suspended){this.release();return;}
    if(this.bitmap){this.paint();return;}
    if(!this.loading)this.load();
  }
  release() {
    this.root.classList.remove('modeled');
    this.bitmap?.close?.();
    this.bitmap=this.ctx=null;
    this.frame=-1;
    if(this.canvas.width!==1)this.canvas.width=this.canvas.height=1;
  }
  suspend() {
    this.suspended=true;
    this.show(this.active);
  }
  async decode() {
    const src=this.canvas.dataset.atlas;
    if(typeof createImageBitmap==='function') {
      try {
        // Cache the compressed WebP only. The decoded bitmap can then be
        // closed even when the user goes offline after the first load.
        if(!this.encoded) {
          const file=await fetch(src);
          if(!file.ok)throw Error('D-pad unavailable');
          this.encoded=await file.blob();
        }
        return await createImageBitmap(this.encoded);
      } catch(_) { /* WebViews with limited ImageBitmap or fetch support */ }
    }
    return new Promise((resolve,reject)=>{
      const image=new Image();
      image.onload=()=>resolve(image);
      image.onerror=reject;
      image.src=src;
    });
  }
  async load() {
    this.loading=true;
    let bitmap;
    try {
      bitmap=await this.decode();
      const size=bitmap.width/5;
      if(!this.active||this.suspended||!Number.isInteger(size)||size<=0||
          size%2||size*3!==bitmap.height)return;
      this.canvas.width=this.canvas.height=size;
      this.ctx=this.canvas.getContext('2d');
      if(!this.ctx)return;
      this.bitmap=bitmap;
      this.paint();
      this.root.classList.add('modeled');
    } catch(_) {
      // Keep controls usable via the ordinary direction graphic.
      this.release();
    } finally {
      if(bitmap!==this.bitmap)bitmap?.close?.();
      this.loading=false;
    }
  }
  paint() {
    if(!this.ctx)return;
    const r=Math.hypot(this.x,this.y);
    let tile=0;
    if(r>.16) {
      // Two rings of eight partial presses plus sixteen fully tipped poses
      // so the cap passes through intermediate angles during thumb rolls.
      const angle=Math.atan2(-this.y,this.x)/(2*Math.PI);
      const dir=(Math.round(angle*8)+8)%8;
      if(r<.83)tile=(r<.50?9:17)+dir;
      else {
        const step=(Math.round(angle*16)+16)%16;
        tile=(step%2?25:1)+Math.floor(step/2);
      }
    }
    if(tile===this.frame)return;
    this.frame=tile;
    // Rest and holds use full-size cells. Intermediate positions occupy
    // half-size cells at right, with identical framing and the same pivot.
    const d=this.canvas.width, small=tile>=9;
    const size=small?d/2:d, cols=small?4:3;
    const i=small?tile-9:tile;
    const x=(small?3*d:0)+i%cols*size, y=Math.floor(i/cols)*size;
    this.ctx.clearRect(0,0,d,d);
    this.ctx.drawImage(this.bitmap,x,y,size,size,0,0,d,d);
  }
  move(x,y) {
    if(!this.active||this.suspended)return;
    const scale=Math.hypot(x,y)||1;
    x/=scale;y/=scale;
    if(this.tx===x && this.ty===y)return;
    if(this.raf)cancelAnimationFrame(this.raf);
    this.tx=x;this.ty=y;
    this.ax=this.x;this.ay=this.y;
    const distance=Math.hypot(x-this.ax,y-this.ay);
    const now=performance.now();
    this.start=now-8;
    this.duration=this.reduced.matches||document.hidden?0:36+18*distance;
    // A change appears on the same paint as the touch. Controls publish
    // direction immediately, independent of the short visual transition.
    this.animate();
  }
  animate() {
    // A queued animation frame can have a timestamp older than the input.
    // Use one clock so the first frame never snaps back to the center.
    const t=this.duration?Math.min(1,(performance.now()-this.start)/this.duration):1;
    const f=t*(1.55-.55*t);
    this.x=this.ax+(this.tx-this.ax)*f;
    this.y=this.ay+(this.ty-this.ay)*f;
    this.paint();
    this.raf=t===1?0:requestAnimationFrame(this.animate);
  }
}
