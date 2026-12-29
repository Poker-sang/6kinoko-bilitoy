// The original ACT layouts, script callbacks and numeral atlases are unchanged.
// Supply the chosen language at the texture boundary, once per cached sheet.
#include "menu_labels.hpp"
#include "kinoko/compat/resource_rules.hpp"
#include <emscripten/emscripten.h>
#include <zlib.h>
#include <algorithm>
#include <array>
#include <cstdio>
#include <string>
#include <stdexcept>
#include <vector>

namespace kinoko::web::menu {
enum class Kind : uint8_t {
    Clear, Slots, KeyNames, Warning, Stats, Award,
    Help1, Help2, Help3, Help4, Help5, Help6, Help7, Help8, Help9
};
enum class Color : uint8_t { White, Green, Rose, Yellow, Red, Sky, Brown, Cream, Key, Copy };
struct Run {
    uint16_t x, y, w, h;
    uint32_t offset;
    Color color;
};
struct Sheet {
    const char* name;
    uint16_t w, h;
    Kind kind;
    uint16_t first, count;
};
namespace {
#include "menu_layout.inc"
struct HelpPatch {
    uint16_t top, bottom;
    uint32_t offset, length, crc;
};
#include "help_layout.inc"
constexpr unsigned help_width=448, help_height=224;
constexpr size_t palette_bytes=256*3;
// 0 = original Japanese, 1 = Simplified Chinese, 2 = Traditional Chinese.
uint8_t language=1;

constexpr bool valid_layout() {
    if (run_stride*2!=std::size(runs)) return false;
    if (std::size(help_patches)!=unsigned(Kind::Help9)-unsigned(Kind::Help1)+1) return false;
    size_t offset=0;
    for (const auto& p : help_patches) {
        if (p.top>=p.bottom || p.bottom>help_height || p.offset!=offset || !p.length)
            return false;
        offset+=p.length;
    }
    for (const auto& s : sheets) for (size_t start : {size_t(0),run_stride}) {
        if (s.first+s.count>run_stride) return false;
        if (s.kind>=Kind::Help1 && (s.w!=help_width || s.h!=help_height)) return false;
        unsigned blocks=0;
        for (size_t i=start+s.first;i<start+s.first+s.count;++i) {
            const auto& a=runs[i];
            if (a.color==Color::Copy && (++blocks>2 || a.w>35 || a.h>18 ||
                s.w!=448 || s.h!=224)) return false;
            if (a.x+a.w>s.w || a.y+a.h>s.h ||
                a.offset+size_t(a.w)*a.h>mask_bytes) return false;
        }
    }
    return true;
}
static_assert(valid_layout(), "Chinese menu labels outside atlas");

// Each block is independently compressed. Keep only the text masks between
// sheets. Help art is decompressed just for the current texture upload.
std::vector<uint8_t> load_block(const char* path, uint32_t offset, size_t length,
                                size_t size, uint32_t crc) {
    std::vector<uint8_t> bytes(length), decoded(size);
    auto* f=std::fopen(path,"rb");
    if (!f) throw std::runtime_error("Missing menu data");
    const bool ok=(!offset || std::fseek(f,offset,SEEK_SET)==0) &&
                  std::fread(bytes.data(),1,length,f)==length;
    std::fclose(f);
    z_stream stream{};
    stream.next_in=bytes.data();
    stream.avail_in=length;
    stream.next_out=decoded.data();
    stream.avail_out=size;
    if (!ok || inflateInit(&stream)!=Z_OK)
        throw std::runtime_error("Cannot read menu data");
    const auto status=inflate(&stream,Z_FINISH);
    inflateEnd(&stream);
    if (status!=Z_STREAM_END || stream.total_in!=length || stream.total_out!=size ||
        crc32(0,decoded.data(),size)!=crc)
        throw std::runtime_error("Invalid menu data");
    return decoded;
}

// CV2 uses unassociated BGRA. The high nibble covers the whole silhouette,
// the low nibble the ink. This preserves edge color on both opaque help cards
// and transparent menu labels, even while the original scripts fade them.
void print(const Run& run, uint32_t* dst, int pitch, const uint8_t* masks) {
    constexpr uint32_t colors[]={
        0xffffff,0xacd598,0xf29c9f,0xfff100,0xe60012,0x7dcdf4,0x392315,0xfff799,0xfff799
    };
    const auto ink=colors[unsigned(run.color)];
    const auto edge=run.color==Color::Brown ? 255u : 0u;
    const auto* mask=masks+run.offset;
    for (unsigned y=0;y<run.h;++y) {
        for (unsigned x=0;x<run.w;++x,++mask) {
            if (!*mask) continue;
            const unsigned a=*mask>>4, inner=*mask&15;
            auto& p=dst[(run.y+y)*pitch+run.x+x];
            const unsigned previous=(p>>24)*(15-a);
            const unsigned total=255*a+previous;
            uint32_t c=((total+7)/15)<<24;
            for (unsigned shift=0;shift<24;shift+=8) {
                auto sum=(((ink>>shift)&255)*inner+edge*(a-inner))*255u;
                sum+=((p>>shift)&255)*previous;
                c|=((sum+total/2)/total)<<shift;
            }
            p=c;
        }
    }
}

struct Tile {int x,y;};
Tile block_tile(Kind k, int index) {
    switch (k) {
    case Kind::Help4: return {234,104};
    case Kind::Help5: return {234,130};
    case Kind::Help6: return index ? Tile{218,100} : Tile{238,46};
    default: return {234,112};
    }
}

// Replace just the former type and tile locations. Each nonzero index
// selects an exact opaque RGB color. Everything else stays in the CV2.
void restore_help(Kind kind, uint32_t* dst) {
    const auto& patch=help_patches[unsigned(kind)-unsigned(Kind::Help1)];
    const size_t count=help_width*(patch.bottom-patch.top);
    const auto raw=load_block("/help-zh.bin",patch.offset,patch.length,palette_bytes+count,patch.crc);
    dst+=help_width*patch.top;
    for (size_t i=0;i<count;++i) {
        const auto index=raw[palette_bytes+i];
        if (!index) continue;
        const auto* rgb=raw.data()+3*index;
        dst[i]=0xff000000u | (rgb[0]<<16) | (rgb[1]<<8) | rgb[2];
    }
}
} // namespace

const Sheet* find(std::string_view asset, uint32_t w, uint32_t h) {
    auto name=kinoko::compat::runtime_archive_lookup_path(asset);
    for (auto& c:name) if(c>='A' && c<='Z') c+='a'-'A';
    if (name.rfind("data/system/",0)!=0) return nullptr;
    for (const auto& s:sheets)
        if (w==s.w && h==s.h && name==s.name) return &s;
    return nullptr;
}
uint8_t edition(){ return language; }
extern "C" EMSCRIPTEN_KEEPALIVE void k6_menu_language(int choice) {
    language=choice>=0 && choice<=2 ? uint8_t(choice) : 1;
}

void draw(const Sheet& sheet, uint8_t* pixels) {
    static const auto masks=load_block("/menus-zh.bin",0,packed_bytes,mask_bytes,mask_crc);
    const int w=sheet.w,h=sheet.h;
    const auto kind=sheet.kind;
    const size_t first=sheet.first+(language==2 ? run_stride : 0);
    auto* dst=reinterpret_cast<uint32_t*>(pixels);
    const auto fill=[&](int x,int y,int dx,int dy,uint32_t value=0u) {
        for(int j=y;j<y+dy;++j) std::fill_n(dst+w*j+x,dx,value);
    };
    // Save the small square illustrations before switching the text layer.
    std::array<std::array<uint32_t,35*18>,2> blocks{};
    int stamp=0;
    for (int j=0;j<sheet.count;++j) {
        const auto& r=runs[first+j];
        if (r.color!=Color::Copy) continue;
        const auto [x,y]=block_tile(kind,stamp);
        for(int row=0;row<r.h;++row)
            std::copy_n(dst+w*(y+row)+x,r.w,blocks[stamp].data()+row*r.w);
        ++stamp;
    }
    switch (kind) {
    case Kind::Clear:
        fill(0,0,w,h);
        break;
    case Kind::Slots:
        fill(0,0,96,96);
        fill(112,0,w-112,96);
        fill(0,96,w,h-96);
        break;
    case Kind::KeyNames:
        fill(0,224,64,16);fill(64,240,64,16);fill(192,240,64,16);fill(256,288,64,16);
        break;
    case Kind::Stats:
        fill(0,0,148,111);fill(34,111,114,18);fill(0,129,148,h-129);
        break;
    case Kind::Award:
        // The icon on the left is distinct for every unlocked achievement.
        fill(63,0,w-63,h);
        break;
    case Kind::Warning:
        fill(71,14,215,60,0xffe60012u);
        fill(137,79,84,61,0xffe60012u);
        break;
    default:
        restore_help(kind,dst);
    }
    stamp=0;
    for (int j=0;j<sheet.count;++j) {
        const auto& r=runs[first+j];
        if (r.color!=Color::Copy) {
            print(r,dst,w,masks.data());
            continue;
        }
        for (int row=0;row<r.h;++row)
            std::copy_n(blocks[stamp].data()+row*r.w,r.w,dst+w*(r.y+row)+r.x);
        ++stamp;
    }
}
} // namespace kinoko::web::menu
