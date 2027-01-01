// Web Audio owns the playback clock. The original game still owns all PCM,
// the Vorbis decoder, fade envelopes and the 1 MiB BGM circular buffer.
#include "kinoko/audio_output.hpp"
#include <emscripten/emscripten.h>
#include <algorithm>
#include <cstring>
#include <utility>
// The packaged browser loader can defer a complete compressed music file.
// Loose builds and the standalone HTML always have the full archive.
EM_JS(int, kinoko_web_music_ready, (const char* path), {
    if (!Module['musicReady']) return 1;
    return Module['musicReady'](path ? UTF8ToString(path) : "") ? 1 : 0;
});

namespace kinoko::audio {
namespace {
EM_JS(void, web_attach,(unsigned id,unsigned rate,unsigned channels,unsigned bits,
         const uint8_t* samples,unsigned size), {
    Module['sound'].attach(id,rate,channels,bits,samples,size);
});
EM_JS(void, web_release,(unsigned id), { Module['sound'].release(id); });
EM_JS(void, web_write,(unsigned id,unsigned offset,unsigned bytes,const uint8_t* ptr), {
    Module['sound'].write(id,offset,bytes,ptr);
});
EM_JS(void, web_control,(unsigned id,int op,unsigned arg), {
    Module['sound'].control(id,op,arg);
});
EM_JS(unsigned, web_position,(unsigned id), { return Module['sound'].position(id); });
EM_JS(int, web_playing,(unsigned id), { return Module['sound'].playing(id)?1:0; });
EM_JS(void, web_gain,(unsigned id,float gain), { Module['sound'].gain(id,gain); });

class Voice final : public OutputBuffer {
    PcmFormat format;
    // The original mixer reserves 32 secondary 256 KiB stream slots.
    // Preserve their identity and settings, but materialize PCM storage
    // only on the first write. The Web Audio backend rarely uses these.
    const size_t capacity;
    std::vector<uint8_t> pcm;
    uint32_t id;
public:
    Voice(PcmFormat f,size_t bytes):format(f),capacity(bytes) {
        static uint32_t serial=0;
        id=++serial;
        web_attach(id,f.rate,f.channels,f.bits,nullptr,capacity);
    }
    ~Voice() override { web_release(id); }
    bool write(size_t offset,const void* data,size_t count) override {
        if(!data || offset>=capacity || count>capacity ||
            offset%format.frame_bytes() || count%format.frame_bytes()) return false;
        if(!count)return true;
        if(pcm.empty()) {
            try {pcm.resize(capacity,format.bits==8?128:0);}
            catch(const std::bad_alloc&) {return false;}
        }
        const size_t first=std::min(count,capacity-offset);
        std::memcpy(pcm.data()+offset,data,first);
        if(count>first) std::memcpy(pcm.data(),static_cast<const uint8_t*>(data)+first,count-first);
        web_write(id,offset,count,pcm.data());
        return true;
    }
    bool play(bool looping) override {
        if(pcm.empty())return false;
        web_control(id,1,looping);
        return true;
    }
    bool stop() override { web_control(id,2,0);return true; }
    bool seek(size_t offset) override {
        if(offset>=capacity || offset%format.frame_bytes()) return false;
        web_control(id,3,offset);return true;
    }
    bool playing() const override { return web_playing(id); }
    size_t position() const override { return web_position(id); }
    void volume_db(int32_t db) override { web_gain(id,amplitude_from_db(db)); }
};
class WebDevice final : public OutputDevice {
public:
    OutputBufferPtr create(PcmFormat f,size_t bytes) override {
        if(!f.rate || !f.channels || f.channels>8 || (f.bits!=8 && f.bits!=16)
            || !bytes || bytes%f.frame_bytes()) return {};
        try { return std::make_shared<Voice>(f,bytes); }
        catch(const std::bad_alloc&) { return {}; }
    }
};
}
std::shared_ptr<OutputDevice> open_sdl_output() { return std::make_shared<WebDevice>(); }
}
