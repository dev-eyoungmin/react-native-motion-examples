#include "HybridWebGPU.hpp"

#include <NitroModules/Dispatcher.hpp>
#include <ReactCommon/CallInvoker.h>

#include <memory>
#include <stdexcept>

#include "PlatformContext.h"
#include "RNWebGPUManager.h"
#include "SurfaceRegistry.h"
#include "WebGPURuntime.h"

#ifdef __APPLE__
#include <CoreFoundation/CoreFoundation.h>
#include <dispatch/dispatch.h>
#endif

#ifdef __ANDROID__
#include <android/native_window_jni.h>
#include <jni.h>
#endif

namespace {

using facebook::react::CallFunc;

// react-native-webgpu hands work back to the JS thread through React Native's CallInvoker. In NitroUI the JS thread
// is the UI thread, and the runtime's Nitro dispatcher is the way onto it.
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

// Images, video and view snapshots are not wired up in NitroUI yet; the motion examples do not use them.
class NitroPlatformContext final : public rnwgpu::PlatformContext {
  [[noreturn]] static void unsupported(const char* what) {
    throw std::runtime_error(std::string("[WebGPU] ") + what + " is not available in NitroUI");
  }

public:
  void snapshotView(const rnwgpu::ViewSnapshotRequest&, std::function<void(rnwgpu::ImageData)>,
                    std::function<void(rnwgpu::VideoFrameHandle)>, std::function<void(std::string)> onError) override {
    onError("snapshotView is not available in NitroUI");
  }
  rnwgpu::ImageData createImageBitmap(std::string, double, double) override { unsupported("createImageBitmap"); }
  void createImageBitmapAsync(std::string, double, double, std::function<void(rnwgpu::ImageData)>,
                              std::function<void(std::string)> onError) override {
    onError("createImageBitmap is not available in NitroUI");
  }
  rnwgpu::ImageData createImageBitmapFromData(std::span<const uint8_t>) override { unsupported("createImageBitmap"); }
  void createImageBitmapFromDataAsync(std::span<const uint8_t>, std::function<void(rnwgpu::ImageData)>,
                                      std::function<void(std::string)> onError) override {
    onError("createImageBitmap is not available in NitroUI");
  }
  rnwgpu::VideoFrameHandle loadVideoFrame(const std::string&) override { unsupported("video"); }
  rnwgpu::VideoFrameHandle createTestVideoFrame(uint32_t, uint32_t, rnwgpu::VideoPixelFormat) override {
    unsupported("video");
  }
  std::unique_ptr<rnwgpu::IVideoPlayer> createVideoPlayer(const std::string&, rnwgpu::VideoPixelFormat) override {
    unsupported("video");
  }
  rnwgpu::VideoFrameHandle wrapNativeBuffer(void*) override { unsupported("native buffers"); }
  std::string writeTestVideoFile() override { unsupported("video"); }
};

std::shared_ptr<rnwgpu::RNWebGPUManager> gManager;

// The JS function canvas touches go to. Nitro callbacks cannot carry them on Android yet: its Callback is a sealed
// Kotlin interface, which the callback class Nitrogen generates in an app module's package may not implement.
struct TouchHandler {
  facebook::jsi::Runtime* runtime = nullptr;
  std::shared_ptr<facebook::jsi::Function> function;
  std::shared_ptr<margelo::nitro::Dispatcher> dispatcher;
};
TouchHandler gTouch;

} // namespace

