// Single-threaded browser host. Keep the game's input polling, update and draw
// in one tick. The DOM owns real time, backgrounding and presentation cadence.
#include "kinoko/application.h"
#include "kinoko/application_runtime.hpp"
#include "kinoko/diagnostics.h"
#include "kinoko/game_host.h"
#include "kinoko/game_runtime.h"
#include "kinoko/game_script_host.h"
#include <squirrel.h>
#include "kinoko/graphics_device.h"
#include "kinoko/input_manager.h"
#include "kinoko/platform.hpp"
#include "kinoko/replay_runtime.hpp"
#include "kinoko/scene_queue.h"
#include "kinoko/timer_events.h"
#include <SDL3/SDL.h>
#include <emscripten/emscripten.h>
#include <algorithm>
#include <cerrno>
#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <dirent.h>
#include <fnmatch.h>
#include <stdexcept>
#include <strings.h>
#include <sys/stat.h>
#include <vector>

extern "C" void kinoko_web_audio_tick();

namespace {
uint64_t game_ms = 0;
uint32_t next_delay = 0, touch = 0;
bool quit = false, started = false;
#ifdef K6_DEBUG
uint32_t collections = 0;
#endif
std::array<uint8_t,256> physical{};
EM_JS(void, web_message, (int error, const char* title,const char* text), {
    Module['onMessage'](error, UTF8ToString(title), UTF8ToString(text));
});
EM_JS(void, web_saved, (const char* path), {
    Module['onSaved'](UTF8ToString(path), FS);
});
int fail(const char* text) {
    web_message(1, "6kinoko", text);
    quit=true;
    return -1;
}
}

// The browser takes the place of the SDL event source. Virtual keys use the
// current in-game mapping as well, including a restored keyconfig.dat.
struct SDL_Window {};
namespace kinoko::platform {
struct Platform::State { SDL_Window window; };
Platform::Platform() = default;
Platform::~Platform() = default;
Platform& host() { static Platform platform; return platform; }
bool Platform::open(const char*,int,int,bool) { state_=std::make_unique<State>();return true; }
SDL_Window* Platform::window() const noexcept { return state_? &state_->window:nullptr; }
Input Platform::consume_input() {
    Input sample;
    sample.keys=physical;
    if (touch) {
        const auto& a=kinoko_game_objects()->input->keyboard.assignment;
        const int scans[]={a.left,a.right,a.up,a.down,a.buttons[0],a.buttons[3],a.buttons[2],a.buttons[1],1,28};
        for(unsigned i=0; i<std::size(scans); ++i)
            if((touch&(1u<<i)) && scans[i]>0 && scans[i]<256)
                sample.keys[scans[i]]=0x80;
    }
    return sample;
}
}

// Bits 0..9 above use the remappable keyboard. Bit 10 bypasses the keyboard:
// only the script's Run binding receives it, never b3, Attack or Carry.
void kinoko::input::sample_touch_actions(Sample& sample) {
    constexpr uint32_t auto_run = 1u << 10; // AUTO_RUN in web/controls.js
    sample.touch[Run] = (touch & auto_run) != 0;
}

// Desktop-only replay launcher hooks. Ordinary native sessions follow this
// same live-input branch. The web test harness drives the real poll boundary.
bool kinoko_replay_begin_frame() { return true; }
void kinoko_replay_end_frame() {}
bool kinoko_replay_allow_rebind() { return true; }
void kinoko_replay_input(KinokoInputManager*,kinoko::input::Frame&) {}

