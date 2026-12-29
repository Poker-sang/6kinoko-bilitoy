#include "kinoko/runtime_paths.h"
#include "kinoko/runtime_options.hpp"
#include "kinoko/mod_resources.hpp"
#ifdef _WIN32
#include <windows.h>
#endif
#include "kinoko/base_utilities.h"
#include "kinoko/game_runtime.h"
#include "kinoko/input_service.h"
#include "kinoko/timer_events.h"
#include "kinoko/application.h"
#include "kinoko/application_runtime.hpp"
#include "kinoko/audio_runtime.h"
#include "kinoko/graphics_device.h"
#include "kinoko/graphics_lock.hpp"
#include "kinoko/renderer.h"
#include "kinoko/render_target.h"
#include "kinoko/scene_queue.h"
#include "kinoko/archive_random.h"
#include "kinoko/game_math.h"
#include "../platform/resources/resource.h"
#include "kinoko/runtime_clock.h"
#include "kinoko/replay_runtime.hpp"
#include "kinoko/tas_bridge.hpp"
#include "kinoko/platform.hpp"
#include <SDL3/SDL.h>
#include <cstdlib>
#include <cstdio>
#include <cstring>
#include <mutex>
#include <new>

extern "C" {
void kinoko_trace(const char*);
}

namespace kinoko::application {
State state;
namespace {
using CriticalLock=kinoko::runtime::Lock;
using namespace kinoko::runtime;
Scene* create_scene(Manager* manager, int32_t id) try {
    return manager ? manager->methods->create_scene(manager, nullptr, id) : nullptr;
} catch (const std::bad_alloc&) {
    return nullptr;
}
unsigned long __stdcall load_scene_worker(void*) {
    if (auto* next = create_scene(state.config.manager, state.requested_scene)) {
        CriticalLock lock(&state.scene_lock);
        state.pending_scene = next;
    } else {
        state.fail_scene_load();
    }
    return 0;
}
}

// 40D836..40D872: input service, keyboard and enumeration are required when
// enabled. Mouse creation is attempted, but its return does not gate startup.
bool initialize_input_audio(const Configuration& configuration) {
    if (configuration.input) {
        state.input_initialized = static_cast<uint8_t>(kinoko_input_initialize()) != 0;
        if (!state.input_initialized) return false;
        if (!static_cast<uint8_t>(kinoko_input_open_keyboard())) return false;
        if (!static_cast<uint8_t>(kinoko_input_open_controllers())) return false;
        kinoko_input_open_mouse();
    }
    if (configuration.audio) {
        state.audio_initialized = static_cast<uint8_t>(kinoko_audio_initialize_device()) != 0;
        if (!state.audio_initialized) return false;
    }
    return true;
}

bool initialize_components() {
    const auto& configuration = state.config;
    if (configuration.graphics) {
        if (!kinoko_graphics_create(configuration.width, configuration.height)) return false;
        state.graphics_initialized = true;
        if (!kinoko_renderer_initialize()) return false;
        state.renderer_initialized = true;
    }
    if (!initialize_input_audio(configuration)) return false;
    state.statistics_time = kinoko_clock_milliseconds();
    // A callback may acquire resources before reporting failure. Allocation
    // alone, however, does not give the manager any script state to tear down.
    if (auto* manager = configuration.manager) {
        state.manager_started = true;
        if (!manager->methods->initialize(manager, nullptr)) return false;
    }
    if (auto* transition = configuration.transition) {
        state.transition_started = true;
        transition->methods->initialize(transition, nullptr);
    }
    state.requested_scene = configuration.initial_scene;
    state.current_scene = -1;
    state.pending_scene = create_scene(configuration.manager, configuration.initial_scene);
    return !configuration.manager || state.pending_scene;
}

void update_frame() {
    if (state.config.input) kinoko_input_poll();
    kinoko_math_checkpoint("input-done", 0);
    auto* manager = state.config.manager;
    auto* transition = state.config.transition;
    if (manager) manager->methods->update(manager, nullptr);
    if (state.current_scene != state.requested_scene) {
        if (!transition || transition->methods->ready(transition, nullptr)) activate_pending_scene();
    } else {
        if (transition) transition->methods->update(transition, nullptr);
        if (state.scene) {
            state.requested_scene = state.scene->methods->update(state.scene, nullptr);
            if (state.requested_scene == -1) state.running.store(false);
            else ++state.frame_count;
        }
        if (state.requested_scene != -1 && state.requested_scene != state.current_scene) {
            load_scene_worker(nullptr);
        }
    }
    kinoko_math_checkpoint("scene-done", 0);
}
bool draw_frame() {
    { kinoko::graphics::Lock lock; kinoko_renderer.present_pending = 0; }
    int32_t ready = 1;
    if (state.scene) ready = state.scene->methods->draw(state.scene, nullptr) & 1;
    if (state.config.manager) ready &= state.config.manager->methods->draw(state.config.manager, nullptr);
    if (state.config.transition) ready &= state.config.transition->methods->draw(state.config.transition, nullptr);
    if (ready) {
        { kinoko::graphics::Lock lock; kinoko_renderer.present_pending = 1; }
        if (!state.config.separate_draw && state.display_event) kinoko::runtime::signal(state.display_event.get());
    }
    return ready != 0;
}

}

