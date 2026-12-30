#include "kinoko/input_actions.hpp"
#include "kinoko/input_manager.h"
#include "kinoko/input_service.h"
#include "kinoko/platform.hpp"
#include "kinoko/replay_runtime.hpp"
#include "kinoko/runtime_options.hpp"
#include "kinoko/runtime_paths.h"
#include <SDL3/SDL.h>
#include <algorithm>
#include <memory>
#include <string>

namespace {
const kinoko::input::Bindings& bindings() {
    using namespace kinoko::input;
    static const auto web=[] {
        auto result=classic_bindings();
        // Combine both sources before counting frames, so pressing or releasing
        // the action button during a run never interrupts the run.
        result[Run].push_back({Source::Touch,Run});
        return result;
    }();
    return web;
}
}
extern "C" void kinoko_input_actions_update(KinokoInputManager* manager) {
    if(!manager)return;
    using namespace kinoko::input;
    static_assert(Count==19);
    Sample sample;
    sample_touch_actions(sample);
    sample.x=manager->published.x;sample.y=manager->published.y;
    std::copy_n(manager->published.buttons,6,sample.buttons);
    for(int i=0;i<256;++i)sample.keys[i]=kinoko_input_key_down(i)!=0;
    for(int i=0;i<kinoko_input_snapshot.controller_count;++i)
        for(int b=0;b<32;++b)sample.pad[b]|=kinoko_input_snapshot.controllers[i].buttons[b]!=0;
    Frame frame;
    std::copy_n(manager->actions.held,Count,frame.held);
    advance(bindings(),sample,frame);
    kinoko_replay_input(manager,frame);
    publish(frame,manager->actions);
}
