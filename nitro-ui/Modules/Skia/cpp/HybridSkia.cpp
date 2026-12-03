#include "HybridSkia.hpp"

#include <NitroModules/Dispatcher.hpp>
#include <ReactCommon/CallInvoker.h>

#include <memory>

#include "RNDawnContext.h"
#include "RNSkManager.h"
#include "RNSkPlatformContext.h"

#include "include/core/SkStream.h"

#ifdef __APPLE__
#include "include/ports/SkFontMgr_mac_ct.h"
#endif

#ifdef __ANDROID__
#include <android/log.h>
#include "include/ports/SkFontMgr_android.h"
#include "include/ports/SkFontScanner_FreeType.h"
#endif

namespace {

using facebook::react::CallFunc;

// As in the WebGPU module: React Native's CallInvoker, on NitroUI's dispatcher (the JS thread is the UI thread).
class DispatcherCallInvoker final : public facebook::react::CallInvoker {
public:
  DispatcherCallInvoker(facebook::jsi::Runtime* runtime, std::shared_ptr<margelo::nitro::Dispatcher> dispatcher)
      : _runtime(runtime), _dispatcher(std::move(dispatcher)) {}

  using CallInvoker::invokeAsync;
  using CallInvoker::invokeSync;

  void invokeAsync(CallFunc&& func) noexcept override {
    auto runtime = _runtime;
    _dispatcher->runAsync([runtime, func = std::move(func)]() { func(*runtime); });
  }

  void invokeSync(CallFunc&& func) override {
    if (_dispatcher->isOnDispatcher()) {
      func(*_runtime);
      return;
    }
    auto runtime = _runtime;
    _dispatcher->runSync([runtime, &func]() { func(*runtime); });
  }

private:
  facebook::jsi::Runtime* _runtime;
  std::shared_ptr<margelo::nitro::Dispatcher> _dispatcher;
};

// What react-native-skia's platform contexts do, without React Native: offscreen surfaces on Graphite, the system's
// fonts, files read from a path. The JS thread and the main thread are the same thread in NitroUI.
class NitroSkPlatformContext final : public RNSkia::RNSkPlatformContext {
public:
  NitroSkPlatformContext(std::shared_ptr<facebook::react::CallInvoker> invoker,
                         std::shared_ptr<margelo::nitro::Dispatcher> dispatcher, float density)
      : RNSkPlatformContext(std::move(invoker), density), _dispatcher(std::move(dispatcher)) {}

  void performStreamOperation(const std::string& sourceUri,
                              const std::function<void(std::unique_ptr<SkStreamAsset>)>& op) override {
    std::string path = sourceUri.rfind("file://", 0) == 0 ? sourceUri.substr(7) : sourceUri;
    op(SkStream::MakeFromFile(path.c_str()));
  }

  void raiseError(const std::exception& err) override {
#ifdef __ANDROID__
    __android_log_print(ANDROID_LOG_ERROR, "Skia", "%s", err.what());
#endif
  }

  sk_sp<SkSurface> makeOffscreenSurface(int width, int height, bool useP3ColorSpace = false) override {
    return RNSkia::DawnContext::getInstance().MakeOffscreen(width, height, useP3ColorSpace);
  }

  sk_sp<SkFontMgr> createFontMgr() override {
#ifdef __ANDROID__
    return SkFontMgr_New_Android(nullptr, SkFontScanner_Make_FreeType());
#else
    return SkFontMgr_New_CoreText(nullptr);
#endif
  }

  void runOnMainThread(std::function<void()> task) override { _dispatcher->runAsync(std::move(task)); }

private:
  std::shared_ptr<margelo::nitro::Dispatcher> _dispatcher;
};

std::shared_ptr<RNSkia::RNSkManager> gManager;

} // namespace

namespace margelo::nitro::app::skia {

const std::shared_ptr<const HybridClass>& HybridSkia::Class::get() {
  static const auto hybridClass = HybridClass::create<Class>([](HybridClass& clazz) {
    clazz.registerRawHybridMethod("install", 1, &HybridSkia::install);
  });
  return hybridClass;
}

bool HybridSkia::getInstalled() {
  return gManager != nullptr;
}

// install(pixelDensity)
jsi::Value HybridSkia::install(jsi::Runtime& runtime, const jsi::Value&, const jsi::Value* args, size_t count) {
  if (gManager == nullptr) {
    float density = count > 0 && args[0].isNumber() ? static_cast<float>(args[0].asNumber()) : 1.0f;
    auto dispatcher = Dispatcher::getRuntimeGlobalDispatcher(runtime);
    auto invoker = std::make_shared<DispatcherCallInvoker>(&runtime, dispatcher);
    auto context = std::make_shared<NitroSkPlatformContext>(invoker, dispatcher, density);
    gManager = std::make_shared<RNSkia::RNSkManager>(&runtime, invoker, context);
  }
  return jsi::Value(true);
}

} // namespace margelo::nitro::app::skia
