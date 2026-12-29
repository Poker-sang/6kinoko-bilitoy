#pragma once
#include <cstdint>
#include <string_view>

namespace kinoko::web::menu {
struct Sheet;
const Sheet* find(std::string_view path, uint32_t width, uint32_t height);
uint8_t edition();
void draw(const Sheet& sheet, uint8_t* pixels);
}
