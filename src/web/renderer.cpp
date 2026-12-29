// WebGL 2 backend for the modern engine's ordered render passes.
#include "kinoko/gpu_renderer.hpp"
#include <emscripten/html5.h>
#include <GLES3/gl3.h>
#include <algorithm>
#include <cmath>
#include <map>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <utility>

namespace kinoko::gpu {
namespace {
// Keep the original D3D9 pixel centre and RHW convention, including for
// perspective-correct sprite UVs. Every FBO stores row zero at texture v=0.
// Only the final blit into the browser's bottom-up backbuffer inverts Y.
constexpr char vertex_shader[]=R"GLSL(#version 300 es
precision highp float;
layout(location=0) in vec4 pos;
layout(location=1) in vec4 color;
layout(location=2) in vec2 uv;
uniform vec2 extent;
uniform bool clip;
out vec4 tint;
out vec2 coord;
void main() {
    vec4 p = pos;
    if(!clip) {
        vec2 xy = (pos.xy + vec2(0.5)) / extent;
        float w = 1.0 / pos.w;
        p = vec4((xy.x*2.0-1.0)*w, (1.0-xy.y*2.0)*w, pos.z*w, w);
    }
    gl_Position=vec4(p.x,-p.y,p.z*2.0-p.w,p.w);
    tint=color;
    coord=uv;
}
)GLSL";
constexpr char fragment_shader[]=R"GLSL(#version 300 es
precision highp float;
in vec4 tint;
in vec2 coord;
uniform highp sampler2D image;
uniform int comparison;
uniform float reference;
out vec4 pixel;
void main() {
    vec4 result=texture(image,coord)*tint;
    if(comparison!=7) {
        bool keep=(comparison==1&&result.a<reference) ||
            (comparison==2&&result.a==reference) || (comparison==3&&result.a<=reference) ||
            (comparison==4&&result.a>reference) || (comparison==5&&result.a!=reference) ||
            (comparison==6&&result.a>=reference);
        if(!keep) discard;
    }
    pixel=result;
}
)GLSL";

void require(bool ok,const char* msg) {
    if(!ok) throw std::runtime_error(msg);
}
GLuint compile(GLenum type,const char* code) {
    GLuint shader=glCreateShader(type);
    glShaderSource(shader,1,&code,nullptr);
    glCompileShader(shader);
    GLint valid=0;
    glGetShaderiv(shader,GL_COMPILE_STATUS,&valid);
    if(!valid) {
        char log[1024]{};
        glGetShaderInfoLog(shader,sizeof(log),nullptr,log);
        glDeleteShader(shader);
        throw std::runtime_error(std::string("WebGL shader: ")+log);
    }
    return shader;
}
GLenum factor(render::BlendFactor f,bool alpha=false) {
    using F=render::BlendFactor;
    switch(f) {
        case F::zero: return GL_ZERO;
        case F::one: return GL_ONE;
        case F::source_color: return alpha?GL_SRC_ALPHA:GL_SRC_COLOR;
        case F::destination_color: return alpha?GL_DST_ALPHA:GL_DST_COLOR;
        case F::source_alpha: return GL_SRC_ALPHA;
        case F::inverse_source_alpha: return GL_ONE_MINUS_SRC_ALPHA;
        default: throw std::runtime_error("Unresolved blend factor");
    }
}
unsigned sampler(const Draw& d) {
    return unsigned(d.linear) | (unsigned(d.wrap_u)<<1) | (unsigned(d.wrap_v)<<2);
}
bool same_blend(const Blend& a,const Blend& b) {
    return a.enabled==b.enabled && (!a.enabled ||
        (a.operation==b.operation && a.source==b.source && a.destination==b.destination));
}
bool same_raster(const Raster& a,const Raster& b) {
    return a.depth_test==b.depth_test && a.depth_write==b.depth_write && a.cull==b.cull &&
        a.depth_compare==b.depth_compare && a.alpha_test==b.alpha_test &&
        (!a.alpha_test || (a.alpha_compare==b.alpha_compare && a.alpha_reference==b.alpha_reference));
}
bool batchable(const Draw& a,const Draw& b) {
    return a.texture==b.texture && a.clip_space==b.clip_space && sampler(a)==sampler(b)
        && same_blend(a.blend,b.blend) && same_raster(a.raster,b.raster);
}
using Extent=std::pair<GLsizei,GLsizei>;
struct Texture {
    GLuint name=0, framebuffer=0;
    Extent extent{};
    bool initialized=false;
};
struct Depth { GLuint name=0; unsigned users=0; bool initialized=false; };
struct Batch { const Draw* draw; GLint first; GLsizei count; };
void toggle(GLenum capability,bool enabled) {
    if(enabled) glEnable(capability);
    else glDisable(capability);
}
}

