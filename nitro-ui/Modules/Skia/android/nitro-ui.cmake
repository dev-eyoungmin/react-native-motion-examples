# react-native-skia's C++ core (third_party/rnskia, MIT) on the Graphite Skia binaries (third_party/skia) and Dawn,
# the same Dawn library the WebGPU module links.
set(SKIA_RNSKIA "${CMAKE_CURRENT_LIST_DIR}/../third_party/rnskia/cpp")
set(SKIA_LIBS "${CMAKE_CURRENT_LIST_DIR}/../third_party/skia/android/${ANDROID_ABI}")

target_sources(Skia PRIVATE
  "${SKIA_RNSKIA}/jsi/JSICache.cpp"
  "${SKIA_RNSKIA}/jsi/JsiPromises.cpp"
  "${SKIA_RNSKIA}/jsi/Promise.cpp"
  "${SKIA_RNSKIA}/rnskia/RNSkManager.cpp"
  "${SKIA_RNSKIA}/rnskia/RNSkGraphiteProducer.cpp"
  "${SKIA_RNSKIA}/rnskia/RNSkWindowSurface.cpp"
  "${SKIA_RNSKIA}/rnskia/RNDawnInterop.cpp"
  "${SKIA_RNSKIA}/api/third_party/CSSColorParser.cpp"
  "${SKIA_RNSKIA}/api/third_party/base64.cpp"
  "${SKIA_RNSKIA}/api/third_party/SkottieUtils.cpp"
)

target_include_directories(Skia PRIVATE
  "${SKIA_RNSKIA}/skia"
  "${SKIA_RNSKIA}/dawn/include"
  "${SKIA_RNSKIA}/api"
  "${SKIA_RNSKIA}/jsi"
  "${SKIA_RNSKIA}/rnskia"
  "${SKIA_RNSKIA}/rnskia/values"
  "${SKIA_RNSKIA}/utils"
  "${SKIA_RNSKIA}"
  "${CMAKE_CURRENT_LIST_DIR}/../third_party/react"
)
target_compile_definitions(Skia PRIVATE SK_GRAPHITE SK_RELEASE SK_BUILD_FOR_ANDROID SK_DISABLE_LEGACY_SHAPER_FACTORY
  SK_IMAGE_READ_PIXELS_DISABLE_LEGACY_API ON_ANDROID)

foreach(lib svg skshaper skparagraph skunicode_core skunicode_icu skottie sksg jsonreader skia)
  add_library(skia_${lib} STATIC IMPORTED)
  set_property(TARGET skia_${lib} PROPERTY IMPORTED_LOCATION "${SKIA_LIBS}/lib${lib}.a")
endforeach()

if(NOT TARGET webgpu_dawn)
  add_library(webgpu_dawn SHARED IMPORTED)
  set_property(TARGET webgpu_dawn PROPERTY IMPORTED_LOCATION
    "${CMAKE_CURRENT_LIST_DIR}/../../WebGPU/third_party/dawn/android/${ANDROID_ABI}/libwebgpu_dawn.so")
endif()

target_link_libraries(Skia skia_svg skia_skshaper skia_skparagraph skia_skunicode_core skia_skunicode_icu skia_skottie
  skia_sksg skia_jsonreader skia_skia webgpu_dawn log android)
