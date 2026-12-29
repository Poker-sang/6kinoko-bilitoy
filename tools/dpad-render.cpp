// Offline geometry and lighting for the touch controller. Build with C++17.
// The renderer never links to the game. It writes straight-alpha RGBA to a file.
// World units are socket radii. +Y points up, +Z faces the player.
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <thread>
#include <vector>

namespace {
constexpr float pi=3.14159265359f;
struct V {
    float x, y, z;
    V operator+(V b) const { return {x+b.x,y+b.y,z+b.z}; }
    V operator-(V b) const { return {x-b.x,y-b.y,z-b.z}; }
    V operator*(float f) const { return {x*f,y*f,z*f}; }
    V operator*(V b) const { return {x*b.x,y*b.y,z*b.z}; }
};
float dot(V a,V b) { return a.x*b.x + a.y*b.y + a.z*b.z; }
V norm(V a) { return a*(1.f/std::sqrt(std::max(1.e-15f,dot(a,a)))); }
float sq(float a) { return a*a; }
float sat(float a) { return std::clamp(a,0.f,1.f); }
float ramp(float a,float b,float x) { float t=sat((x-a)/(b-a)); return t*t*(3-2*t); }
float len(float x,float y) { return std::sqrt(x*x+y*y); }
float bevel(float x,float y,float r) {
    x+=r; y+=r;
    if(x<0 || y<0) return std::max(x,y)-r;
    return len(x,y)-r;
}
constexpr float reach=.788f, width=.268f, rounding=.094f, root=.079f;
constexpr float lift=.143f, pivot=.081f, maxAngle=13.5f*pi/180;
constexpr float viewAngle=16*pi/180;
const float vs=std::sin(viewAngle), vc=std::cos(viewAngle);
const V viewer={0,-vs,vc};
const V key=norm({-.53f,.83f,1.04f}), rim=norm({.84f,.47f,.42f});
const V halfKey=norm(key+viewer),halfRim=norm(rim+viewer);

struct Fold {
    float a,b;
    explicit Fold(V p) {
        float x=std::abs(p.x),y=std::abs(p.y);
        a=std::max(x,y); b=std::min(x,y);
    }
    float outline() const {
        if(a<width+root) return root-len(width+root-a,width+root-b);
        return bevel(a-reach,b-width,rounding);
    }
    float arrow() const {
        // Inlaid rounded triangle, with a narrow channel around its edge.
        // Distance to the rounded sides and the curved tip. Folding avoids
        // a seam along the triangle's axis.
        float edge=.56f*(a-.670f)+.83f*b;
        const float by=.117f*.56f/.83f;
        if(a>.670f+.675f*b)edge=len(a-.670f,b);
        else if(b>by && a-.553f<.675f*(b-by))edge=len(a-.553f,b-by);
        return std::max(.553f-a,edge)-.014f;
    }
    float star() const { return (a+b+16*a*b-.112f)*.55f; }
    float grip() const {
        float x=std::max(b-.092f,0.f);
        float y=std::abs(std::abs(a-.415f)-.030f);
        return len(x,y);
    }
    float surface() const {
        float r=len(a,b);
        float h=lift+.036f*sq(sat((r-.26f)/.56f));
        // Concave thumb cup with a cut rim and an inlaid central star.
        if(r<.25f) {
            h-=.060f*sq(sat(1-sq(r/.217f)));
            h-=.011f*ramp(.015f,.002f,std::abs(r-.205f));
            float s=star();
            h-=.007f*ramp(.009f,.001f,s);
            h+=.006f*ramp(.002f,-.004f,s);
        }
        if(a>.33f && b<.17f) {
            float d=arrow();
            h-=.016f*ramp(.014f,.002f,d);
            h+=.009f*ramp(.002f,-.007f,d);
            h+=.0105f*ramp(.019f,.001f,grip());
        }
        return h;
    }
};

struct Scene {
    float x,y,c,s;
    explicit Scene(float dx,float dy,float angle=maxAngle) {
        const float r=len(dx,dy);
        x=r>0?dx/r:0; y=r>0?dy/r:0;
        c=std::cos(angle*r);s=std::sin(angle*r);
    }
    V local(V p) const {
        float d=x*p.x+y*p.y, z=p.z-pivot, f=(c-1)*d-s*z;
        return {p.x+x*f,p.y+y*f,pivot+c*z+s*d};
    }
    float cap(V p) const {
        float side=Fold(p).outline();
        if(side>.095f || p.z>.26f)
            return bevel(side,p.z-(lift+.036f),.053f);
        float top=p.z-Fold(p).surface();
        return std::max(-.26f-p.z,bevel(side,top,.053f));
    }
    float socket(V p) const {
        const float r=len(p.x,p.y);
        float z=-.009f+.023f*ramp(.876f,.947f,r)-.021f*ramp(.962f,.99f,r);
        z-=.008f*ramp(.014f,.001f,std::abs(r-.889f));
        float cut=.043f-Fold(p).outline();
        const float plate=bevel(r-.987f,bevel(cut,p.z-z,.017f),.021f);
        return std::min(plate,std::max(r-.95f,p.z+.224f));
    }
    float distance(V p) const {return std::min(socket(p),cap(local(p)));}
    V normal(V p,bool part) const {
        const float e=.0025f;
        auto d=[&](float dx,float dy,float dz) {
            V q=p+V{dx,dy,dz};return part?cap(local(q)):socket(q);
        };
        return norm({d(e,0,0)-d(-e,0,0), d(0,e,0)-d(0,-e,0),d(0,0,e)-d(0,0,-e)});
    }
    float shadow(V p,V light) const {
        float visibility=1;
        for(float t=.009f;t<.7f;) {
            V q=p+light*t;
            if(q.z>.42f)break;
            float d=distance(q);
            visibility=std::min(visibility,4.2f*d/t);
            if(visibility<=0) return 0;
            t+=std::clamp(d*.9f,.006f,.12f);
        }
        return sat(visibility);
    }
    float ambient(V p,V n) const {
        float occ=0;
        for(float t : {.023f,.057f,.13f,.245f})
            occ+=sat(1-distance(p+n*t)/t);
        return std::max(.17f,1-occ*.24f);
    }
    V shade(V p) const {
        V q=local(p);
        bool part=cap(q)<socket(p);
        V n=normal(p,part);
        float gloss=.49f;
        V mat;
        if(part) {
            const Fold f(q);
            float side=ramp(-.012f,.13f,q.z);
            float h=f.surface()-q.z;
            mat=V{.083f,.207f,.152f}*(.40f+.60f*side);
            if(h>.047f) mat=mat*(.86f+.14f*ramp(.003f,.021f,std::abs(h-.078f)));
            if(h<.030f) {
                if(f.arrow()<-.002f) { mat={.994f,.905f,.655f};gloss=.22f; }
                else if(f.arrow()<.009f) mat=mat*.36f;
                if(f.star()<-.0015f){ mat={.96f,.646f,.236f};gloss=.38f; }
                else if(f.star()<.005f) mat=mat*.45f;
                if(std::abs(len(q.x,q.y)-.205f)<.009f)mat=mat*.7f;
            }
        } else {
            const float r=len(p.x,p.y);
            mat=V{.016f,.047f,.037f}*(.66f+.34f*ramp(.11f,.83f,r));
            mat=mat*(.29f+.71f*ramp(-.068f,-.006f,p.z));
            if(r>.895f)mat=V{.039f,.090f,.069f};
            if(r>.967f)mat=mat*.55f;
            gloss=.27f;
        }
        const float sky=sat(.61f+.39f*n.z);
        const float ao=ambient(p,n);
        const float sunlight=shadow(p+n*.0021f,key);
        const float nk=sat(dot(n,key)),nr=sat(dot(n,rim));
        const float bounce=std::max(0.f,.99f+.14f*p.y-.065f*p.x);
        const V diffuse=V{.95f,1,.98f}*(ao*(.15f+.24f*sky))+
                        V{1,.984f,.889f}*(.89f*sunlight*nk*bounce)+
                        V{.84f,1,.94f}*(.17f*ao*nr);
        const float nh=sat(dot(n,halfKey)),rm=sat(dot(n,halfRim));
        const float spec=gloss*(sunlight*(.074f*std::pow(nh,16.f)+.75f*std::pow(nh,105.f))+
                                 ao*(.47f*std::pow(rm,68.f)+.123f*std::pow(1-sat(dot(n,viewer)),3.f)));
        const V reflected=n*(2*dot(n,viewer))-viewer;
        const float strip=.095f * std::exp(-sq((reflected.y+.42f*p.y-.81f)*3.65f)
                                         -sq((reflected.x+.19f*p.x+.33f)*1.17f));
        return mat*diffuse+V{1,.99f,.915f}*(spec+strip*gloss*sunlight);
    }
    bool trace(float u,float v,V& rgb) const {
        if(sq(u)+sq(v)>.985f) return false;
        const float sy=(v+.017f)*vc;
        V p=V{u,sy*vc,sy*vs}+viewer*.77f;
        for(int i=0;i<245;i++) {
            float d=distance(p);
            if(d<.00012f) {
                // Refine overstepped grooves before computing their normals.
                if(d<-.0003f) {
                    V hi=p+viewer*.035f;
                    for(int k=0;k<8;k++) {
                        V mid=(p+hi)*.5f;
                        if(distance(mid)<0)p=mid;else hi=mid;
                    }
                }
                rgb=shade(p);return true;
            }
            if(p.z<-.24f)break;
            p=p-viewer*std::max(.0024f,d*(d<.018f?.63f:.76f));
        }
        return false;
    }
};
using Pixel=std::array<unsigned char,4>;
unsigned char encode(float a) {
    return static_cast<unsigned char>(255.f*sat(std::pow(std::max(a,0.f),1.f/2.2f))+.5f);
}
Pixel render(const Scene& m,int x,int y,int width,int samples) {
    V total{};int count=0;
    for(int a=0;a<samples;a++)for(int b=0;b<samples;b++){
        V color;
        float u=2*(x+(a+.5f)/samples)/width-1;
        float v=1-2*(y+(b+.5f)/samples)/width;
        if(m.trace(u,v,color)) {total=total+color;++count;}
    }
    if(count==0) return {};
    V c=total*(1.f/count);
    return {encode(c.x),encode(c.y),encode(c.z),
        static_cast<unsigned char>(255.f*count/(samples*samples)+.5f)};
}
// The 3x3 block at left holds static poses. The 4x6 block at right holds
// the fleeting interstitial poses at half resolution, rendered separately.
Scene pose(int i,bool proof) {
    if(proof){
        static constexpr float k=.70710678f;
        constexpr float pos[][2]={{0,0},{1,0},{-k,-k},{0,1},{0,-1},{-1,0}};
        return Scene(pos[i][0],pos[i][1]);
    }
    if(i==0) return Scene(0,0);
    float travel=i<=8?1.f:i<=16?.32f:i<=24?.695f:1.f;
    float a=((i-1)%8+(i>24?.5f:0.f))*pi/4;
    return Scene(std::cos(a)*travel,std::sin(a)*travel);
}
} // namespace

