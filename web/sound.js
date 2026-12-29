// Web Audio schedules PCM in the same order the native mixer fills it.
// Effects start immediately. BGM is streamed in 32 KiB blocks without
// decoding a whole track, including the loop seam and crossfades.
class KinokoSound {
  constructor() {
    this.voices = new Map();
    this.muted = false;
    this.paused = false;
    this.ctx = null;
    this.clips = 0;
    this.blocks = 0;
    this.gaps = 0;
  }
  unlock() {
    if (!this.ctx) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return false;
      try {
        this.ctx = new Context({latencyHint:'interactive'});
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 1;
        this.master.connect(this.ctx.destination);
      } catch (_) { this.ctx = null; return false; }
    }
    if (!this.paused && this.ctx.state !== 'running') this.ctx.resume().catch(()=>{});
    for (const [id,v] of this.voices) {
      if(v.waiting){v.waiting=false;this.control(id,1,1);}
    }
    return true;
  }
  mute(value) {
    this.muted = value;
    if (this.ctx) this.master.gain.setTargetAtTime(value?0:1, this.ctx.currentTime, .006);
  }
  pause(value) {
    this.paused = value;
    if (this.ctx) (value ? this.ctx.suspend() : this.ctx.resume()).catch(()=>{});
  }
  trim() {
    // Keep the stream clock and queued music intact. Rebuild old sound
    // effects on demand from the mixer's unmodified PCM, without a seek.
    for (const v of this.voices.values()) {
      if(!v.stream && v.active && v.queue.length && this.ctx.currentTime>=v.queue[0].end)this.stop(v);
      if(!v.active) {
        v.clip=null;
        v.gain?.disconnect();
        v.gain=null;
      }
    }
  }
  attach(id,rate,channels,bits,ptr,size) {
    this.voices.set(id,{rate,channels,bits,ptr,size,frame:channels*bits/8,volume:1,
      pos:0,limit:0,queue:[],active:false,stream:false,clip:null,gain:null});
  }
  release(id) {
    const v = this.voices.get(id);
    this.stop(v);
    v.gain?.disconnect();
    this.voices.delete(id);
  }
  write(id,offset,bytes,ptr) {
    const v = this.voices.get(id);
    v.ptr = ptr;
    v.clip = null;
    v.limit = (offset+bytes)%v.size;
    if (v.stream && v.active) this.schedule(v,offset,bytes);
  }
  gain(id,gain) {
    const v = this.voices.get(id);
    v.volume = gain;
    if (v.gain) v.gain.gain.setValueAtTime(gain, this.ctx.currentTime);
  }
  control(id,op,arg) {
    const v = this.voices.get(id);
    if (op === 2) { this.stop(v); return; }
    if (op === 3) { this.stop(v); v.pos=arg; return; }
    if (v.active) return;
    if (!this.ctx) { v.waiting=!!arg; return; }
    v.active=true;
    v.stream=!!arg;
    if (!v.gain) {
      v.gain=this.ctx.createGain();
      v.gain.gain.value=v.volume;
      v.gain.connect(this.master);
    }
    if (v.stream) {
      this.schedule(v,v.pos,(v.limit-v.pos+v.size)%v.size);
    } else {
      this.schedule(v,v.pos,v.size-v.pos);
    }
  }
  schedule(v,offset,bytes) {
    if (!bytes) return;
    if (offset+bytes>v.size) {
      this.schedule(v,offset,v.size-offset);
      this.schedule(v,0,bytes-(v.size-offset));
      return;
    }
    const frames=bytes/v.frame;
    let buffer=v.clip;
    if (!buffer || v.stream || offset) {
      buffer=this.ctx.createBuffer(v.channels,frames,v.rate);
      // Reacquire the view on every new block. Growing Wasm memory detaches it.
      const heap=this.module.HEAPU8;
      const samples=v.bits===16
        ? new Int16Array(heap.buffer,v.ptr+offset,bytes/2)
        : new Uint8Array(heap.buffer,v.ptr+offset,bytes);
      for (let c=0;c<v.channels;c++) {
        const out=buffer.getChannelData(c);
        if (v.bits===16) {
          for (let i=0,k=c;i<frames;i++,k+=v.channels) out[i]=samples[k]/32768;
        } else {
          for (let i=0,k=c;i<frames;i++,k+=v.channels) out[i]=(samples[k]-128)/128;
        }
      }
      if (!v.stream && !offset) v.clip=buffer;
    }
    const node=this.ctx.createBufferSource();
    node.buffer=buffer;
    node.connect(v.gain);
    const now=this.ctx.currentTime;
    const last=v.queue[v.queue.length-1];
    if (last && now>last.end+.002) this.gaps++;
    const start=Math.max(now,last?.end??0);
    v.queue.push({node,offset,bytes,start,end:start+frames/v.rate});
    node.start(start);
    if (v.stream) this.blocks++; else this.clips++;
  }
  position(id) {
    const v=this.voices.get(id);
    if (!v.active || !v.queue.length) return v.pos;
    const now=this.ctx.currentTime;
    while (v.queue.length>1 && v.queue[0].end<=now) v.queue.shift().node.disconnect();
    const first=v.queue[0];
    // If the tab stalls, stay in the last valid writer window so the decoder
    // can refill. Never replay a stale six-second ring.
    const frames=Math.max(0,Math.floor((now-first.start)*v.rate));
    return (first.offset+Math.min(frames*v.frame,first.bytes-v.frame))%v.size;
  }
  playing(id) {
    const v=this.voices.get(id);
    if (!v.active) return false;
    if (!v.stream && this.ctx.currentTime>=v.queue[0].end) this.stop(v);
    return v.active;
  }
  stop(v) {
    v.waiting=false;
    if (!v.active) return;
    if (v.stream) {
      const now=this.ctx.currentTime;
      const current=v.queue.find(q=>q.end>now);
      v.pos=current?(current.offset+Math.max(0,Math.floor((now-current.start)*v.rate))*v.frame)%v.size:v.limit;
    }
    for (const q of v.queue) { q.node.stop(); q.node.disconnect(); }
    v.queue.length=0;
    v.active=false;
  }
}
