import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/WebGPU'

/**
 * Installs WebGPU into the app's JavaScript runtime: the `RNWebGPU` global, `navigator.gpu` and the `GPU*` flag
 * objects, from react-native-webgpu's C++ core on Dawn. Its `install()` is a raw JSI method added in C++
 * (HybridWebGPU.cpp), because it needs the runtime itself.
 */
@iOS({ language: 'c++', implementation: { className: 'HybridWebGPU', include: '"HybridWebGPU.hpp"' } })
@Android({ language: 'c++', implementation: { className: 'HybridWebGPU', include: '"HybridWebGPU.hpp"' } })
export declare class WebGPU extends HybridObject {
  public constructor()
  readonly installed: boolean
}