struct Renderer::State {
    EMSCRIPTEN_WEBGL_CONTEXT_HANDLE context=0;
    GLuint program=0,vao=0,vbo=0,sprite_vao=0,indices=0,samplers[8]{};
    bool indexed=false;
    size_t index_capacity=0;
    GLint extent=-1,clip=-1,comparison=-1,reference=-1;
    TextureId next=1,white=0,screen=0;
    std::unordered_map<TextureId,Texture> textures;
    std::map<Extent,Depth> depths;
    std::vector<Vertex> vertices;
    std::vector<KinokoSpriteVertex> sprites;
    std::vector<Batch> batches;
    std::vector<size_t> ends;
    // Only this renderer changes these WebGL bindings. Keep values, never
    // pointers into the previous frame; uploads may still bind new textures.
    struct Bindings {
        bool valid=false,depth_write=true;
        int sampling=-1,clip_space=-1;
        Blend blend;
        Raster raster;
        Extent viewport{},logical{};
        std::array<float,4> clear_color{};
    } bound;
    ~State() {
        if(context>0) emscripten_webgl_destroy_context(context);
    }
    void initialize() {
        EmscriptenWebGLContextAttributes attrs;
        emscripten_webgl_init_context_attributes(&attrs);
        attrs.majorVersion=2;
        attrs.alpha=false;
        attrs.antialias=false;
        attrs.stencil=false;
        attrs.depth=false;
        attrs.preserveDrawingBuffer=false;
        attrs.enableExtensionsByDefault=false;
        context=emscripten_webgl_create_context("#screen",&attrs);
        require(context>0 && emscripten_webgl_make_context_current(context)==EMSCRIPTEN_RESULT_SUCCESS,
            "WebGL 2 is unavailable");
    }
    void pipeline() {
        bound={};
        program=glCreateProgram();
        const GLuint vs=compile(GL_VERTEX_SHADER,vertex_shader),fs=compile(GL_FRAGMENT_SHADER,fragment_shader);
        glAttachShader(program,vs);glAttachShader(program,fs);
        glLinkProgram(program);
        glDeleteShader(vs);glDeleteShader(fs);
        GLint linked=0;
        glGetProgramiv(program,GL_LINK_STATUS,&linked);
        require(linked,"WebGL program link failed");
        glUseProgram(program);
        extent=glGetUniformLocation(program,"extent");
        clip=glGetUniformLocation(program,"clip");
        comparison=glGetUniformLocation(program,"comparison");
        reference=glGetUniformLocation(program,"reference");
        glUniform1i(glGetUniformLocation(program,"image"),0);
        glGenVertexArrays(1,&vao);glBindVertexArray(vao);
        glGenBuffers(1,&vbo);glBindBuffer(GL_ARRAY_BUFFER,vbo);
        glVertexAttribPointer(0,4,GL_FLOAT,GL_FALSE,sizeof(Vertex),nullptr);
        glVertexAttribPointer(1,4,GL_FLOAT,GL_FALSE,sizeof(Vertex),reinterpret_cast<void*>(offsetof(Vertex,color)));
        glVertexAttribPointer(2,2,GL_FLOAT,GL_FALSE,sizeof(Vertex),reinterpret_cast<void*>(offsetof(Vertex,uv)));
        for(int i=0;i<3;++i) glEnableVertexAttribArray(i);
        // A sprite-only frame needs four vertices per quad. Both layouts
        // use the same stream buffer, vertex shader and triangle ordering.
        glGenVertexArrays(1,&sprite_vao);glBindVertexArray(sprite_vao);
        glGenBuffers(1,&indices);glBindBuffer(GL_ELEMENT_ARRAY_BUFFER,indices);
        using V=KinokoSpriteVertex;
        glVertexAttribPointer(0,4,GL_FLOAT,GL_FALSE,sizeof(V),nullptr);
        glVertexAttribPointer(1,4,GL_UNSIGNED_BYTE,GL_TRUE,sizeof(V),reinterpret_cast<void*>(offsetof(V,color)));
        glVertexAttribPointer(2,2,GL_FLOAT,GL_FALSE,sizeof(V),reinterpret_cast<void*>(offsetof(V,u)));
        for(int i=0;i<3;++i)glEnableVertexAttribArray(i);
        indexed=true;
        index_capacity=0;
        glGenSamplers(8,samplers);
        for(unsigned i=0;i<8;++i) {
            const auto name=samplers[i];
            glSamplerParameteri(name,GL_TEXTURE_MIN_FILTER,(i&1)?GL_LINEAR:GL_NEAREST);
            glSamplerParameteri(name,GL_TEXTURE_MAG_FILTER,(i&1)?GL_LINEAR:GL_NEAREST);
            glSamplerParameteri(name,GL_TEXTURE_WRAP_S,(i&2)?GL_REPEAT:GL_CLAMP_TO_EDGE);
            glSamplerParameteri(name,GL_TEXTURE_WRAP_T,(i&4)?GL_REPEAT:GL_CLAMP_TO_EDGE);
        }
        glFrontFace(GL_CW);
        glDisable(GL_DITHER);
        glClearDepthf(1.0f);
    }
    void prepare(const std::vector<Pass>& passes) {
        // Index 0xffff is the primitive restart marker in WebGL 2. Preserve
        // the general path for large frames, meshes and single triangles.
        constexpr size_t max_quads=0xffff/4;
        size_t count_quads=0;
        bool compact=true;
        for(const auto& p:passes) {
            count_quads+=p.draws.size();
            if(count_quads>max_quads || std::any_of(p.draws.begin(),p.draws.end(),
               [](const Draw& d){return !d.triangles.empty();})){compact=false;break;}
        }
        if(indexed!=compact) {
            indexed=compact;
            glBindVertexArray(indexed?sprite_vao:vao);
        }
        if(indexed && count_quads>index_capacity) {
            index_capacity=std::min(max_quads,std::max<size_t>(256,count_quads*2));
            std::vector<uint16_t> data;
            data.reserve(index_capacity*6);
            for(size_t i=0;i<index_capacity;i++)
                for(auto corner:{0,1,2,2,1,3})data.push_back(uint16_t(i*4+corner));
            glBufferData(GL_ELEMENT_ARRAY_BUFFER,data.size()*sizeof(uint16_t),data.data(),GL_STATIC_DRAW);
        }
        vertices.clear();sprites.clear();batches.clear();ends.clear();
        GLint first=0;
        for(const auto& p:passes) {
            const size_t start=batches.size();
            for(const auto& d:p.draws) {
                if(indexed) {
                    for(auto v:d.vertices) {
                        require(std::isfinite(v.x)&&std::isfinite(v.y)&&std::isfinite(v.z)&&
                            std::isfinite(v.rhw)&&v.rhw>0&&std::isfinite(v.u)&&std::isfinite(v.v),
                            "Invalid screen-space quad vertex");
                        // The source is little-endian BGRA. WebGL expands
                        // the original four channels to normalized RGBA.
                        const auto c=v.color;
                        v.color=(c&0xff00ff00u)|((c&255)<<16)|((c>>16)&255);
                        sprites.push_back(v);
                    }
                } else if(d.triangles.empty()) {
                    const auto q=expand_quad(d.vertices);
                    vertices.insert(vertices.end(),q.begin(),q.end());
                } else {
                    vertices.insert(vertices.end(),d.triangles.begin(),d.triangles.end());
                }
                const auto count=indexed?6:static_cast<GLsizei>(vertices.size())-first;
                // Only contiguous draws with identical GPU state may merge.
                if(start<batches.size() && batchable(*batches.back().draw,d)) batches.back().count+=count;
                else batches.push_back({&d,first,count});
                first+=count;
            }
            ends.push_back(batches.size());
        }
        if(!sprites.empty())
            glBufferData(GL_ARRAY_BUFFER,sprites.size()*sizeof(KinokoSpriteVertex),sprites.data(),GL_STREAM_DRAW);
        else if(!vertices.empty())
            glBufferData(GL_ARRAY_BUFFER,vertices.size()*sizeof(Vertex),vertices.data(),GL_STREAM_DRAW);
    }

