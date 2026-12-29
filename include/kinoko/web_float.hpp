#pragma once
// The original game thread sets _RC_UP. Wasm has no dynamic FP rounding
// mode. Only the script VM and game-side scalar math use these helpers.
// Audio, graphics driver code and the static cosine table remain untouched.
#include <cmath>
#include <cstdint>
#include <cstring>
#include <limits>
#include <utility>
namespace kinoko::webfp {
static_assert(sizeof(float)==4 && std::numeric_limits<float>::is_iec559);
static_assert(std::numeric_limits<double>::digits>=53);

// Called only if the exact value is greater than x, never for NaN/+inf.
inline float next(float x) noexcept {
    if(x==0.0f)return std::numeric_limits<float>::denorm_min();
    std::uint32_t bits;
    std::memcpy(&bits,&x,4);
    bits+=(bits>>31) ? -1u : 1u;
    std::memcpy(&x,&bits,4);
    return x;
}
inline float narrow(double x) noexcept {
    const float y=static_cast<float>(x);
    return static_cast<double>(y)<x ? next(y) : y;
}
inline float add(float a,float b) noexcept {
    // FastTwoSum retains even a tiny positive increment to a large value
    // when the exponents are too far apart for an exact binary64 sum.
    if(std::fabs(a)<std::fabs(b))std::swap(a,b);
    const float rounded=a+b;
    const float residual=b-(rounded-a);
    return residual>0 ? next(rounded) : rounded;
}
inline float sub(float a,float b) noexcept {return add(a,-b);}
inline float mul(float a,float b) noexcept {return narrow(double(a)*b);}
inline float div(float a,float b) noexcept {return narrow(double(a)/b);}
} // namespace kinoko::webfp