namespace margelo::nitro::app::webgpu {

const std::shared_ptr<const HybridClass>& HybridWebGPU::Class::get() {
  static const auto hybridClass = HybridClass::create<Class>([](HybridClass& clazz) {
    clazz.registerRawHybridMethod("install", 0, &HybridWebGPU::install);
    clazz.registerRawHybridMethod("setTouchHandler", 1, &HybridWebGPU::setTouchHandler);
    clazz.registerRawHybridMethod("attachLayer", 4, &HybridWebGPU::attachLayer);
  });
  return hybridClass;
}

bool HybridWebGPU::getInstalled() {
  return gManager != nullptr;
}

jsi::Value HybridWebGPU::install(jsi::Runtime& runtime, const jsi::Value&, const jsi::Value*, size_t) {
  if (gManager == nullptr) {
    auto dispatcher = Dispatcher::getRuntimeGlobalDispatcher(runtime);
    auto invoker = std::make_shared<DispatcherCallInvoker>(&runtime, dispatcher);
    gManager = std::make_shared<rnwgpu::RNWebGPUManager>(&runtime, invoker, std::make_shared<NitroPlatformContext>());
  }
  return jsi::Value(true);
}

// As react-native-webgpu's MetalView configure: the layer is retained for the surface and released on the main thread.
jsi::Value HybridWebGPU::attachLayer(jsi::Runtime& runtime, const jsi::Value&, const jsi::Value* args, size_t count) {
#ifdef __APPLE__
  if (gManager == nullptr || count < 4) {
    return jsi::Value(false);
  }
  auto contextId = static_cast<int>(args[0].asNumber());
  auto layer = reinterpret_cast<void*>(static_cast<uintptr_t>(args[1].asNumber()));
  auto width = static_cast<int>(args[2].asNumber()), height = static_cast<int>(args[3].asNumber());
  if (layer == nullptr) {
    return jsi::Value(false);
  }
  void* retained = (void*)CFRetain(layer);
  auto& registry = rnwgpu::SurfaceRegistry::getInstance();
  auto& gpuRuntime = rnwgpu::WebGPURuntime::shared();
  auto surface = gpuRuntime.makeSurface(retained);
  auto info = registry.attachSurface(contextId, gpuRuntime.instance(), width, height, retained, surface, [](void* l) {
    dispatch_async(dispatch_get_main_queue(), ^{ CFRelease(l); });
  });
  gManager->flushPendingSurfaceTransition(info);
  return jsi::Value(true);
#else
  return jsi::Value(false);
#endif
}

jsi::Value HybridWebGPU::setTouchHandler(jsi::Runtime& runtime, const jsi::Value&, const jsi::Value* args, size_t count) {
  if (count < 1 || !args[0].isObject() || !args[0].asObject(runtime).isFunction(runtime)) {
    gTouch = {};
    return jsi::Value::undefined();
  }
  gTouch.runtime = &runtime;
  gTouch.function = std::make_shared<jsi::Function>(args[0].asObject(runtime).asFunction(runtime));
  gTouch.dispatcher = Dispatcher::getRuntimeGlobalDispatcher(runtime);
  return jsi::Value::undefined();
}

} // namespace margelo::nitro::app::webgpu

#ifdef __ANDROID__
extern "C" JNIEXPORT void JNICALL Java_com_margelo_nitro_app_webgpu_GPUSurfaces_onTouch(
    JNIEnv*, jclass, jint contextId, jint phase, jfloat x, jfloat y) {
  auto touch = gTouch;
  if (touch.function == nullptr) {
    return;
  }
  touch.dispatcher->runAsync([touch, contextId, phase, x, y]() {
    auto& rt = *touch.runtime;
    touch.function->call(rt, jsi::Value(contextId), jsi::Value(phase), jsi::Value(static_cast<double>(x)),
                         jsi::Value(static_cast<double>(y)));
  });
}
#endif

#ifdef __ANDROID__
// The canvas view's surface (HybridNativeGPUCanvas.kt, through GPUSurfaces.kt). Sizes are in dp, as in
// react-native-webgpu's WebGPUView.java, whose native half (cpp-adapter.cpp) these follow.
extern "C" JNIEXPORT void JNICALL Java_com_margelo_nitro_app_webgpu_GPUSurfaces_onSurfaceCreate(
    JNIEnv* env, jclass, jobject jSurface, jint contextId, jfloat width, jfloat height) {
  if (gManager == nullptr) {
    return;
  }
  auto window = ANativeWindow_fromSurface(env, jSurface);
  if (window == nullptr) {
    return;
  }
  auto& registry = rnwgpu::SurfaceRegistry::getInstance();
  auto& runtime = rnwgpu::WebGPURuntime::shared();
  auto surface = runtime.makeSurface(window);
  auto info = registry.attachSurface(contextId, runtime.instance(), static_cast<int>(width), static_cast<int>(height),
                                     window, surface, [](void* native) {
                                       ANativeWindow_release(static_cast<ANativeWindow*>(native));
                                     });
  gManager->flushPendingSurfaceTransition(info);
}

extern "C" JNIEXPORT void JNICALL Java_com_margelo_nitro_app_webgpu_GPUSurfaces_onSurfaceChanged(
    JNIEnv*, jclass, jint contextId, jfloat width, jfloat height) {
  if (auto info = rnwgpu::SurfaceRegistry::getInstance().getSurfaceInfo(contextId)) {
    info->resize(static_cast<int>(width), static_cast<int>(height));
  }
}

extern "C" JNIEXPORT void JNICALL Java_com_margelo_nitro_app_webgpu_GPUSurfaces_onSurfaceLost(JNIEnv*, jclass,
                                                                                             jint contextId) {
  if (auto info = rnwgpu::SurfaceRegistry::getInstance().getSurfaceInfo(contextId)) {
    info->switchToOffscreen();
  }
}
#endif
