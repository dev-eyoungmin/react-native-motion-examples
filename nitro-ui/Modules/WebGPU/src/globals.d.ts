// The globals react-native-webgpu's C++ core installs (see install.ts).
/// <reference types="@webgpu/types" />
interface RNCanvasContext extends GPUCanvasContext {
  present(): void
  readonly canvas: { width: number; height: number }
}
declare const RNWebGPU: {
  gpu: GPU
  MakeWebGPUCanvasContext(contextId: number, width: number, height: number): RNCanvasContext
  destroyContext(contextId: number): void
  importDevice(pointer: bigint): GPUDevice
  adoptTexture(pointer: bigint): GPUTexture
}
// Hermes has no DOM: navigator is only what install.ts puts there.
declare var navigator: { gpu: GPU; userAgent?: string }