    void depth_mask(bool value) {
        if(value!=bound.depth_write) {
            glDepthMask(value?GL_TRUE:GL_FALSE);
            bound.depth_write=value;
        }
    }
    void submit(const Batch& batch,const Draw* prev,TextureId target) {
        const auto& d=*batch.draw;
        if(!prev || prev->texture!=d.texture) {
            require(!d.texture || d.texture!=target,"Render target feedback");
            const auto& tex=textures.at(d.texture?d.texture:white);
            require(tex.initialized,"Uninitialized texture");
            glBindTexture(GL_TEXTURE_2D,tex.name);
        }
        const int sampling=int(sampler(d));
        if(bound.sampling!=sampling) {
            glBindSampler(0,samplers[sampling]);
            bound.sampling=sampling;
        }
        if(bound.clip_space!=int(d.clip_space)) {
            glUniform1i(clip,d.clip_space);
            bound.clip_space=int(d.clip_space);
        }
        if(!bound.valid || !same_blend(bound.blend,d.blend)) {
            bound.blend=d.blend;
            const auto& b=d.blend;
            toggle(GL_BLEND,b.enabled);
            if(b.enabled) {
                glBlendEquation(b.operation==render::BlendOperation::add ? GL_FUNC_ADD : GL_FUNC_REVERSE_SUBTRACT);
                glBlendFuncSeparate(factor(b.source),factor(b.destination),factor(b.source,true),factor(b.destination,true));
            }
        }
        if(!bound.valid || !same_raster(bound.raster,d.raster)) {
            bound.raster=d.raster;
            const auto& r=d.raster;
            toggle(GL_CULL_FACE,r.cull!=0);
            if(r.cull) glCullFace(r.cull==1 ? GL_BACK : GL_FRONT);
            toggle(GL_DEPTH_TEST,r.depth_test);
            if(r.depth_test) glDepthFunc(GL_NEVER+unsigned(r.depth_compare));
            glUniform1i(comparison,r.alpha_test?int(r.alpha_compare):7);
            if(r.alpha_test) glUniform1f(reference,float(r.alpha_reference)/255.0f);
        }
        // With depth testing off there are no depth writes. Leaving the
        // mask enabled avoids toggling it twice around every 2D clear.
        if(d.raster.depth_test)depth_mask(d.raster.depth_write);
        bound.valid=true;
        if(indexed)glDrawElements(GL_TRIANGLES,batch.count,GL_UNSIGNED_SHORT,
            reinterpret_cast<const void*>(size_t(batch.first)*sizeof(uint16_t)));
        else glDrawArrays(GL_TRIANGLES,batch.first,batch.count);
    }
};

