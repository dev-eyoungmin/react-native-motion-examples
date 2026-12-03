import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/Device'

/**
 * What the examples read from the device that NitroUI does not offer yet: whether the app is in front, and the
 * accelerometer. Both are read (polled), not listened to: Nitro callbacks from an app module do not compile on Android
 * yet (see the module README).
 */
@iOS({ language: 'swift', implementation: { className: 'HybridDevice' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridDevice' } })
export declare class Device extends HybridObject {
  public constructor()
  /** false while the app is in the background */
  readonly active: boolean
  /** start sampling the accelerometer every `everyMs` */
  startAccelerometer(everyMs: number): boolean
  stopAccelerometer(): void
  /** gravity across the phone in g, iOS's way round on both platforms (upright: y = -1) */
  readonly ax: number
  readonly ay: number
  readonly az: number
  /** the screen in points */
  readonly screenWidth: number
  readonly screenHeight: number
  /** device pixels a point */
  readonly pixelRatio: number
}
