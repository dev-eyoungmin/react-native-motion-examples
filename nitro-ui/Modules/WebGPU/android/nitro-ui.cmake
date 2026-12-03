# react-native-webgpu's C++ core (third_party/rnwgpu, MIT) on Dawn (third_party/dawn), for the WebGPU module.
set(WEBGPU_RNWGPU "${CMAKE_CURRENT_LIST_DIR}/../third_party/rnwgpu/cpp")
set(WEBGPU_DAWN "${CMAKE_CURRENT_LIST_DIR}/../third_party/dawn")

target_sources(WebGPU PRIVATE
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPU.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUAdapter.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUSupportedLimits.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUShaderModule.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUDeviceLostInfo.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUDevice.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUBuffer.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUQueue.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUCommandEncoder.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUQuerySet.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUTexture.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUSharedFence.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUSharedTextureMemory.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUExternalTexture.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUNativeBufferWrapper.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/NativeFrameImport.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPURenderBundleEncoder.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPURenderPassEncoder.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPURenderPipeline.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUBindGroup.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUComputePassEncoder.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUComputePipeline.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/api/GPUCanvasContext.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/RNWebGPUManager.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/WebGPURuntime.cpp"
  "${WEBGPU_RNWGPU}/jsi/Promise.cpp"
  "${WEBGPU_RNWGPU}/jsi/JSICache.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/async/RuntimeContext.cpp"
  "${WEBGPU_RNWGPU}/rnwgpu/async/AsyncTaskHandle.cpp"
)

target_include_directories(WebGPU PRIVATE
  "${WEBGPU_RNWGPU}"
  "${WEBGPU_RNWGPU}/rnwgpu"
  "${WEBGPU_RNWGPU}/rnwgpu/api"
  "${WEBGPU_RNWGPU}/rnwgpu/api/descriptors"
  "${WEBGPU_RNWGPU}/jsi"
  "${WEBGPU_DAWN}/include"
  "${CMAKE_CURRENT_LIST_DIR}/../third_party/react"
)
target_compile_definitions(WebGPU PRIVATE RNF_ENABLE_LOGS=0)

if(NOT TARGET webgpu_dawn)
  add_library(webgpu_dawn SHARED IMPORTED)
  set_property(TARGET webgpu_dawn PROPERTY IMPORTED_LOCATION "${WEBGPU_DAWN}/android/${ANDROID_ABI}/libwebgpu_dawn.so")
endif()
target_link_libraries(WebGPU webgpu_dawn log android jnigraphics sync)