int main(int argc,char **argv){
    if(argc!=5) {std::fprintf(stderr,"output.rgba tile-size supersampling-axis proof(1)/atlas(0)\n");return 1;}
    const int size=std::atoi(argv[2]),samples=std::atoi(argv[3]);
    if(size<40 || size>1024 || size%2 || samples<1 || samples>8)return 1;
    const bool proof=std::atoi(argv[4])!=0;
    const int w=(proof?3:5)*size,h=(proof?2:3)*size;
    std::vector<Pixel> pixels(size_t(w)*h);
    std::atomic<int> nextRow{0};
    auto work=[&]() {
        for(int y=nextRow++;y<h;y=nextRow++){
            for(int col=0;col<(proof?3:7);col++) {
                const bool half=col>=3;
                const int d=half?size/2:size;
                const int tile=half?9+(y/d)*4+col-3:(y/d)*3+col;
                const int left=half?3*size+(col-3)*d:col*d;
                auto model=pose(tile,proof);
                for(int x=0;x<d;x++) pixels[y*w+left+x]=render(model,x,y%d,d,samples);
            }
        }
    };
    std::vector<std::thread> workers;
    const unsigned jobs=std::clamp(std::thread::hardware_concurrency(),3u,12u)-2;
    for(unsigned i=0;i<jobs;i++)
        workers.emplace_back(work);
    for(auto& t:workers)t.join();
    auto file=std::fopen(argv[1],"wb");
    if(!file)return 2;
    const auto written=std::fwrite(pixels.data(),sizeof(Pixel),pixels.size(),file);
    return std::fclose(file)==0 && written==pixels.size()?0:3;
}
