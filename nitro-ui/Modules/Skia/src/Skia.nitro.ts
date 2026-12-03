import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/Skia'

/**
 * Installs Skia into the app's JavaScript runtime (the `SkiaApi` global), from react-native-skia's C++ core on
 * Graphite and Dawn. Its `install()` is a raw JSI method added in C++ (HybridSkia.cpp).
 */
@iOS({ language: 'c++', implementation: { className: 'HybridSkia', include: '"HybridSkia.hpp"' } })
@Android({ language: 'c++', implementation: { className: 'HybridSkia', include: '"HybridSkia.hpp"' } })
export declare class Skia extends HybridObject {
  public constructor()
  readonly installed: boolean
}
