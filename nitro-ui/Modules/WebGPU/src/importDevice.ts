// A GPUDevice for a native Dawn device (Skia's, from Skia.getNativeDevice()), as react-native-webgpu's importDevice.
export const importDevice = (pointer: bigint): GPUDevice => RNWebGPU.importDevice(pointer)
export const adoptTexture = (pointer: bigint): GPUTexture => RNWebGPU.adoptTexture(pointer)
