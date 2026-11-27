import { Asset } from 'expo-asset';

/** the bytes of a bundled file (a require()d *.bin) */
export async function loadBytes(mod: number): Promise<Uint8Array> {
  const a = Asset.fromModule(mod);
  await a.downloadAsync();
  const { File } = await import('expo-file-system');
  return await new File(a.localUri ?? a.uri).bytes();
}
