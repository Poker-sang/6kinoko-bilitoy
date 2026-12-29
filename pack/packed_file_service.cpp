// An alternative implementation of kinoko/file_service.h for the Web build.
// Uses ordinary stdio for saves and loose files. Only the three mount names
// are read from the bundle. The application keeps ownership of archive order.
#include "kinoko/file_service.h"
#include "kinoko/compat/resource_rules.hpp"
#include "kinoko/compat/archive_index.hpp"
#include "predictor.hpp"
#include "effect.hpp"
#include "lzma/LzmaDec.h"
#include <zlib.h>
#include <algorithm>
#include <array>
#include <cstdio>
#include <cstring>
#include <cstdint>
#include <limits>
#include <memory>
#include <mutex>
#include <new>
#include <vector>
#ifndef _WIN32
#include <sys/types.h>
#endif

#ifndef KINOKO_BUNDLE_PATH
#ifdef __EMSCRIPTEN__
#define KINOKO_BUNDLE_PATH "/6kinoko.bin"
#else
#define KINOKO_BUNDLE_PATH "6kinoko.bin"
#endif
#endif

namespace {
using ByteArray = std::vector<std::uint8_t>;
using Lock = std::lock_guard<std::mutex>;
constexpr unsigned slots = 8;
constexpr std::uint32_t invalid_id = UINT32_MAX;
constexpr std::size_t header_size = 48, record_size = 24;
constexpr std::uint32_t max_block = 128u*1024u;

std::int64_t position(std::FILE* handle) {
#ifdef _WIN32
    return _ftelli64(handle);
#else
    return ftello(handle);
#endif
}
bool move_to(std::FILE* handle, std::int64_t delta, int origin) {
#ifdef _WIN32
    return _fseeki64(handle, delta, origin) == 0;
#else
    if (delta < (std::numeric_limits<off_t>::min)() ||
        delta > (std::numeric_limits<off_t>::max)()) return false;
    return fseeko(handle, static_cast<off_t>(delta), origin) == 0;
#endif
}
std::int64_t length_of(std::FILE* handle) {
    const auto saved = position(handle);
    if (saved < 0 || !move_to(handle, 0, SEEK_END)) return -1;
    const auto size = position(handle);
    return move_to(handle, saved, SEEK_SET) ? size : -1;
}
std::uint32_t u32(const std::uint8_t* p) {
    return std::uint32_t(p[0]) | (std::uint32_t(p[1]) << 8) |
        (std::uint32_t(p[2]) << 16) | (std::uint32_t(p[3]) << 24);
}
int dat_index(const char* name) {
    if (std::strncmp(name, "./", 2) == 0) name += 2;
    if (*name == '/') ++name;
    const char* paths[] = {"6kinoko_a.dat", "6kinoko_b.dat", "6kinoko_c.dat"};
    for (int i=0; i<3; ++i) if (std::strcmp(name, paths[i]) == 0) return i;
    return -1;
}
struct Entry {
    std::uint32_t raw, offset, packed, crc, method, origin, begin;
    bool same_payload(const Entry& x) const {
        if ((method&255)==5 && (x.method&255)==5)
            return offset==x.offset && packed==x.packed && crc==x.crc;
        return raw==x.raw && offset==x.offset && packed==x.packed && crc==x.crc && method==x.method;
    }
    bool valid() const {
        if (!raw || raw > max_block || !packed || packed > max_block || origin > begin) return false;
        const unsigned kind = method & 255, prop = (method>>8)&255;
        if (kind==5) return origin && packed>=32 && !(raw&1) && (method>>8)<16384;
        if (packed>raw) return false;
        const unsigned width = method>>16, bpp = method>>24;
        const bool lz = prop==0 || prop==93 || prop==94;
        switch (kind) {
            case 0: return !method && packed==raw;
            case 1: return lz && !width;
            case 2: return width && width<=8192 && !(raw%(4*width)) && prop<4 && packed>=4;
            case 3: return !width && prop && prop<=20 && !(raw&1) && packed>=4+2*prop;
            case 4: return lz && (bpp==2 || bpp==4) && !(raw%bpp) &&
                           packed>bpp*(1+(width&255));
            case 6: return !origin && !begin && lz && !width && raw>=6;
            default: return false;
        }
    }
};
bool un_lzma(std::uint8_t* dst, SizeT out_size, const std::uint8_t* src, SizeT n, Byte prop) {
    static const ISzAlloc allocator{
        [](ISzAllocPtr, size_t bytes) -> void* {return std::malloc(bytes);},
        [](ISzAllocPtr, void* p) {std::free(p);}
    };
    const Byte properties[]={prop,0,0,2,0}; // 128 KiB dictionary, backed by dst
    ELzmaStatus status{};
    SizeT used=n, produced=out_size;
    return LzmaDecode(dst,&produced,src,&used,properties,sizeof(properties),
        LZMA_FINISH_END,&status,&allocator)==SZ_OK && status==LZMA_STATUS_FINISHED_WITH_MARK &&
        used==n && produced==out_size;
}
bool decode(const Entry& e, const std::uint8_t* src, std::uint8_t* dst, unsigned prefix) {
    const unsigned kind=e.method&255, prop=(e.method>>8)&255;
    if (kind==5) {
        return crc32(0,src,prefix+e.packed)==e.crc &&
            k6::effect(src,prefix+e.packed,(e.method>>8)*(max_block/2),dst,e.raw);
    }
    if (kind==1) return un_lzma(dst,e.raw,src,e.packed,Byte(prop));
    if (kind==6) {
        if (!un_lzma(dst,e.raw,src,e.packed,Byte(prop)) || u32(dst+2)!=e.raw-6) return false;
        // Rebuild the original DAT bytes with a private generator. The game's
        // normal mount path still performs the original shared RNG update.
        std::mt19937 local;
        kinoko::compat::decode_dat_index(dst+6,e.raw-6,local);
        return true;
    }
    if (kind==4) {
        const unsigned bpp=e.method>>24, count=1+((e.method>>16)&255), len=bpp*count;
        if (!un_lzma(dst,e.raw/bpp,src+len,e.packed-len,Byte(prop))) return false;
        // Expand from the end so unread indices survive in the same buffer.
        for (unsigned i=e.raw/bpp; i; --i) {
            const auto index=dst[i-1];
            if (index>=count) return false;
            std::memcpy(dst+(i-1)*bpp,src+index*bpp,bpp);
        }
        return true;
    }
    std::memset(dst,0,e.raw);
    if (kind==2) {
        k6::Reader reader(src,e.packed);
        return k6::image(reader,dst,e.raw,e.method>>16,prop) && reader.done();
    }
    if (kind==3) {
        int coeff[20]{};
        for (unsigned k=0;k<prop;++k) {
            int v=src[k*2]+256*src[k*2+1];
            coeff[k]=v>=32768?v-65536:v;
        }
        k6::Reader reader(src+2*prop,e.packed-2*prop);
        return k6::audio(reader,dst,e.raw,coeff,prop) && reader.done();
    }
    return false;
}
struct Segment {
    std::uint32_t length, start, count;
};
struct Page {
    std::uint32_t id = invalid_id;
    std::uint64_t stamp = 0;
    std::unique_ptr<std::uint8_t[]> data;
};
struct CloseFile { void operator()(std::FILE* f) const { std::fclose(f); } };
struct Archive {
    std::mutex mutex;
    std::unique_ptr<std::FILE, CloseFile> stream;
    std::uint32_t page_size = 0;
    std::array<Segment,3> files{};
    std::vector<Entry> table;
    ByteArray effect_header;
    std::array<Page,slots> cache;
    std::unique_ptr<std::uint8_t[]> scratch;
    std::uint64_t clock = 0, misses = 0, hits = 0, bytes_in = 0;
    unsigned allocated = 0;

