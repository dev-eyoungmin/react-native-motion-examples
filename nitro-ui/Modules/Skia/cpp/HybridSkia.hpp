// Installs react-native-skia's C++ core (Graphite on Dawn) into NitroUI's Hermes runtime.
#pragma once

#include <Skia/HybridSkiaSpec.hpp>

namespace margelo::nitro::app::skia {

class HybridSkia : public HybridSkiaSpec {
public:
  struct Class {
    using Base = HybridSkiaSpec::Class;
    static constexpr const char* name = "SkiaInstaller";
    static const std::shared_ptr<const HybridClass>& get();
  };

  HybridSkia() = default;

  bool getInstalled() override;
  jsi::Value install(jsi::Runtime& runtime, const jsi::Value& thisValue, const jsi::Value* args, size_t count);

protected:
  const std::shared_ptr<const HybridClass>& getHybridClass() override {
    return Class::get();
  }
};

} // namespace margelo::nitro::app::skia
