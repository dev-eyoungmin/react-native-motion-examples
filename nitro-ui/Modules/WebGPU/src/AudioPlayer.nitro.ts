import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/AudioPlayer'

/**
 * A sound to play, from its bytes (a WAV): the part of expo-audio's player the examples use. Its rate changes speed and
 * pitch together, like a record (expo-audio's shouldCorrectPitch = false).
 */
@iOS({ language: 'swift', implementation: { className: 'HybridAudioPlayer' } })
@Android({ language: 'kotlin', implementation: { className: 'HybridAudioPlayer' } })
export declare class AudioPlayer extends HybridObject {
  public constructor()
  /**
   * Loads the sound from its bytes as base64 (how the bundler hands *.wav to JavaScript); `name` names the cached
   * file. Not an ArrayBuffer: an app module's Swift taking one does not compile with Nitro v1 yet (see README).
   */
  load(base64: string, name: string): boolean
  play(): void
  pause(): void
  seekTo(seconds: number): void
  setPlaybackRate(rate: number): void
  release(): void
  volume: number
  loop: boolean
  readonly playing: boolean
}