extern "C" {
void kinoko_frame_timer_initialize() noexcept(false) {}
EMSCRIPTEN_KEEPALIVE uint8_t* k6_keys() { return physical.data(); }
EMSCRIPTEN_KEEPALIVE int k6_boot() try {
    if (started) return 0;
    kinoko_diagnostics_initialize();
    game_ms=uint32_t(emscripten_get_now())+1000;
    if(kinoko_application_run(1)) return fail("Game initialization failed");
    started=true;
    return 0;
} catch (const std::exception& e) { return fail(e.what()); }
// Restrict the touch run assist to playable frames. Menus, conversations
// and transitions must receive only the player's actual buttons.
EMSCRIPTEN_KEEPALIVE int k6_playing() {
    constexpr int player_group = 4; // GP_PLAYER in data/script/global
    if(!started || quit || !(kinoko_game_masks.update & player_group)) return 0;
    const auto& cb = *kinoko_game_global_callback();
    auto* vm = cb.vm;
    if(!vm || cb.closure.type != OT_CLOSURE) return 0;
    const auto top = sq_gettop(vm);
    sq_pushroottable(vm);
    sq_pushstring(vm,"UpdateGlobal",-1);
    HSQOBJECT fn{};
    bool match = SQ_SUCCEEDED(sq_rawget(vm,-2)) &&
                 SQ_SUCCEEDED(sq_getstackobj(vm,-1,&fn)) && fn._type==OT_CLOSURE &&
                 reinterpret_cast<intptr_t>(fn._unVal.pClosure)==cb.closure.value;
    if(match) {
        sq_pop(vm,1);
        sq_pushstring(vm,"player",-1);
        match = SQ_SUCCEEDED(sq_rawget(vm,-2)) && sq_gettype(vm,-1)==OT_INSTANCE;
    }
    sq_settop(vm,top);
    return match;
}
EMSCRIPTEN_KEEPALIVE int k6_frame(uint32_t keys) try {
    using namespace kinoko::application;
    if (!started || quit || !state.is_running()) return -1;
    touch=keys;
    game_ms+=16;
    update_frame();
    if(draw_frame()) kinoko_graphics_present();
    if(kinoko::graphics::failed(kinoko_graphics_poll())) return fail("WebGL frame submission failed");
    kinoko_destroy_retired_scenes();
    kinoko_web_audio_tick();
    if(state.scene_load_failed.load()) return fail("Scene load failed");
    if(quit || !state.is_running()) return -1;
#ifdef K6_DEBUG
    collections += kinoko_script_collect_after_reset();
#else
    kinoko_script_collect_after_reset();
#endif
    auto delay=std::exchange(next_delay,0u);
    game_ms+=delay;
    return static_cast<int>(delay);
} catch (const std::exception& e) { return fail(e.what()); }
#ifdef K6_DEBUG
EMSCRIPTEN_KEEPALIVE const KinokoInputAssignment* k6_binding() {
    return &kinoko_game_objects()->input->keyboard.assignment;
}
EMSCRIPTEN_KEEPALIVE const KinokoInputPublishedState* k6_input() {
    return &kinoko_game_objects()->input->published;
}
EMSCRIPTEN_KEEPALIVE int k6_frame_count() { return kinoko_application_frame_count(); }
EMSCRIPTEN_KEEPALIVE uint32_t k6_gc_count() { return collections; }
#endif

// The subset of SDL3 used at the portable engine boundary, backed by MEMFS.
const char* SDL_GetError() { return std::strerror(errno); }
const char* SDL_GetBasePath() { return "/"; }
const char* SDL_getenv(const char* name) { return std::getenv(name); }
void SDL_free(void* p) { std::free(p); }
Uint64 SDL_GetTicks() { return game_ms; }
void SDL_Delay(Uint32 ms) { next_delay+=ms; }
int SDL_strcasecmp(const char* a,const char* b) { return strcasecmp(a,b); }
int SDL_strncasecmp(const char* a,const char* b,size_t n) { return strncasecmp(a,b,n); }
int SDL_snprintf(char* text,size_t count,const char* fmt,...) {
    va_list args;
    va_start(args,fmt);
    const int len=std::vsnprintf(text,count,fmt,args);
    va_end(args);
    return len;
}
bool SDL_GetWindowSize(SDL_Window*,int* width,int* height) {
    if(width) *width=640;
    if(height) *height=480;
    return true;
}
bool SDL_ShowSimpleMessageBox(SDL_MessageBoxFlags flags,const char* title,const char* text,SDL_Window*) {
    web_message((flags&SDL_MESSAGEBOX_ERROR)!=0,title?title:"",text?text:"");
    return true;
}
bool SDL_ShowMessageBox(const SDL_MessageBoxData* data,int* button) {
    if(button) *button=0;
    return data && SDL_ShowSimpleMessageBox(data->flags,data->title,data->message,data->window);
}
bool SDL_PushEvent(SDL_Event* event) {
    if(event && event->type==SDL_EVENT_QUIT) { quit=true; return true; }
    return false;
}
void* SDL_LoadFile(const char* path,size_t* bytes) {
    if(bytes) *bytes=0;
    auto* f=std::fopen(path,"rb");
    if(!f) return nullptr;
    std::fseek(f,0,SEEK_END);
    long size=std::ftell(f);
    std::rewind(f);
    char* data=size>=0?static_cast<char*>(std::malloc(size+1)):nullptr;
    if(data && std::fread(data,1,size,f)==static_cast<size_t>(size)) {
        data[size]=0;
        if(bytes) *bytes=size;
    } else { std::free(data);data=nullptr; }
    std::fclose(f);
    return data;
}
bool SDL_GetPathInfo(const char* path,SDL_PathInfo* info) {
    struct stat s{};
    if(stat(path,&s)) return false;
    if(info) {
        *info={};info->size=s.st_size;
        info->type=S_ISDIR(s.st_mode)?SDL_PATHTYPE_DIRECTORY:SDL_PATHTYPE_FILE;
    }
    return true;
}
char** SDL_GlobDirectory(const char* path,const char* pattern,SDL_GlobFlags flags,int* count) {
    if(count) *count=0;
    DIR* dir=opendir(path);
    if(!dir) return nullptr;
    std::vector<std::string> found;
    size_t bytes=0;
    while(const auto* entry=readdir(dir)) {
        if(!std::strcmp(entry->d_name,".") || !std::strcmp(entry->d_name,"..")) continue;
        if(pattern && fnmatch(pattern,entry->d_name,(flags&SDL_GLOB_CASEINSENSITIVE)?FNM_CASEFOLD:0)!=0) continue;
        found.emplace_back(entry->d_name);bytes+=found.back().size()+1;
    }
    closedir(dir);
    auto** names=static_cast<char**>(std::malloc(bytes+(found.size()+1)*sizeof(char*)));
    if(!names) return nullptr;
    char* dst=reinterpret_cast<char*>(names+found.size()+1);
    for(size_t i=0;i<found.size();++i) {
        names[i]=dst;std::memcpy(dst,found[i].c_str(),found[i].size()+1);dst+=found[i].size()+1;
    }
    names[found.size()]=nullptr;
    if(count) *count=found.size();
    return names;
}
SDL_IOStream* SDL_IOFromFile(const char* file,const char* mode) {
    return reinterpret_cast<SDL_IOStream*>(std::fopen(file,mode));
}
size_t SDL_WriteIO(SDL_IOStream* f,const void* data,size_t size) {
    return std::fwrite(data,1,size,reinterpret_cast<FILE*>(f));
}
bool SDL_FlushIO(SDL_IOStream* f) { return std::fflush(reinterpret_cast<FILE*>(f))==0; }
bool SDL_CloseIO(SDL_IOStream* f) { return std::fclose(reinterpret_cast<FILE*>(f))==0; }
bool SDL_RemovePath(const char* path) { return std::remove(path)==0; }
bool SDL_RenamePath(const char* from,const char* to) {
    if(std::rename(from,to)!=0) return false;
    web_saved(to);
    return true;
}
}
