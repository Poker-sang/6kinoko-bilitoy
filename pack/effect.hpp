#pragma once
#include <vorbis/vorbisfile.h>
#include <cstdint>
#include <cstring>
#include <algorithm>
#include <cmath>
#include <cstdio>

namespace k6 {
struct Clip {
    const std::uint8_t* data;
    std::size_t size, at;
    static std::size_t read(void* dst, std::size_t unit, std::size_t count, void* user) {
        auto& f=*static_cast<Clip*>(user);
        if (!unit) return 0;
        auto n=(std::min)(count,(f.size-f.at)/unit);
        if (n) std::memcpy(dst,f.data+f.at,n*unit);
        f.at+=n*unit;
        return n;
    }
    static int seek(void* user,ogg_int64_t offset,int origin) {
        auto& f=*static_cast<Clip*>(user);
        const std::int64_t base=origin==SEEK_SET?0:origin==SEEK_END?f.size:f.at;
        if ((origin!=SEEK_SET && origin!=SEEK_END && origin!=SEEK_CUR) ||
            offset < -base || offset > static_cast<std::int64_t>(f.size)-base) return -1;
        f.at=static_cast<std::size_t>(base+offset);
        return 0;
    }
    static long tell(void* user) {return static_cast<long>(static_cast<Clip*>(user)->at);}
};
// Each effect is a single independent Vorbis stream. A long clip can serve
// several pages without inserting a codec restart in the middle of a sound.
inline bool effect(const std::uint8_t* data, unsigned size, std::uint32_t skip,
                   std::uint8_t* out, unsigned n) {
    if (size<32 || std::memcmp(data,"OggS",4) || !n || (n&1)) return false;
    Clip source{data,size,0};
    OggVorbis_File stream{};
    const ov_callbacks callbacks{Clip::read,Clip::seek,nullptr,Clip::tell};
    if (ov_open_callbacks(&source,&stream,nullptr,0,callbacks)<0) return false;
    struct Guard { OggVorbis_File* f; ~Guard(){ov_clear(f);} } guard{&stream};
    auto* info=ov_info(&stream,0);
    if (ov_streams(&stream)!=1 || !info || info->channels!=1 || info->rate!=44100 ||
        ov_pcm_total(&stream,-1)<std::int64_t(skip)+n/2) return false;
    if (skip && ov_pcm_seek(&stream,skip)) return false;
    while (n) {
        float** pcm=nullptr;
        const long got=ov_read_float(&stream,&pcm,static_cast<int>((std::min)(2048u,n/2)),nullptr);
        if (got<=0) return false;
        for (int i=0;i<got;++i) {
            // ov_read rounds half-way values differently on SSE and wasm.
            const double sample=std::floor(static_cast<double>(pcm[0][i])*32768.0+0.5);
            if (!std::isfinite(sample)) return false;
            const auto v=static_cast<std::uint16_t>(static_cast<int>(std::clamp(sample,-32768.0,32767.0)));
            *out++=static_cast<std::uint8_t>(v);
            *out++=static_cast<std::uint8_t>(v>>8);
        }
        n-=2*got;
    }
    return true;
}
}