    // Read only the fixed header and the compact block index on first open.
    bool open() {
        Lock guard(mutex);
        if (stream) return true;
        std::unique_ptr<std::FILE, CloseFile> f(std::fopen(KINOKO_BUNDLE_PATH,"rb"));
        if (!f) return false;
        const auto size = length_of(f.get());
        std::uint8_t header[header_size];
        if (size < static_cast<std::int64_t>(header_size) || size > INT32_MAX ||
            std::fread(header, 1, sizeof(header), f.get()) != sizeof(header) ||
            std::memcmp(header,"K6PACK04",8)) return false;
        page_size = u32(header+8);
        if (page_size != max_block) return false;
        std::uint64_t logical = 0;
        std::uint32_t total = 0;
        for (unsigned i=0; i<3; ++i) {
            const auto n = u32(header+12+4*i);
            logical += n;
            if (n < 6 || logical > INT32_MAX) return false;
            const auto count = u32(header+24+4*i);
            if (!count || count>65536-total || count>n || count<1+(n-1)/page_size) return false;
            files[i] = {n, total, count};
            total += count;
        }
        const auto extra=u32(header+36), stored=u32(header+40);
        if (extra>16384 || !stored || stored>2*record_size*total+1024) return false;
        ByteArray encoded(stored+extra);
        if (std::fread(encoded.data(),1,encoded.size(),f.get()) != encoded.size()) return false;
        const auto check=crc32(crc32(0,header,44),encoded.data(),static_cast<uInt>(encoded.size()));
        if (check!=u32(header+44)) return false;
        ByteArray index(record_size*total);
        if (!un_lzma(index.data(),index.size(),encoded.data(),stored,93)) return false;
        effect_header.assign(encoded.end()-extra,encoded.end());
        const auto base=static_cast<std::uint32_t>(header_size+encoded.size());
        std::uint64_t next=base;
        table.clear();
        table.reserve(total);
        std::vector<unsigned> unique;
        unique.reserve(total);
        for (const auto& file : files) {
            std::uint32_t begin=0;
            for (std::uint32_t k=0; k<file.count; ++k) {
                const auto* p = index.data() + (file.start+k)*record_size;
                Entry e{u32(p), u32(p+4), u32(p+8), u32(p+12),u32(p+16),u32(p+20),begin};
                if (e.offset>static_cast<std::uint32_t>(size)-base) return false;
                e.offset+=base;
                if (!e.valid() || e.raw>file.length-begin) return false;
                if ((e.method&255)==5 && (!extra || e.packed>max_block-extra)) return false;
                if (e.offset==next) {
                    next+=e.packed;
                    if (next>static_cast<std::uint64_t>(size)) return false;
                    unique.push_back(static_cast<unsigned>(table.size()));
                } else {
                    auto it=std::lower_bound(unique.begin(),unique.end(),e.offset,
                        [this](unsigned i, std::uint32_t at){return table[i].offset<at;});
                    if (it==unique.end() || !e.same_payload(table[*it])) return false;
                }
                begin+=e.raw;
                table.push_back(e);
            }
            if (begin!=file.length) return false;
        }
        if (next != static_cast<std::uint64_t>(size)) return false;
        bytes_in = base;
        stream = std::move(f);
        return true;
    }
    const std::uint8_t* page(std::uint32_t id) {
        const auto& e = table[id];
        // Physical keys use offsets below 2 GiB. Effects use a disjoint space
        // because different PCM ranges may share the same Vorbis stream.
        const bool effect=(e.method&255)==5;
        const auto key=effect?(id|0x80000000u):e.offset;
        auto* victim = &cache.front();
        for (auto& p : cache) {
            if (p.id == key) {
                ++hits;
                p.stamp = ++clock;
                return p.data.get();
            }
            if (p.stamp < victim->stamp) victim = &p;
        }
        ++misses;
        victim->id = invalid_id;
        victim->stamp = 0;
        if (!victim->data) {
            victim->data.reset(new(std::nothrow) std::uint8_t[page_size]);
            if (!victim->data) return nullptr;
            ++allocated;
        }
        auto* output = victim->data.get();
        if (!move_to(stream.get(),e.offset,SEEK_SET)) return nullptr;
        const bool encoded = e.method!=0;
        if (encoded && !scratch) {
            scratch.reset(new(std::nothrow) std::uint8_t[page_size]);
            if (!scratch) return nullptr;
        }
        auto* input = encoded ? scratch.get() : output;
        const auto prefix=effect?static_cast<unsigned>(effect_header.size()):0u;
        if (prefix) std::memcpy(input,effect_header.data(),prefix);
        if (std::fread(input+prefix,1,e.packed,stream.get()) != e.packed) return nullptr;
        bytes_in += e.packed;
        if (encoded && !decode(e,input,output,prefix)) return nullptr;
        if (!effect && crc32(0,output,e.raw) != e.crc) return nullptr;
        victim->id = key;
        victim->stamp = ++clock;
        return output;
    }
    bool read(int id, std::int64_t& cursor, void* dst, std::uint32_t size, std::uint32_t& done) {
        Lock guard(mutex);
        const auto& segment = files[id];
        auto* out = static_cast<std::uint8_t*>(dst);
        while (done < size && cursor < segment.length) {
            const auto pos = static_cast<std::uint32_t>(cursor);
            const auto first=table.begin()+segment.start;
            auto item=std::upper_bound(first,first+segment.count,pos,
                [](std::uint32_t at,const Entry& e){return at<e.begin;});
            --item;
            const auto block=static_cast<std::uint32_t>(item-table.begin());
            const auto skip=pos-item->begin;
            const auto* data = page(block);
            if (!data) return false;
            const auto n = (std::min)(size-done, table[block].raw-skip);
            std::memcpy(out+done,data+skip,n);
            if (item->origin) kinoko::compat::decode_archive_payload(out+done,n,
                kinoko::compat::archive_payload_key(item->origin));
            done += n;
            cursor += n;
        }
        return true;
    }
};
Archive& bundle() {
    static Archive b;
    return b;
}
}