Renderer::Renderer():state_(std::make_unique<State>()) {
    state_->initialize();
    restore_context();
}
bool Renderer::context_lost() const {
    return emscripten_is_webgl_context_lost(state_->context);
}
void Renderer::trim_scratch() {
    auto& s=*state_;
    decltype(s.vertices){}.swap(s.vertices);
    decltype(s.sprites){}.swap(s.sprites);
    decltype(s.batches){}.swap(s.batches);
    decltype(s.ends){}.swap(s.ends);
}
void Renderer::discard_context() {
    auto& s=*state_;
    // Delete names while the context is lost. WebGL ignores the underlying
    // deletes, but Emscripten must release its references to the JS objects.
    while(!s.textures.empty())destroy_texture(s.textures.begin()->first);
    if(s.vao)glDeleteVertexArrays(1,&s.vao);
    if(s.sprite_vao)glDeleteVertexArrays(1,&s.sprite_vao);
    if(s.indices)glDeleteBuffers(1,&s.indices);
    if(s.vbo)glDeleteBuffers(1,&s.vbo);
    if(s.program)glDeleteProgram(s.program);
    glDeleteSamplers(8,s.samplers);
    s.vao=s.sprite_vao=s.vbo=s.indices=s.program=0;
    std::fill_n(s.samplers,8,0u);
    s.white=s.screen=0;
    trim_scratch();
}
void Renderer::restore_context() {
    auto& s=*state_;
    require(!s.program && !context_lost() &&
        emscripten_webgl_make_context_current(s.context)==EMSCRIPTEN_RESULT_SUCCESS,
        "WebGL 2 context not ready");
    s.pipeline();
    constexpr uint32_t white=0xffffffffu;
    state_->white=create_texture(1,1,&white,sizeof(white),4);
    state_->screen=create_texture(640,480,nullptr,0,0,true);
}
Renderer::~Renderer()=default;
const char* Renderer::driver() const { return "WebGL 2"; }

