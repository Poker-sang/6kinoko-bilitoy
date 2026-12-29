#pragma once
// Lossless block-local byte and PCM predictors. No history is kept across blocks.
#include <cstdint>
#include <cstddef>
#include <array>
#include <algorithm>
#include <cstdlib>
#include <memory>
#include <new>
#include <cstring>

namespace k6 {
using u8 = std::uint8_t;
using u16 = std::uint16_t;
using u32 = std::uint32_t;
struct Probability {
    u16 p = 32768;
    void update(bool bit) {
        // Shifts control the speed of probability adaptation.
        p = static_cast<u16>(bit ? p - (p >> 4) : p + ((65535 - p) >> 4));
    }
};
struct Reader {
    const u8* p;
    const u8* stop;
    u32 lo=0, hi=UINT32_MAX, code=0;
    bool ok=true;
    void advance() {
        code <<= 8;
        if (p == stop) ok = false; else code |= *p++;
    }
    Reader(const u8* src, std::size_t n):p(src),stop(src+n) {
        for (int i=0;i<4;++i) advance();
    }
    bool take(Probability& prob, bool) {
        const auto bound=lo+static_cast<u32>((std::uint64_t(hi-lo)*prob.p)>>16);
        const bool one=code>bound;
        if (one) lo=bound+1; else hi=bound;
        prob.update(one);
        while ((lo^hi)<(1u<<24)) {lo<<=8;hi=(hi<<8)|255;advance();}
        return one;
    }
    bool done()const{return ok && p==stop && code==lo;}
};

#ifdef K6_BUILD_ENCODER
struct Writer {
    u8* p;
    u8* stop;
    u32 lo=0, hi=UINT32_MAX;
    bool ok=true;
    Writer(u8* dst,std::size_t n):p(dst),stop(dst+n) {}
    void emit() {
        if (p==stop) ok=false;else *p++=u8(lo>>24);
    }
    bool take(Probability& prob,bool one){
        const auto bound=lo+static_cast<u32>((std::uint64_t(hi-lo)*prob.p)>>16);
        if(one)lo=bound+1;else hi=bound;
        prob.update(one);
        while((lo^hi)<(1u<<24)){emit();lo<<=8;hi=(hi<<8)|255;}
        return one;
    }
    void finish(){for(int i=0;i<4;++i){emit();lo<<=8;}}
};
#endif

inline unsigned bucket(unsigned x) {
    if (x<3)return x;
    if (x<6)return 3;
    if (x<12)return 4;
    if (x<25)return 5;
    if (x<56)return 6;
    return 7;
}
inline int median_prediction(int left,int above,int top_left) {
    const int hi=(std::max)(left,above), lo=(std::min)(left,above);
    if(top_left>=hi)return lo;
    if(top_left<=lo)return hi;
    return left+above-top_left;
}
inline unsigned difference(int a,int b) {return a>b?a-b:b-a;}
struct ImageModel {
    Probability same[128][3];
    Probability tree[4][8][3][256];
};
template<class Coder> bool image(Coder& c,u8* buf,std::size_t n,unsigned width,unsigned mode) {
    if (!width || width>8192 || !n || n%4 || (n/4)%width || mode>3) return false;
    std::unique_ptr<ImageModel> m(new(std::nothrow) ImageModel);
    if(!m)return false;
    const unsigned pitch=width*4;
    const u8 zero[4]={};
    const int order[]={1,0,2,3};
    unsigned history=0;
    for(std::size_t pos=0;pos<n;pos+=4){
        const auto x=pos%pitch;
        u8* dst=buf+pos;
        const u8* l=x?dst-4:zero;
        const u8* u=pos>=pitch?dst-pitch:l;
        const u8* a=pos>=pitch&&x?dst-pitch-4:u;
        const u8* r=pos>=pitch&&x+4<pitch?dst-pitch+4:u;
        const bool lu=std::memcmp(l,u,4)==0;
        const bool la=std::memcmp(l,a,4)==0;
        const bool ua=std::memcmp(u,a,4)==0;
        const bool ur=std::memcmp(u,r,4)==0;
        const unsigned context=(history&7)*16 + (lu?1:0)+(la?2:0)+(ua?4:0)+(ur?8:0);
        auto* same=m->same[context];
        unsigned event=3;
        if(c.take(same[0],!std::memcmp(dst,l,4))) {std::memcpy(dst,l,4);event=0;}
        else if(!lu && c.take(same[1],!std::memcmp(dst,u,4))){std::memcpy(dst,u,4);event=1;}
        else if(!ur && c.take(same[2],!std::memcmp(dst,r,4))){std::memcpy(dst,r,4);event=2;}
        else{
            int green_error=0;
            for(int i=0;i<4;++i){
                const int k=order[i];
                const bool color=i==1||i==2;
                const auto value=[&](const u8* p){
                    return color && (mode&1) ? int(u8(p[k]-p[1]+128)) : int(p[k]);
                };
                const int left=value(l),above=value(u),corner=value(a),right=value(r);
                int pred=median_prediction(left,above,corner);
                if(mode&2){
                    const int dx=difference(above,corner)+difference(above,right);
                    const int dy=2*difference(left,corner);
                    if(dx+8<dy)pred=left;
                    if(dy+8<dx)pred=above;
                }
                if(color && !(mode&1))pred=std::clamp(pred+green_error,0,255);
                const unsigned ctx=bucket(difference(left,corner)+difference(above,corner)+difference(above,right));
                const unsigned extra=color?(std::min)(2u,bucket(difference(green_error,0))):
                    (lu?0:1);
                auto* tree=m->tree[i][ctx][extra];
                const int err=int(u8(value(dst)-pred+128))-128;
                const unsigned sym=unsigned(err<0?-2*err-1:2*err);
                unsigned state=1;
                for(int j=7;j>=0;--j)
                    state=2*state+unsigned(c.take(tree[state],(sym>>j)&1));
                const int diff=(state&1)?-int(((state&255)+1)>>1):int((state&255)>>1);
                if(!i)green_error=diff;
                dst[k]=u8(pred+diff+(color && (mode&1)?int(dst[1])-128:0));
            }
        }
        history=(history<<2)|event;
        if(!c.ok)return false;
    }
    return true;
}

struct SoundModel {
    Probability length[17][17][16];
    Probability head[17][16][16];
    Probability tail[16][16];
};
inline unsigned bits(u32 value){
    unsigned n=0;
    if(value>=256){value>>=8;n+=8;}
    if(value>=16){value>>=4;n+=4;}
    if(value>=4){value>>=2;n+=2;}
    return n+(value>=2?2u:value);
}
template<class Coder> bool audio(Coder& c,u8* buf,std::size_t n,const int* coeff,unsigned order) {
    if(!n || (n&1) || order>20)return false;
    std::unique_ptr<SoundModel> m(new(std::nothrow) SoundModel);
    if(!m)return false;
    int previous[20]={};
    unsigned prior=0, ema=0;
    for(std::size_t p=0;p<n;p+=2){
        int64_t sum=0;
        for(unsigned j=0;j<order;++j)sum+=int64_t(coeff[j])*previous[j];
        const int prediction=sum>=0?int((sum+2048)/4096):-int((-sum+2047)/4096);
        const int sample=int(buf[p])+int(buf[p+1])*256;
        const int diff=int(u16(sample-prediction+32768))-32768;
        const unsigned fold=unsigned(diff<0?-2*diff-1:2*diff);
        const unsigned ctx=bits((ema+8)>>4);
        const unsigned k=bits(fold);
        unsigned r=0;
        for(;r<16;++r)if(!c.take(m->length[ctx][prior][r],r<k))break;
        unsigned state = r?1:0;
        for(int j=int(r)-2;j>=0;--j){
            auto& prob=state<16?m->head[ctx][r-1][state]:m->tail[r-1][j];
            state=state*2+c.take(prob,(fold>>j)&1);
        }
        const int d=(state&1)?-int((state+1)/2):int(state/2);
        const int value=int(u16(prediction+d+32768))-32768;
        for(unsigned j=order;j>1;--j)previous[j-1]=previous[j-2];
        previous[0]=value;
        buf[p]=u8(value);buf[p+1]=u8(u16(value)>>8);
        ema=ema-((ema+8)>>4)+state;
        prior=r;
        if(!c.ok)return false;
    }
    return true;
}
}
