import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/Haptics'

/** Taps the user feels. NitroUI has no haptics module yet; this is the small part the examples use. */
@iOS({ language: 'swift', implementation: { className: 'HybridHaptics' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridHaptics' } })
export declare class Haptics extends HybridObject {
  public constructor()
  /** 0 light, 1 medium, 2 heavy, 3 rigid, 4 soft */
  impact(style: number): void
  /** 0 success, 1 warning, 2 error */
  notify(kind: number): void
  selection(): void
}