TextureId Renderer::create_texture(uint32_t width,uint32_t height,const void* rgba,
        size_t bytes,size_t pitch,bool render_target) {
    auto& s=*state_;
    require(width && height && (render_target ||
        (rgba && pitch==size_t(width)*4 && bytes>=height*pitch)),"Invalid texture");
    const TextureId id=s.next++;
    auto& t=s.textures[id];
    t.extent={width,height};
    glGenTextures(1,&t.name);
    glBindTexture(GL_TEXTURE_2D,t.name);
    glTexStorage2D(GL_TEXTURE_2D,1,GL_RGBA8,width,height);
    if(rgba) {
        glTexSubImage2D(GL_TEXTURE_2D,0,0,0,width,height,GL_RGBA,GL_UNSIGNED_BYTE,rgba);
        t.initialized=true;
    }
    if(render_target) {
        glGenFramebuffers(1,&t.framebuffer);
        glBindFramebuffer(GL_FRAMEBUFFER,t.framebuffer);
        glFramebufferTexture2D(GL_FRAMEBUFFER,GL_COLOR_ATTACHMENT0,GL_TEXTURE_2D,t.name,0);
        auto& depth=s.depths[t.extent];
        if(!depth.users++) {
            glGenRenderbuffers(1,&depth.name);
            glBindRenderbuffer(GL_RENDERBUFFER,depth.name);
            glRenderbufferStorage(GL_RENDERBUFFER,GL_DEPTH24_STENCIL8,width,height);
        }
        glFramebufferRenderbuffer(GL_FRAMEBUFFER,GL_DEPTH_STENCIL_ATTACHMENT,GL_RENDERBUFFER,depth.name);
        require(glCheckFramebufferStatus(GL_FRAMEBUFFER)==GL_FRAMEBUFFER_COMPLETE,"Incomplete framebuffer");
        glBindFramebuffer(GL_FRAMEBUFFER,0);
    }
    return id;
}
void Renderer::destroy_texture(TextureId id) {
    auto& s=*state_;
    auto item=s.textures.find(id);
    if(item==s.textures.end()) return;
    const auto& t=item->second;
    if(t.framebuffer) {
        glDeleteFramebuffers(1,&t.framebuffer);
        auto depth=s.depths.find(t.extent);
        if(!--depth->second.users) {
            glDeleteRenderbuffers(1,&depth->second.name);
            s.depths.erase(depth);
        }
    }
    glDeleteTextures(1,&t.name);
    s.textures.erase(item);
}
bool Renderer::present(const std::vector<Pass>& passes,uint64_t) {
    auto& s=*state_;
    s.prepare(passes);
    size_t index=0,pass_index=0;
    bool visible=false;
    for(const auto& pass:passes) {
        auto& target=s.textures.at(pass.target?pass.target:s.screen);
        visible|=!pass.target;
        const auto [w,h]=target.extent;
        auto& depth=s.depths.at(target.extent);
        glBindFramebuffer(GL_FRAMEBUFFER,target.framebuffer);
        if(s.bound.viewport!=target.extent) {
            glViewport(0,0,w,h);
            s.bound.viewport=target.extent;
        }
        GLbitfield clear=0;
        if(pass.clear || !target.initialized) {
            const auto& c=pass.clear_color;
            if(s.bound.clear_color!=c) {
                glClearColor(c[0],c[1],c[2],c[3]);
                s.bound.clear_color=c;
            }
            clear|=GL_COLOR_BUFFER_BIT;
        }
        if(pass.clear_depth || !depth.initialized) {
            s.depth_mask(true);
            clear|=GL_DEPTH_BUFFER_BIT;
        }
        if(pass.clear_stencil || !depth.initialized) clear|=GL_STENCIL_BUFFER_BIT;
        if(clear) glClear(clear);
        depth.initialized=true;
        const Extent logical{pass.logical_width?GLsizei(pass.logical_width):w,
                             pass.logical_height?GLsizei(pass.logical_height):h};
        if(s.bound.logical!=logical) {
            glUniform2f(s.extent,logical.first,logical.second);
            s.bound.logical=logical;
        }
        const Draw* prev=nullptr;
        const auto end=s.ends[pass_index++];
        for(;index<end;++index) {
            s.submit(s.batches[index],prev,pass.target);
            prev=s.batches[index].draw;
        }
        target.initialized=true;
    }
    if(visible) {
        glBindFramebuffer(GL_READ_FRAMEBUFFER,s.textures.at(s.screen).framebuffer);
        glBindFramebuffer(GL_DRAW_FRAMEBUFFER,0);
        glBlitFramebuffer(0,0,640,480,0,480,640,0,GL_COLOR_BUFFER_BIT,GL_NEAREST);
    }
#ifdef K6_DEBUG
    if(auto error=glGetError();error!=GL_NO_ERROR)
        throw std::runtime_error("WebGL error "+std::to_string(error));
#endif
    return visible;
}
} // namespace kinoko::gpu