extern "C" void kinoko_application_construct() {
    if (kinoko::application::state.constructed) return;
    kinoko_initialize_scene_queue();
    kinoko::application::state.constructed = true;
}
extern "C" int32_t kinoko_application_frame_count() {
    return static_cast<int32_t>(kinoko::application::state.frame_count.load());
}
extern "C" void kinoko_application_shutdown() {
    using namespace kinoko::application;
    state.running.store(false);
    kinoko::graphics::stop();
    state.game_thread.reset();
    state.load_thread.reset();
    if (state.retire_event) kinoko::runtime::signal(state.retire_event.get());
    state.retire_thread.reset();
    if (state.display_event) kinoko::runtime::signal(state.display_event.get());
    state.display_thread.reset();
    kinoko_destroy_retired_scenes();
    state.retire_event.reset(); state.display_event.reset();
    {
        kinoko::runtime::Lock lock(&state.scene_lock);
        if (state.scene) state.scene->methods->destroy(state.scene, nullptr, 1);
        state.scene = nullptr;
        if (state.pending_scene) state.pending_scene->methods->destroy(state.pending_scene, nullptr, 1);
        state.pending_scene = nullptr;
    }
    if (auto* manager = state.config.manager) {
        if (state.manager_started) manager->methods->shutdown(manager, nullptr);
        state.manager_started = false;
        std::free(manager);
        state.config.manager = nullptr;
    }
    if (auto* transition = state.config.transition) {
        if (state.transition_started) transition->methods->shutdown(transition, nullptr);
        state.transition_started = false;
        std::free(transition);
        state.config.transition = nullptr;
    }
    if (state.audio_initialized) {
        kinoko_audio_shutdown_device();
        state.audio_initialized = false;
    }
    if (state.input_initialized) { kinoko_input_shutdown(); state.input_initialized = false; }
    if (state.renderer_initialized) {
        kinoko_renderer_before_reset(&kinoko_renderer);
        kinoko_remove_device_listener(&kinoko_renderer.listener);
        kinoko_renderer.device = nullptr;
        state.renderer_initialized = false;
    }
    if (state.graphics_initialized) { kinoko_graphics_release(); state.graphics_initialized = false; }
    if (state.timer_period) { kinoko_clock_release_resolution(); state.timer_period = false; }
}
// The browser pumps fixed simulation ticks and owns the window and audio context.
extern "C" int kinoko_application_run(int) {
    using namespace kinoko::application;
    if (!kinoko_application_initialize_host() || !kinoko_use_executable_directory()) return 1;
    if (const auto* missing=kinoko_application_open_archives()) {
        std::fprintf(stderr,"Cannot mount %s\n", missing);
        return 1;
    }
    if (!kinoko::platform::host().open("6kinoko",640,480)) return 1;
    auto& config=state.config;
    config.width=640;
    config.height=480;
    config.manager=kinoko::game::create_manager();
    kinoko_application_set_archive_mode(config.archives != 0);
    kinoko_seed_random(kinoko_clock_milliseconds());
    state.scene_load_failed.store(false);
    state.running.store(true);
    return config.manager && initialize_components() ? 0 : 1;
}
