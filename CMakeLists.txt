cmake_minimum_required(VERSION 3.24)
project(kinoko_bilitoy LANGUAGES C CXX)
if(NOT EMSCRIPTEN)
    message(FATAL_ERROR "Use emcmake cmake -S . -B build-runs/web")
endif()
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(K6_CHANNEL "web" CACHE STRING "Runtime folder under runtime-builds")
set(K6_LABELS "${CMAKE_SOURCE_DIR}/assets/menus-zh.bin")
set(K6_HELP "${CMAKE_SOURCE_DIR}/assets/help-zh.bin")
set(K6_PACK "${CMAKE_SOURCE_DIR}/assets/6kinoko.bin" CACHE FILEPATH "Packed ABC resource archive")
set(K6_FONT "${CMAKE_SOURCE_DIR}/assets/fonts/NotoSansCJKjp-Regular.otf")
set(CMAKE_RUNTIME_OUTPUT_DIRECTORY "${CMAKE_SOURCE_DIR}/runtime-builds/${K6_CHANNEL}")
set(KINOKO_SQUIRREL2_ROOT "${CMAKE_SOURCE_DIR}/third_party/squirrel-2.2.2")
option(K6_DEBUG "Include function names and Emscripten diagnostics" OFF)
add_compile_options("$<$<COMPILE_LANGUAGE:CXX>:-include${CMAKE_SOURCE_DIR}/include/kinoko/compiler_compat.h>"
    "-ffile-prefix-map=${CMAKE_SOURCE_DIR}=." -ffp-contract=off -fno-strict-aliasing -ffunction-sections -fdata-sections -fwasm-exceptions)
add_compile_definitions(RETDEC_DISABLE_TRACE RETDEC_DISABLE_RENDER_CAPTURE NOMINMAX _CRT_SECURE_NO_WARNINGS)
include(cmake/Xiph.cmake)
include(cmake/Bindings.cmake)
include(cmake/Engine.cmake)
set(z third_party/zlib-1.2.3)
add_library(kinoko_zlib STATIC
    ${z}/adler32.c ${z}/crc32.c ${z}/compress.c ${z}/deflate.c ${z}/trees.c
    ${z}/inflate.c ${z}/inftrees.c ${z}/inffast.c ${z}/zutil.c)
target_include_directories(kinoko_zlib PUBLIC ${z})
add_executable(kinoko
    ${K6_ENGINE}
    src/reconstructed/boost_control.cpp src/reconstructed/boost_hash.cpp
    pack/packed_file_service.cpp pack/lzma/LzmaDec.c
    src/web/host.cpp src/web/renderer.cpp src/web/audio.cpp src/web/menu_labels.cpp)
target_include_directories(kinoko PRIVATE include src/platform/resources third_party/stb
    third_party/SDL3-3.4.16/include third_party/boost-1.44.0
    "${KINOKO_SQUIRREL2_ROOT}/include" "${KINOKO_SQUIRREL2_ROOT}/squirrel")
target_link_libraries(kinoko PRIVATE kinoko_zlib kinoko_vorbis_decoder kinoko_upstream_bindings)
target_link_options(kinoko PRIVATE --no-entry -fwasm-exceptions -sALLOW_MEMORY_GROWTH=1
    -sINITIAL_MEMORY=50331648 -sSTACK_SIZE=4194304 -sENVIRONMENT=web -sMODULARIZE=1
    -sEXPORT_NAME=Kinoko -sMIN_WEBGL_VERSION=2 -sMAX_WEBGL_VERSION=2 -sEMULATE_FUNCTION_POINTER_CASTS=1
    "-sEXPORTED_RUNTIME_METHODS=FS,UTF8ToString,HEAPU8,HEAPF32" -sEXIT_RUNTIME=0
    "SHELL:--preload-file \"${K6_LABELS}@/menus-zh.bin\""
    "SHELL:--preload-file \"${K6_HELP}@/help-zh.bin\""
    "SHELL:--preload-file \"${K6_PACK}@/6kinoko.bin\""
    "SHELL:--preload-file \"${K6_FONT}@/fonts/NotoSansCJKjp-Regular.otf\"")
set_property(TARGET kinoko APPEND PROPERTY LINK_DEPENDS "${K6_PACK}" "${K6_LABELS}" "${K6_HELP}" "${K6_FONT}")
if(K6_DEBUG)
    target_sources(kinoko PRIVATE tools/dev-sampling.cpp)
    target_compile_definitions(kinoko PRIVATE K6_DEBUG)
    target_link_options(kinoko PRIVATE -g2 -sSTACK_OVERFLOW_CHECK=2)
endif()
add_custom_target(site ALL
    COMMAND ${CMAKE_COMMAND} -E copy_directory "${CMAKE_SOURCE_DIR}/web" "${CMAKE_RUNTIME_OUTPUT_DIRECTORY}"
    DEPENDS kinoko)
