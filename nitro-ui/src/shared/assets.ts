// The bytes of a bundled *.bin (imported as base64 by bundler/bin.ts), async like the React Native app's loadBytes.
import { bytesOf } from './base64'

export async function loadBytes(b64: string): Promise<Uint8Array> {
  return bytesOf(b64)
}
