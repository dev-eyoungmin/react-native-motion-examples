// Installs react-native-webgpu's C++ core (Dawn) into NitroUI's Hermes runtime.
#pragma once

#include <WebGPU/HybridWebGPUSpec.hpp>

namespace margelo::nitro::app::webgpu {

class HybridWebGPU : public HybridWebGPUSpec {
public:
  // The spec's class plus a raw JSI `install()`, which needs the jsi::Runtime itself.
  struct Class {
    using Base = HybridWebGPUSpec::Class;
    static constexpr const char* name = "WebGPUInstaller";
    static const std::shared_ptr<const HybridClass>& get();
  };

  HybridWebGPU() = default;

  bool getInstalled() override;
  jsi::Value install(jsi::Runtime& runtime, const jsi::Value& thisValue, const jsi::Value* args, size_t count);
  // attachLayer(contextId, layerHandle, width, height): iOS, a canvas view's CAMetalLayer
  jsi::Value attachLayer(jsi::Runtime& runtime, const jsi::Value& thisValue, const jsi::Value* args, size_t count);
  // setTouchHandler((contextId, phase, x, y) => void): raw canvas touches, see HybridNativeGPUCanvas.kt
  jsi::Value setTouchHandler(jsi::Runtime& runtime, const jsi::Value& thisValue, const jsi::Value* args, size_t count);

protected:
  const std::shared_ptr<const HybridClass>& getHybridClass() override {
    return Class::get();
  }
};

} // namespace margelo::nitro::app::webgpu
