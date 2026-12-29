// Development build only. No script console or state readers in release.
#include "kinoko/game_host.h"
#include "kinoko/actor_records.hpp"
#include "kinoko/camera_records.hpp"
#include <emscripten/emscripten.h>
#include <squirrel.h>
#include <algorithm>
#include <malloc.h>
#include <cstring>
#include <string>
#include <vector>
extern "C" {
extern SQVM* kinoko_primary_vm;
EMSCRIPTEN_KEEPALIVE unsigned k6_allocated() { return mallinfo().uordblks; }
EMSCRIPTEN_KEEPALIVE const float* k6_actors() {
    using namespace kinoko;
    using A=actor::ActorRecord;
    const auto& o=*kinoko_game_objects();
    const camera::View camera(o.camera);
    const actor::ManagerView manager(o.actors);
    const auto count=manager.get(&actor::ManagerPrefix::iteration_count);
    auto** items=manager.get(&actor::ManagerPrefix::iteration).begin;
    static std::vector<float> data;
    data.clear();
    data.push_back(camera.get(&camera::Record::x));data.push_back(camera.get(&camera::Record::y));data.push_back(0);
    for(int i=0;items && i<count;++i) {
        if(!items[i])continue;
        const actor::ActorView v(items[i]);
        if(!v.get(&A::active))continue;
        data.insert(data.end(),{float(v.get(&A::pool_handle)),float(v.get(&A::take)),
            v.get(&A::x),v.get(&A::y),v.get(&A::velocity_x),v.get(&A::velocity_y),
            float(v.get(&A::hits)[3]),float(v.get(&A::visible)),float(v.get(&A::frame_index))});
        data[2]++;
    }
    return data.data();
}

static char source[16384];
EMSCRIPTEN_KEEPALIVE char* k6_scratch() { return source; }
EMSCRIPTEN_KEEPALIVE const char* k6_inspect() {
    auto* vm=kinoko_primary_vm;
    static std::string value;
    value.clear();
    const auto top=sq_gettop(vm);
    struct Restore { SQVM* vm; SQInteger top; ~Restore(){sq_settop(vm,top);} } restore{vm,top};
    auto error=[&]{
        const SQChar* message=nullptr;
        sq_getlasterror(vm);sq_getstring(vm,-1,&message);
        value="ERROR ";value+=message?message:"unknown";
        return value.c_str();
    };
    if(SQ_FAILED(sq_compilebuffer(vm,source,strlen(source),"test",SQFalse)))return error();
    sq_pushroottable(vm);
    if(SQ_FAILED(sq_call(vm,1,SQTrue,SQFalse)))return error();
    if(sq_gettype(vm,-1)==OT_STRING) {
        const SQChar* str=nullptr;
        if(SQ_SUCCEEDED(sq_getstring(vm,-1,&str)))value.assign(str,sq_getsize(vm,-1));
    } else if(sq_gettype(vm,-1)==OT_INTEGER) {
        SQInteger n=0;sq_getinteger(vm,-1,&n);value=std::to_string(n);
    }
    return value.c_str();
}
}