struct KinokoFile {
    int dat = -1;
    std::int64_t cursor = 0;
    std::FILE* plain = nullptr;
};
extern "C" KinokoFile* kinoko_file_open(const char* path, KinokoFileMode mode) {
    if (!path || mode < KINOKO_FILE_READ || mode > KINOKO_FILE_WRITE) return nullptr;
    std::unique_ptr<KinokoFile> f(new(std::nothrow) KinokoFile);
    if (!f) return nullptr;
    f->dat = dat_index(path);
    if (f->dat >= 0) {
        if (mode == KINOKO_FILE_WRITE) return nullptr;
        try {
            if (!bundle().open()) return nullptr;
        } catch (...) { return nullptr; }
    } else {
        f->plain = std::fopen(path, mode == KINOKO_FILE_WRITE ? "wb" : "rb");
        if (!f->plain) return nullptr;
    }
    return f.release();
}
extern "C" KinokoFile* kinoko_file_open_utf8(const char* path, KinokoFileMode mode) {
    return kinoko_file_open(path,mode);
}
extern "C" void kinoko_file_close(KinokoFile* f) {
    if (!f) return;
    if (f->plain) std::fclose(f->plain);
    delete f;
}
extern "C" int kinoko_file_read(KinokoFile* f, void* buf, std::uint32_t n, std::uint32_t* done) {
    if (done) *done = 0;
    if (!f || !done || (!buf && n)) return 0;
    if (!n) return 1;
    if (f->dat >= 0) return bundle().read(f->dat,f->cursor,buf,n,*done);
    *done = static_cast<std::uint32_t>(std::fread(buf,1,n,f->plain));
    return !std::ferror(f->plain);
}
extern "C" int kinoko_file_write(KinokoFile* f, const void* buf, std::uint32_t n, std::uint32_t* done) {
    if (done) *done = 0;
    if (!f || !done || f->dat >= 0 || (!buf && n)) return 0;
    if (!n) return 1;
    *done = static_cast<std::uint32_t>(std::fwrite(buf,1,n,f->plain));
    return *done == n && std::fflush(f->plain) == 0;
}
extern "C" std::int64_t kinoko_file_size(KinokoFile* f) {
    if (!f) return -1;
    if (f->dat >= 0) return bundle().files[f->dat].length;
    return length_of(f->plain);
}
extern "C" std::int64_t kinoko_file_seek(KinokoFile* f, std::int64_t offset, std::uint32_t origin) {
    if (!f || origin > KINOKO_FILE_END) return -1;
    if (f->dat < 0) {
        const int origins[] = {SEEK_SET, SEEK_CUR, SEEK_END};
        return move_to(f->plain,offset,origins[origin]) ? position(f->plain) : -1;
    }
    const std::int64_t base = origin == KINOKO_FILE_CURRENT ? f->cursor :
        origin == KINOKO_FILE_END ? kinoko_file_size(f) : 0;
    if (offset < -base || offset > INT64_MAX - base) return -1;
    return f->cursor = base + offset;
}

#ifdef __EMSCRIPTEN__
// No reader borrows page data outside Archive::read. Preserve the index,
// stream and virtual cursors so resumed decoders continue at the same byte.
extern "C" void kinoko_web_trim_pages() {
    auto& b=bundle();
    Lock guard(b.mutex);
    for(auto& page:b.cache)page=Page{};
    b.allocated=0;
    b.scratch.reset();
}
#endif
#ifdef KINOKO_PACK_TEST
extern "C" void kinoko_pack_stats(std::uint64_t* out) {
    auto& b = bundle();
    Lock guard(b.mutex);
    out[0]=b.hits; out[1]=b.misses; out[2]=b.bytes_in;
    out[3]=b.allocated*b.page_size; out[4]=b.scratch ? b.page_size : 0;
    out[5]=b.table.size(); out[6]=b.page_size;
}
#endif
